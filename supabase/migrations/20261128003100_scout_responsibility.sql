-- 031: Current troop responsibility and shared patrol leadership on Scout profiles.
-- Does not assign application access roles, activate accounts or award advancement.
create table public.toolbox_scout_responsibilities(
  unit_id uuid not null,
  member_id uuid not null,
  member_type text not null default 'youth' check(member_type='youth'),
  position_code text check(position_code in ('senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster')),
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(unit_id,member_id),
  foreign key(unit_id,member_id,member_type) references public.members(unit_id,id,member_type) on delete restrict
);
alter table public.toolbox_scout_responsibilities enable row level security;
revoke all on public.toolbox_scout_responsibilities from public,anon,authenticated;

create function toolbox_private.clear_inactive_scout_responsibility()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update public.toolbox_scout_responsibilities
  set position_code=null,version=version+1,updated_at=clock_timestamp()
  where unit_id=new.unit_id and member_id=new.id and position_code is not null;
  return new;
end;
$$;
revoke all on function toolbox_private.clear_inactive_scout_responsibility() from public,anon,authenticated;
create trigger scout_responsibility_on_deactivation
after update of active on public.members
for each row when(old.active and not new.active and new.member_type='youth')
execute function toolbox_private.clear_inactive_scout_responsibility();

create function public.get_toolbox_scout_responsibility(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
  v_admin:=toolbox_private.has_staff_access(p_unit_id,true);
  select * into v_member from public.members
  where unit_id=p_unit_id and id=p_member_id and member_type='youth';
  if auth.uid() is null or not found or not (
    v_admin or (v_member.active and (toolbox_private.has_staff_access(p_unit_id,false)
       or toolbox_private.can_read_member(p_unit_id,p_member_id)))
  ) then raise exception 'Scout profile access required';end if;
  select jsonb_build_object('troop_position',case when v_member.active then sr.position_code else null end,
    'version',coalesce(sr.version,0),'patrol_id',pm.patrol_id,'patrol_name',p.name,
    'patrol_active',coalesce(p.active,false),
    'patrol_position',case when v_member.active and p.active then pm.patrol_position else null end,
    'can_manage',v_admin and v_member.active)
  into v_result
  from public.members m
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
  left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
  where m.unit_id=p_unit_id and m.id=p_member_id;
  return v_result;
end;
$$;

create function public.save_toolbox_scout_responsibility(
  p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_troop_position text,
  p_expected_patrol_id uuid,p_expected_patrol_position text,p_patrol_position text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_version integer; v_old_position text; v_patrol uuid; v_patrol_active boolean; v_old_patrol_position text;
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
    then raise exception 'Active Scout required';end if;
  if p_troop_position is not null and p_troop_position not in ('senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster')
    then raise exception 'Invalid troop position';end if;
  if p_patrol_position is not null and p_patrol_position not in ('patrol-leader','assistant-patrol-leader')
    then raise exception 'Invalid patrol position';end if;
  select version,position_code into v_version,v_old_position from public.toolbox_scout_responsibilities
    where unit_id=p_unit_id and member_id=p_member_id;
  select pm.patrol_id,p.active,case when p.active then pm.patrol_position else null end
    into v_patrol,v_patrol_active,v_old_patrol_position
    from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
    where pm.unit_id=p_unit_id and pm.member_id=p_member_id;
  if coalesce(v_version,0) is distinct from p_expected_version
    or v_patrol is distinct from p_expected_patrol_id
    or v_old_patrol_position is distinct from p_expected_patrol_position
    then raise exception 'Scout responsibility changed; refresh before saving';end if;
  if p_patrol_position is not null and not coalesce(v_patrol_active,false)
    then raise exception 'Assign an active patrol first';end if;
  if p_patrol_position is not null and exists(
    select 1 from public.patrol_members where unit_id=p_unit_id and patrol_id=v_patrol
      and member_id<>p_member_id and patrol_position=p_patrol_position)
    then raise exception 'Patrol position already assigned; use Patrol Roster to change leadership';end if;
  if v_old_position is distinct from p_troop_position or v_old_patrol_position is distinct from p_patrol_position then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
      values(p_unit_id,p_member_id,p_troop_position)
      on conflict(unit_id,member_id) do update
      set position_code=excluded.position_code,version=public.toolbox_scout_responsibilities.version+1,updated_at=clock_timestamp();
    if v_old_patrol_position is distinct from p_patrol_position then
      update public.patrol_members set patrol_position=p_patrol_position
      where unit_id=p_unit_id and member_id=p_member_id and patrol_id=v_patrol;
    end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'scout.responsibility_updated','member',p_member_id);
  end if;
  return public.get_toolbox_scout_responsibility(p_unit_id,p_member_id);
end;
$$;
revoke all on function public.get_toolbox_scout_responsibility(uuid,uuid),public.save_toolbox_scout_responsibility(uuid,uuid,integer,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.get_toolbox_scout_responsibility(uuid,uuid),public.save_toolbox_scout_responsibility(uuid,uuid,integer,text,uuid,text,text) to authenticated;
