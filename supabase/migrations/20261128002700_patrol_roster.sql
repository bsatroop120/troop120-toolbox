-- 027: Authorized patrol roster and administrator-managed PL/APL.
-- Apply after 025. No change to member-directory policies or Scout account consent.
begin;
alter table public.patrol_members
  add column patrol_position text check (patrol_position in ('patrol-leader','assistant-patrol-leader'));
create unique index patrol_one_position_idx on public.patrol_members(unit_id,patrol_id,patrol_position)
  where patrol_position is not null;

-- A position belongs to the patrol; a transfer must not carry it to another patrol.
create function toolbox_private.clear_transferred_patrol_position()
returns trigger language plpgsql set search_path=''
as $$
begin
  if new.patrol_id is distinct from old.patrol_id then new.patrol_position:=null; end if;
  return new;
end;
$$;
revoke all on function toolbox_private.clear_transferred_patrol_position() from public,anon,authenticated;
create trigger patrol_position_on_transfer before update of patrol_id on public.patrol_members
  for each row execute function toolbox_private.clear_transferred_patrol_position();

-- Deactivated Scouts do not occupy a leadership slot after reactivation.
create function toolbox_private.clear_inactive_patrol_position()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update public.patrol_members set patrol_position=null where unit_id=new.unit_id and member_id=new.id and patrol_position is not null;
  return new;
end;
$$;
revoke all on function toolbox_private.clear_inactive_patrol_position() from public,anon,authenticated;
create trigger patrol_position_on_deactivation after update of active on public.members
  for each row when (old.active and not new.active) execute function toolbox_private.clear_inactive_patrol_position();

create function public.get_toolbox_patrol_roster(p_unit_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare p public.patrols%rowtype; result jsonb; manage boolean;
begin
  if not toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) then raise exception 'Patrol roster access required'; end if;
  select * into p from public.patrols where unit_id=p_unit_id and id=p_patrol_id;
  if not found then raise exception 'Patrol roster access required'; end if;
  manage:=p.active and toolbox_private.has_staff_access(p_unit_id,true);
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',case when manage then m.id else null end,
    'display_name',m.display_name,
    'position',pm.patrol_position
  ) order by case pm.patrol_position when 'patrol-leader' then 0 when 'assistant-patrol-leader' then 1 else 2 end,lower(m.display_name),m.id),'[]'::jsonb)
  into result
  from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth';
  return jsonb_build_object('patrol_id',p.id,'name',p.name,'active',p.active,'can_manage',manage,'members',result);
end;
$$;

create function public.save_toolbox_patrol_leadership(p_unit_id uuid,p_patrol_id uuid,p_pl uuid,p_apl uuid,p_expected_pl uuid,p_expected_apl uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_pl uuid; v_apl uuid;
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.patrols where unit_id=p_unit_id and id=p_patrol_id and active) then raise exception 'Active patrol required';end if;
  if p_pl is not null and p_pl=p_apl then raise exception 'Choose different patrol leaders';end if;
  if exists(
    select 1 from unnest(array[p_pl,p_apl]) as choice(id)
    where choice.id is not null and not exists (
      select 1 from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
      where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.id=choice.id and m.active and m.member_type='youth'
    )
  ) then raise exception 'Select an active Scout assigned to this patrol';end if;
  select member_id into v_pl from public.patrol_members where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position='patrol-leader';
  select member_id into v_apl from public.patrol_members where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position='assistant-patrol-leader';
  if v_pl is distinct from p_expected_pl or v_apl is distinct from p_expected_apl then raise exception 'Patrol leadership changed; refresh before saving';end if;
  update public.patrol_members set patrol_position=null where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position is not null;
  update public.patrol_members set patrol_position='patrol-leader' where unit_id=p_unit_id and patrol_id=p_patrol_id and member_id=p_pl;
  update public.patrol_members set patrol_position='assistant-patrol-leader' where unit_id=p_unit_id and patrol_id=p_patrol_id and member_id=p_apl;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'patrol.leadership_updated','patrol',p_patrol_id);
end;
$$;
revoke all on function public.get_toolbox_patrol_roster(uuid,uuid),public.save_toolbox_patrol_leadership(uuid,uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_toolbox_patrol_roster(uuid,uuid),public.save_toolbox_patrol_leadership(uuid,uuid,uuid,uuid,uuid,uuid) to authenticated;
commit;
select has_function_privilege('anon','public.get_toolbox_patrol_roster(uuid,uuid)','EXECUTE') as anon_roster,
 has_function_privilege('authenticated','public.get_toolbox_patrol_roster(uuid,uuid)','EXECUTE') as authenticated_roster,
 has_function_privilege('anon','public.save_toolbox_patrol_leadership(uuid,uuid,uuid,uuid,uuid,uuid)','EXECUTE') as anon_save,
 has_function_privilege('authenticated','public.save_toolbox_patrol_leadership(uuid,uuid,uuid,uuid,uuid,uuid)','EXECUTE') as authenticated_save,
 has_table_privilege('authenticated','public.patrol_members','INSERT,UPDATE,DELETE') as direct_write;
