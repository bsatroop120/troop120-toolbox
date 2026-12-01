-- 091: Autosaved monthly drafts are private to the assigned Scout and verified linked parents.
-- Existing reports remain submitted. Do not rewrite any historical report content.
alter table public.toolbox_leadership_reports add column is_submitted boolean not null default true;
alter table public.toolbox_leadership_reports
  drop constraint toolbox_leadership_reports_completed_check,
  add constraint toolbox_leadership_reports_completed_check
    check(char_length(completed)<=1500 and (not is_submitted or completed ~ '[^[:space:]]'));

create function toolbox_private.can_read_leadership_report_entry(p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_is_submitted boolean)
returns boolean language sql stable security definer set search_path='' as $$
  select toolbox_private.can_read_leadership_report(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id)
    and (p_is_submitted or (
      toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id)
      and exists(select 1 from toolbox_private.leadership_report_assignments(p_unit_id) a
        where a.owner_member_id=p_owner_member_id and a.position_code=p_position_code and a.patrol_id is not distinct from p_patrol_id)
    ));
$$;
revoke all on function toolbox_private.can_read_leadership_report_entry(uuid,uuid,text,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.can_read_leadership_report_entry(uuid,uuid,text,uuid,boolean) to authenticated;
alter policy leadership_reports_read_scoped on public.toolbox_leadership_reports
  using(toolbox_private.can_read_leadership_report_entry(unit_id,owner_member_id,position_code,patrol_id,is_submitted));

create function public.save_toolbox_monthly_leadership_report_state(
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
  if not exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id)) then
    raise exception 'Leadership report access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  select * into v_actor from toolbox_private.leadership_report_actor(p_unit_id);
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
  v_delegate:=v_actor.member_id<>p_owner_member_id and toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id);
  if v_created then
    if not toolbox_private.can_submit_leadership_report_for(p_unit_id,p_owner_member_id) then raise exception 'Only the assigned Scout or linked parent may create a report';end if;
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
revoke all on function public.save_toolbox_monthly_leadership_report_state(uuid,uuid,text,uuid,date,uuid,text,text,text,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_monthly_leadership_report_state(uuid,uuid,text,uuid,date,uuid,text,text,text,integer,boolean) to authenticated;

-- Preserve compatibility for older clients, without allowing them to bypass draft access.
create or replace function public.save_toolbox_monthly_leadership_report(
  p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_report_month date,p_report_id uuid,
  p_completed text,p_planned text,p_assistance text,p_expected_version integer
)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return public.save_toolbox_monthly_leadership_report_state(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,p_report_month,p_report_id,
    btrim(coalesce(p_completed,'')),btrim(coalesce(p_planned,'')),btrim(coalesce(p_assistance,'')),p_expected_version,true);
end;
$$;
