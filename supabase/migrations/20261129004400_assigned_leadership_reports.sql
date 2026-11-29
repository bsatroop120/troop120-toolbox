-- 044: real position-scoped leadership reports, independent of fictional test reports.
-- Use current account roles and assignments. Never grant Scout access or change consent.
create table public.toolbox_leadership_reports(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  owner_member_id uuid not null,
  position_code text not null check(position_code in (
    'senior-patrol-leader','assistant-senior-patrol-leader',
    'troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide',
    'instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative',
    'junior-assistant-scoutmaster','patrol-leader','assistant-patrol-leader')),
  patrol_id uuid,
  owner_name text not null check(length(btrim(owner_name))>0),
  patrol_name text,
  week_of date not null check(week_of>=date '2020-01-01' and extract(isodow from week_of)=1),
  completed text not null check(char_length(completed) between 1 and 1500 and completed ~ '[^[:space:]]'),
  planned text not null default '' check(char_length(planned)<=1500),
  assistance text not null default '' check(char_length(assistance)<=1000),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  last_editor_name text not null check(length(btrim(last_editor_name))>0),
  last_edit_by_supervisor boolean not null default false,
  last_edit_by_parent boolean not null default false,
  foreign key(unit_id,owner_member_id) references public.members(unit_id,id) on delete restrict,
  foreign key(unit_id,patrol_id) references public.patrols(unit_id,id) on delete restrict,
  check ((position_code in ('patrol-leader','assistant-patrol-leader') and patrol_id is not null and length(btrim(patrol_name))>0 and patrol_name is not null)
    or (position_code not in ('patrol-leader','assistant-patrol-leader') and patrol_id is null and patrol_name is null)),
  unique nulls not distinct(unit_id,owner_member_id,position_code,patrol_id,week_of)
);
create index toolbox_leadership_reports_week_idx on public.toolbox_leadership_reports(unit_id,week_of);
alter table public.toolbox_leadership_reports enable row level security;
revoke all on public.toolbox_leadership_reports from public,anon,authenticated,service_role;
grant select on public.toolbox_leadership_reports to authenticated;

-- An active linked account with an existing permitted role is always required.
-- Supervisor: adult Admin/Leader, SPL, or Assistant Patrol Leader (not ASPL).
create function toolbox_private.leadership_report_actor(p_unit_id uuid)
returns table(member_id uuid,member_name text,supervisor boolean)
language sql stable security definer set search_path='' as $$
  select m.id,m.display_name,
    ((m.member_type='adult' and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('leader','admin'))) or
      (m.member_type='youth' and (
        exists(select 1 from public.toolbox_scout_responsibilities sr
          where sr.unit_id=m.unit_id and sr.member_id=m.id and sr.position_code='senior-patrol-leader')
        or exists(select 1 from public.patrol_members pm
          join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
          where pm.unit_id=m.unit_id and pm.member_id=m.id and pm.patrol_position='assistant-patrol-leader')
      )))
  from public.member_accounts ma
  join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
  join public.units u on u.id=ma.unit_id and u.slug='troop-120'
  where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
    and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id
      and ((m.member_type='adult' and ur.role_code in ('leader','admin','parent'))
        or (m.member_type='youth' and ur.role_code='scout')));
$$;

-- All current reporting assignments, including assigned Scouts whose accounts
-- are not yet activated. Only the scoped public RPC may reveal these slots.
create function toolbox_private.leadership_report_assignments(p_unit_id uuid)
returns table(owner_member_id uuid,owner_name text,position_code text,patrol_id uuid,patrol_name text)
language sql stable security definer set search_path='' as $$
  select m.id,m.display_name,sr.position_code,null::uuid,null::text
  from public.toolbox_scout_responsibilities sr
  join public.members m on m.unit_id=sr.unit_id and m.id=sr.member_id
  where sr.unit_id=p_unit_id and m.active and m.member_type='youth' and sr.position_code is not null
  union all
  select m.id,m.display_name,pm.patrol_position,p.id,p.name
  from public.patrol_members pm
  join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
  where pm.unit_id=p_unit_id and m.active and m.member_type='youth'
    and pm.patrol_position in ('patrol-leader','assistant-patrol-leader')

$$;

-- A parent may report for an active linked Scout even without a Scout login.
-- Adult leaders/admins can delegate only for their own verified family links.
-- An adult role alone does not authorize creation on behalf of unrelated youth.
create function toolbox_private.can_submit_leadership_report_for(p_unit_id uuid,p_owner_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from toolbox_private.leadership_report_actor(p_unit_id) actor
    join public.members owner on owner.unit_id=p_unit_id and owner.id=p_owner_member_id and owner.active and owner.member_type='youth'
    where actor.member_id=owner.id or exists(
      select 1 from public.family_relationships fr
      join public.members adult on adult.unit_id=fr.unit_id and adult.id=fr.adult_member_id and adult.active and adult.member_type='adult'
      where fr.unit_id=p_unit_id and fr.adult_member_id=actor.member_id and fr.scout_member_id=owner.id
    )
  );
$$;

create function toolbox_private.can_read_leadership_report(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from toolbox_private.leadership_report_actor(p_unit_id) actor
    where actor.supervisor or (toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id) and exists(
      select 1 from toolbox_private.leadership_report_assignments(p_unit_id) a
      where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code
        and a.patrol_id is not distinct from p_patrol_id
    ))
  );
