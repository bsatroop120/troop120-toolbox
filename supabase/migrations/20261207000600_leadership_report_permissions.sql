-- Report-specific actor and target permissions. Never alter the shared legacy
-- actor: Attendance, submission attribution and other features also use it.
create function toolbox_private.lp_report_grants(p_unit_id uuid)
returns table(access_level text,access_scope text,subject_id uuid,patrol_id uuid,position_code text)
language sql stable security definer set search_path='' as $$
 select distinct g.access_level,g.access_scope,g.subject_id,g.patrol_id,g.position_code
 from toolbox_private.leadership_permission_release r
 cross join lateral toolbox_private.lp_resolve(p_unit_id,r.matrix) g
 where r.unit_id=p_unit_id and 'reports'=any(r.enabled_features) and g.feature='reports';
$$;
revoke all on function toolbox_private.lp_report_grants(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.lp_report_actor(p_unit_id uuid)
returns table(member_id uuid,member_name text,supervisor boolean)
language sql stable security definer set search_path='' as $$
 select a.member_id,a.member_name,a.supervisor
 from toolbox_private.leadership_report_actor(p_unit_id) a
 where not toolbox_private.lp_feature_released(p_unit_id,'reports')
 union all
 select m.id,m.display_name,
  toolbox_private.has_site_admin_access(p_unit_id) or exists(
   select 1 from toolbox_private.lp_report_grants(p_unit_id) g where g.access_scope='unit' and g.access_level='view')
 from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
 where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
 and toolbox_private.lp_feature_released(p_unit_id,'reports')
 and (toolbox_private.has_site_admin_access(p_unit_id) or exists(select 1 from toolbox_private.lp_report_grants(p_unit_id)));
$$;
revoke all on function toolbox_private.lp_report_actor(uuid) from public,anon,authenticated,service_role;

-- Unit review is read-only and only for submitted entries. A linked grant is
-- limited to the linked child and current assignment. An own-position grant
-- must match the exact position and patrol, not just the owner. No editor
-- access from a unit review grant, even for Site Admin.
create function toolbox_private.lp_report_target(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_is_submitted boolean,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(toolbox_private.lp_feature_released(p_unit_id,'reports') and
 (
  (p_is_submitted and not p_write and (
   toolbox_private.has_site_admin_access(p_unit_id) or exists(
    select 1 from toolbox_private.lp_report_grants(p_unit_id) g
    where g.access_scope='unit' and g.access_level='view')))
  or exists(
   select 1 from toolbox_private.lp_report_grants(p_unit_id) g
   join toolbox_private.leadership_report_assignments(p_unit_id) a
    on a.owner_member_id=p_owner_member_id and a.position_code=p_position_code
    and a.patrol_id is not distinct from p_patrol_id
   where g.subject_id=p_owner_member_id
    and (g.access_scope='linked' or (g.access_scope='own-position' and
      g.position_code=p_position_code and g.patrol_id is not distinct from p_patrol_id))
    and (g.access_level='edit' or (g.access_level='view' and not p_write))
  )
 ),false);
$$;
revoke all on function toolbox_private.lp_report_target(uuid,uuid,text,uuid,boolean,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.lp_report_can_submit(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'reports')
  then toolbox_private.lp_report_target(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,false,true)
  else toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id) end;
$$;
revoke all on function toolbox_private.lp_report_can_submit(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;

create or replace function toolbox_private.can_read_leadership_report(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'reports')
  then toolbox_private.lp_report_target(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,true,false)
  else exists(
    select 1 from toolbox_private.leadership_report_actor(p_unit_id) actor
    where actor.supervisor or (toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id) and exists(
      select 1 from toolbox_private.leadership_report_assignments(p_unit_id) a
      where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code
        and a.patrol_id is not distinct from p_patrol_id
    ))
  ) end;
$$;
create or replace function toolbox_private.can_read_leadership_report_entry(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_is_submitted boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'reports')
  then toolbox_private.lp_report_target(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,p_is_submitted,false)
  else toolbox_private.can_read_leadership_report(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id)
    and (p_is_submitted or (
      toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id)
      and exists(select 1 from toolbox_private.leadership_report_assignments(p_unit_id) a
        where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code and a.patrol_id is not distinct from p_patrol_id)
    )) end;
$$;

create or replace function public.get_toolbox_leadership_report_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'reports') then
 coalesce((
  select jsonb_build_object('member_id',actor.member_id,'supervisor',actor.supervisor,'matrix_enforced',true,
   'assignments',coalesce((
    select jsonb_agg(to_jsonb(a)||jsonb_build_object(
     'can_submit',toolbox_private.lp_report_can_submit(p_unit_id,a.owner_member_id,a.position_code,a.patrol_id),
     'can_read',toolbox_private.lp_report_target(p_unit_id,a.owner_member_id,a.position_code,a.patrol_id,false,false))
      order by a.position_code,a.patrol_name,a.owner_name,a.owner_member_id)
    from toolbox_private.leadership_report_assignments(p_unit_id) a
    where actor.supervisor or toolbox_private.lp_report_target(p_unit_id,a.owner_member_id,a.position_code,a.patrol_id,false,false)
   ),'[]'::jsonb))
  from toolbox_private.lp_report_actor(p_unit_id) actor
 ),jsonb_build_object('member_id',null,'supervisor',false,'matrix_enforced',true,'assignments','[]'::jsonb))
 else coalesce((
    select jsonb_build_object('member_id',actor.member_id,'supervisor',actor.supervisor,
      'assignments',coalesce((
        select jsonb_agg(to_jsonb(a)||jsonb_build_object('can_submit',toolbox_private.can_submit_leadership_report_for(p_unit_id,a.owner_member_id)) order by a.position_code,a.patrol_name,a.owner_name,a.owner_member_id)
        from toolbox_private.leadership_report_assignments(p_unit_id) a
        where actor.supervisor or toolbox_private.can_submit_leadership_report_for(p_unit_id,a.owner_member_id)
      ),'[]'::jsonb))
    from toolbox_private.leadership_report_actor(p_unit_id) actor
  ),jsonb_build_object('member_id',null,'supervisor',false,'assignments','[]'::jsonb)) end;
