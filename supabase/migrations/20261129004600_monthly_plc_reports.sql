-- 046: monthly PLC reports; preserve every existing report and original week.
-- A generated calendar-month key avoids destructive re-keying of historical data.
alter table public.toolbox_leadership_reports
  add column report_month date generated always as (date_trunc('month',week_of::timestamp)::date) stored;
create index toolbox_leadership_reports_month_idx on public.toolbox_leadership_reports(unit_id,report_month);

-- Retire the weekly writer. All client writes now use the monthly RPC.
revoke execute on function public.save_toolbox_leadership_report(uuid,uuid,text,uuid,date,text,text,text,integer) from public,anon,authenticated,service_role;

create function public.save_toolbox_monthly_leadership_report(
  p_unit_id uuid,p_owner_member_id uuid,p_position_code text,p_patrol_id uuid,p_report_month date,p_report_id uuid,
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
    or char_length(v_completed) not between 1 and 1500 or v_completed !~ '[^[:space:]]'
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
  end if;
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
    insert into public.toolbox_leadership_reports(unit_id,owner_member_id,position_code,patrol_id,owner_name,patrol_name,week_of,completed,planned,assistance,last_editor_name,last_edit_by_parent)
      values(p_unit_id,p_owner_member_id,p_position_code,p_patrol_id,v_assignment.owner_name,v_assignment.patrol_name,v_storage_week,v_completed,v_planned,v_assistance,v_actor.member_name,v_delegate)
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
      'leadership_report',v_report.id,jsonb_build_object('owner_member_id',p_owner_member_id,'position_code',p_position_code,'patrol_id',p_patrol_id,'report_month',p_report_month,'week_of',v_report.week_of,'supervisor_edit',v_actor.supervisor and v_actor.member_id<>p_owner_member_id and not v_delegate,'parent_delegate',v_delegate));
  return to_jsonb(v_report);
end;
$$;
revoke all on function public.save_toolbox_monthly_leadership_report(uuid,uuid,text,uuid,date,uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_monthly_leadership_report(uuid,uuid,text,uuid,date,uuid,text,text,text,integer) to authenticated;