$$;
revoke all on function toolbox_private.leadership_report_actor(uuid),toolbox_private.leadership_report_assignments(uuid),
  toolbox_private.can_submit_leadership_report_for(uuid,uuid),toolbox_private.can_read_leadership_report(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.can_read_leadership_report(uuid,uuid,text,uuid) to authenticated;
create policy leadership_reports_read_scoped on public.toolbox_leadership_reports
  for select to authenticated using(toolbox_private.can_read_leadership_report(unit_id,owner_member_id,position_code,patrol_id));

create function public.get_toolbox_leadership_report_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select jsonb_build_object('member_id',actor.member_id,'supervisor',actor.supervisor,
      'assignments',coalesce((
        select jsonb_agg(to_jsonb(a)||jsonb_build_object('can_submit',toolbox_private.can_submit_leadership_report_for(p_unit_id,a.owner_member_id)) order by a.position_code,a.patrol_name,a.owner_name,a.owner_member_id)
        from toolbox_private.leadership_report_assignments(p_unit_id) a
        where actor.supervisor or toolbox_private.can_submit_leadership_report_for(p_unit_id,a.owner_member_id)
      ),'[]'::jsonb))
    from toolbox_private.leadership_report_actor(p_unit_id) actor
  ),jsonb_build_object('member_id',null,'supervisor',false,'assignments','[]'::jsonb));
$$;

-- Reports belong to the assigned Scout. The Scout or verified linked adult may
-- create/edit. Supervisors may edit existing reports, not create unrelated reports.
-- Recheck current access under the unit lifecycle lock, and use optimistic versions.
create function public.save_toolbox_leadership_report(
  p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_week_of date,
  p_completed text,p_planned text,p_assistance text,p_expected_version integer
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor record;
  v_assignment record;
  v_report public.toolbox_leadership_reports%rowtype;
  v_completed text:=btrim(coalesce(p_completed,''));
  v_planned text:=btrim(coalesce(p_planned,''));
  v_assistance text:=btrim(coalesce(p_assistance,''));
  v_created boolean;
  v_delegate boolean;
begin
  if not exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id)) then
    raise exception 'Leadership report access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  select * into v_actor from toolbox_private.leadership_report_actor(p_unit_id);
  if not found then raise exception 'Leadership report access required';end if;
  if p_week_of is null or p_week_of<date '2020-01-01' or extract(isodow from p_week_of)<>1
    or p_week_of>(clock_timestamp() at time zone 'America/New_York')::date
    or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
    or p_owner_member_id is null or p_position_code is null
    or char_length(v_completed) not between 1 and 1500 or v_completed !~ '[^[:space:]]'
    or char_length(v_planned)>1500 or char_length(v_assistance)>1000
    then raise exception 'Invalid report fields';end if;
  select * into v_report from public.toolbox_leadership_reports
  where unit_id=p_unit_id and owner_member_id=p_owner_member_id and position_code=p_position_code
    and patrol_id is not distinct from p_patrol_id and week_of=p_week_of;
  v_created:=not found;
  if not toolbox_private.can_read_leadership_report(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id)
    then raise exception 'Leadership report access required';end if;
  v_delegate:=v_actor.member_id<>p_owner_member_id and toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id);
  if v_created then
    if not toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id) then raise exception 'Only the assigned Scout or linked parent may create a report';end if;
    select * into v_assignment from toolbox_private.leadership_report_assignments(p_unit_id) a
      where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code and a.patrol_id is not distinct from p_patrol_id;
    if not found then raise exception 'Current position assignment required';end if;
    if p_expected_version<>0 then raise exception 'Report changed; refresh before saving';end if;
    if (select count(*) from public.toolbox_leadership_reports where unit_id=p_unit_id)>=20000
      then raise exception 'Leadership report capacity reached';end if;
    insert into public.toolbox_leadership_reports(unit_id,owner_member_id,position_code,patrol_id,owner_name,patrol_name,week_of,completed,planned,assistance,last_editor_name,last_edit_by_parent)
      values(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,v_assignment.owner_name,v_assignment.patrol_name,p_week_of,v_completed,v_planned,v_assistance,v_actor.member_name,v_delegate)
      returning * into v_report;
  else
    if v_report.version is distinct from p_expected_version then raise exception 'Report changed; refresh before saving';end if;
    update public.toolbox_leadership_reports set completed=v_completed,planned=v_planned,assistance=v_assistance,
      version=version+1,updated_at=clock_timestamp(),last_editor_name=v_actor.member_name,last_edit_by_supervisor=(v_actor.supervisor and v_actor.member_id<>p_owner_member_id and not v_delegate),last_edit_by_parent=v_delegate
      where id=v_report.id and unit_id=p_unit_id and version=p_expected_version returning * into v_report;
    if not found then raise exception 'Report changed; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
    values(p_unit_id,auth.uid(),case when v_created then 'leadership_report.created' else 'leadership_report.updated' end,
      'leadership_report',v_report.id,jsonb_build_object('owner_member_id',p_owner_member_id,'position_code',p_position_code,'patrol_id',p_patrol_id,'week_of',p_week_of,'supervisor_edit',v_actor.supervisor and v_actor.member_id<>p_owner_member_id and not v_delegate,'parent_delegate',v_delegate));
  return to_jsonb(v_report);
end;
$$;
revoke all on function public.get_toolbox_leadership_report_access(uuid),public.save_toolbox_leadership_report(uuid,uuid,text,uuid,date,text,text,text,integer)
  from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_leadership_report_access(uuid),public.save_toolbox_leadership_report(uuid,uuid,text,uuid,date,text,text,text,integer) to authenticated;