$$;

create or replace function public.save_toolbox_monthly_leadership_report_state(
  p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_report_month date,p_report_id uuid,
  p_completed text,p_planned text,p_assistance text,p_expected_version integer,p_submit boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor record;
  v_assignment record;
  v_report public.toolbox_leadership_reports%rowtype;
  v_completed text:=coalesce(p_completed,'');
  v_planned text:=coalesce(p_planned,'');
  v_assistance text:=coalesce(p_assistance,'');
  v_submitted boolean;
  v_was_submitted boolean:=false;
  v_created boolean;
  v_delegate boolean;
  v_storage_week date;
begin
  if not exists(select 1 from toolbox_private.lp_report_actor(p_unit_id)) then
    raise exception 'Leadership report access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  select * into v_actor from toolbox_private.lp_report_actor(p_unit_id);
  if not found then raise exception 'Leadership report access required';end if;
  if p_report_month is null or p_report_month<date '2020-01-01' or extract(day from p_report_month)<>1
    or p_report_month>(date_trunc('month',clock_timestamp() at time zone 'America/New_York')+interval '1 month')::date
    or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
    or p_owner_member_id is null or p_position_code is null
    or p_submit is null or char_length(v_completed)>1500
    or char_length(v_planned)>1500 or char_length(v_assistance)>1000
    then raise exception 'Invalid report fields';end if;
  if not toolbox_private.can_read_leadership_report(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id)
    then raise exception 'Leadership report access required';end if;
  if toolbox_private.lp_feature_released(p_unit_id,'reports') and not toolbox_private.lp_report_target(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,false,true) then
    raise exception 'Only the assigned Scout or linked parent may edit a report';end if;
  v_created:=p_report_id is null;
  if not v_created then
    select * into v_report from public.toolbox_leadership_reports
    where id=p_report_id and unit_id=p_unit_id and owner_member_id=p_owner_member_id
      and position_code=p_position_code and patrol_id is not distinct from p_patrol_id
      and report_month=p_report_month;
    if not found then raise exception 'Report changed; refresh before saving';end if;
    if not toolbox_private.can_read_leadership_report_entry(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,v_report.is_submitted)
      then raise exception 'Leadership report access required';end if;
    v_was_submitted:=v_report.is_submitted;
  end if;
  v_submitted:=v_was_submitted or p_submit;
  if v_submitted and v_completed !~ '[^[:space:]]' then raise exception 'Invalid report fields';end if;
  v_delegate:=v_actor.member_id<>p_owner_member_id and toolbox_private.lp_report_can_submit(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id);
  if v_created then
    if not toolbox_private.lp_report_can_submit(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id) then raise exception 'Only the assigned Scout or linked parent may create a report';end if;
    select * into v_assignment from toolbox_private.leadership_report_assignments(p_unit_id) a
      where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code and a.patrol_id is not distinct from p_patrol_id;
    if not found then raise exception 'Current position assignment required';end if;
    if p_expected_version<>0 or exists(
      select 1 from public.toolbox_leadership_reports
      where unit_id=p_unit_id and owner_member_id=p_owner_member_id and position_code=p_position_code
        and patrol_id is not distinct from p_patrol_id and report_month=p_report_month
    ) then raise exception 'Report changed; refresh before saving';end if;
    -- Retain the original Monday storage key for compatibility and historical provenance.
    v_storage_week:=p_report_month+((8-extract(isodow from p_report_month)::integer)%7);
    if (select count(*) from public.toolbox_leadership_reports where unit_id=p_unit_id)>=20000
      then raise exception 'Leadership report capacity reached';end if;
    insert into public.toolbox_leadership_reports(unit_id,owner_member_id,position_code,patrol_id,owner_name,patrol_name,week_of,completed,planned,assistance,last_editor_name,last_edit_by_parent,is_submitted)
      values(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,v_assignment.owner_name,v_assignment.patrol_name,v_storage_week,v_completed,v_planned,v_assistance,v_actor.member_name,v_delegate,v_submitted)
      returning * into v_report;
  else
    if v_report.version is distinct from p_expected_version then raise exception 'Report changed; refresh before saving';end if;
    update public.toolbox_leadership_reports set completed=v_completed,planned=v_planned,assistance=v_assistance,is_submitted=v_submitted,
      version=version+1,updated_at=clock_timestamp(),last_editor_name=v_actor.member_name,last_edit_by_supervisor=(v_actor.supervisor and v_actor.member_id<>p_owner_member_id and not v_delegate),last_edit_by_parent=v_delegate
      where id=v_report.id and unit_id=p_unit_id and version=p_expected_version returning * into v_report;
    if not found then raise exception 'Report changed; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
    values(p_unit_id,auth.uid(),case when not v_submitted then 'leadership_report.draft_saved' when not v_was_submitted and not v_created then 'leadership_report.submitted' when v_created then 'leadership_report.created' else 'leadership_report.updated' end,
      'leadership_report',v_report.id,jsonb_build_object('owner_member_id',p_owner_member_id,'position_code',p_position_code,'patrol_id',p_patrol_id,'report_month',p_report_month,'week_of',v_report.week_of,'supervisor_edit',v_actor.supervisor and v_actor.member_id<>p_owner_member_id and not v_delegate,'parent_delegate',v_delegate));
  return to_jsonb(v_report);
end;
$$;

-- Retired weekly writer remains ungranted. The legacy monthly wrapper
-- already delegates to save_toolbox_monthly_leadership_report_state.
-- Keep first-submission attribution accurate for matrix-authorized parents
-- and Troop Admins without changing Attendance attribution.
create or replace function toolbox_private.set_submission_attribution()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    new.submitted_by_member_id:=old.submitted_by_member_id;
    new.submitted_by_name:=old.submitted_by_name;
    new.submitted_at:=old.submitted_at;
    if tg_table_name='toolbox_attendance' or old.submitted_by_member_id is not null then return new; end if;
    if old.is_submitted then return new; end if;
  else
    new.submitted_by_member_id:=null;
    new.submitted_by_name:=null;
    new.submitted_at:=null;
  end if;
  if tg_table_name='toolbox_leadership_reports' then
    if not new.is_submitted then return new; end if;
  end if;

  -- Administrative imports without a signed-in actor have unknown provenance.
  if auth.uid() is null then return new; end if;
  if tg_table_name='toolbox_leadership_reports' and toolbox_private.lp_feature_released(new.unit_id,'reports') then
    select a.member_id,a.member_name into new.submitted_by_member_id,new.submitted_by_name
    from toolbox_private.lp_report_actor(new.unit_id) a;
  else
    select a.member_id,a.member_name into new.submitted_by_member_id,new.submitted_by_name
    from toolbox_private.leadership_report_actor(new.unit_id) a;
  end if;
  if not found then raise exception 'Active submitting member required'; end if;
  new.submitted_at:=clock_timestamp();
  return new;
end;
$$;
