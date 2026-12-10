-- Older attendance sheets cannot prove activity-date eligibility or cancellation.
-- Both remain unknown until a responsible editor verifies them explicitly.
alter table public.toolbox_attendance add column plc_roster_verified boolean not null default false;
alter table public.toolbox_attendance add column plc_cancelled boolean;
create function toolbox_private.clear_plc_attendance_verification()
returns trigger language plpgsql set search_path='' as $$
begin
 if new.event_date is distinct from old.event_date or new.event_type is distinct from old.event_type or new.roster is distinct from old.roster then
  new.plc_roster_verified:=false;new.plc_cancelled:=null;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.clear_plc_attendance_verification() from public,anon,authenticated,service_role;
create trigger plc_attendance_verification_on_change before update on public.toolbox_attendance for each row execute function toolbox_private.clear_plc_attendance_verification();

create function public.verify_plc_attendance(p_unit_id uuid,p_id uuid,p_expected_version integer,p_roster_verified boolean,p_cancelled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance%rowtype;
begin
 if not coalesce(toolbox_private.lp_attendance_manage(p_unit_id),false) then raise exception 'Attendance management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.lp_attendance_manage(p_unit_id),false) then raise exception 'Attendance management access required';end if;
 if p_roster_verified is null or p_cancelled is null then raise exception 'Attendance verification required';end if;
 update public.toolbox_attendance set plc_roster_verified=p_roster_verified,plc_cancelled=p_cancelled,version=version+1,updated_at=clock_timestamp()
  where unit_id=p_unit_id and id=p_id and version=p_expected_version returning * into r;
 if not found then raise exception 'Attendance changed; reopen before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'attendance.plc_verified','attendance',r.id,jsonb_build_object('roster_verified',p_roster_verified,'cancelled',p_cancelled));
 return to_jsonb(r);
end;$$;
revoke all on function public.verify_plc_attendance(uuid,uuid,integer,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.verify_plc_attendance(uuid,uuid,integer,boolean,boolean) to authenticated;

create function toolbox_private.plc_meeting_attendance_data(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_date date; sheets integer; roster jsonb; present_count integer; absent_count integer; unmarked_count integer;
begin
 select d.meeting_date into v_date from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC minutes unavailable';end if;
 select count(*) into sheets from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date=v_date and a.event_type='plc';
 if sheets<>1 then return jsonb_build_object('available',false,'reason',case when sheets=0 then 'No PLC attendance sheet is recorded.' else 'Multiple PLC attendance sheets match this date.' end);end if;
 select a.roster into roster from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date=v_date and a.event_type='plc';
 select count(*) filter(where x->>'status'='present'),count(*) filter(where x->>'status' in ('absent','excused')),count(*) filter(where x->>'status'='unmarked')
  into present_count,absent_count,unmarked_count from jsonb_array_elements(roster) x;
 return jsonb_build_object('available',true,'present',present_count,'absent',absent_count,'unmarked',unmarked_count,
  'percentage',case when present_count+absent_count=0 then null else round(100.0*present_count/(present_count+absent_count),1) end,'roster',roster);
end;$$;
revoke all on function toolbox_private.plc_meeting_attendance_data(uuid,uuid) from public,anon,authenticated,service_role;
create function public.get_plc_meeting_attendance_data(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not exists(select 1 from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null and toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false)) then raise exception 'PLC minutes access required';end if;
 return toolbox_private.plc_meeting_attendance_data(p_unit_id,p_minutes_id);
end;$$;
revoke all on function public.get_plc_meeting_attendance_data(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_meeting_attendance_data(uuid,uuid) to authenticated;
create function toolbox_private.snapshot_plc_meeting_attendance()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.action in ('submit','approve') then new.snapshot:=new.snapshot||jsonb_build_object('attendance_data',toolbox_private.plc_meeting_attendance_data(new.unit_id,new.minutes_id));end if;
 return new;
end;$$;
revoke all on function toolbox_private.snapshot_plc_meeting_attendance() from public,anon,authenticated,service_role;
create trigger plc_minutes_attendance_before_revision before insert on toolbox_private.plc_minutes_revisions for each row execute function toolbox_private.snapshot_plc_meeting_attendance();

create function toolbox_private.plc_participation_data(p_unit_id uuid,p_minutes_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_meeting_date date; previous_date date; year_start date; people jsonb; unknown_count integer;
begin
 select d.meeting_date into v_meeting_date from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC minutes unavailable';end if;
 select max(d.meeting_date) into previous_date from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.deleted_at is null and d.meeting_date<v_meeting_date;
 year_start:=make_date(extract(year from v_meeting_date)::integer-case when extract(month from v_meeting_date)<8 then 1 else 0 end,8,1);
 select count(*) into unknown_count from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date between year_start and v_meeting_date
  and a.event_type in ('troop-meeting','campout','service-project','other') and (not a.plc_roster_verified or a.plc_cancelled is null);
 with entries as (
  select a.id,a.event_date,a.title,case when a.event_type='troop-meeting' then 'meeting' else 'event' end as kind,x.value v
  from public.toolbox_attendance a cross join lateral jsonb_array_elements(a.roster) x
  where a.unit_id=p_unit_id and a.event_date<=v_meeting_date and a.event_date>=least(year_start,coalesce(previous_date,year_start))
    and a.event_type in ('troop-meeting','campout','service-project','other') and a.plc_roster_verified and a.plc_cancelled=false
    and x.value->>'status' in ('present','absent','excused')
    and (p_patrol_id is null or x.value->>'patrol_id'=p_patrol_id::text)
 ), per_person as (
  select v->>'member_id' member_id,v->>'patrol_id' patrol_id,max(v->>'display_name') display_name,max(v->>'patrol_name') patrol_name,
   count(*) filter(where kind='meeting' and event_date>=year_start) meeting_ytd_eligible,
   count(*) filter(where kind='meeting' and event_date>=year_start and v->>'status'='present') meeting_ytd_present,
   count(*) filter(where kind='event' and event_date>=year_start) event_ytd_eligible,
   count(*) filter(where kind='event' and event_date>=year_start and v->>'status'='present') event_ytd_present,
   count(*) filter(where kind='meeting' and previous_date is not null and event_date>previous_date) meeting_since_eligible,
   count(*) filter(where kind='meeting' and previous_date is not null and event_date>previous_date and v->>'status'='present') meeting_since_present,
   count(*) filter(where kind='event' and previous_date is not null and event_date>previous_date) event_since_eligible,
   count(*) filter(where kind='event' and previous_date is not null and event_date>previous_date and v->>'status'='present') event_since_present,
   jsonb_agg(jsonb_build_object('date',event_date,'title',title,'kind',kind,'status',v->>'status') order by event_date,id) activities
  from entries group by v->>'member_id',v->>'patrol_id'
 ) select coalesce(jsonb_agg(to_jsonb(p) order by p.patrol_name,p.display_name,p.member_id),'[]'::jsonb) into people from per_person p;
 return jsonb_build_object('prior_meeting_date',previous_date,'year_start',year_start,'through',v_meeting_date,'unverified_sheet_count',unknown_count,
  'individuals',people,'advancement_available',false,'advancement_note','Earned rank and merit badge dates are not available from the current Scoutbook reports.');
end;$$;
revoke all on function toolbox_private.plc_participation_data(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.get_plc_participation_data(p_unit_id uuid,p_minutes_id uuid,p_patrol_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; own_patrol uuid; meeting_status text;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 select d.status into meeting_status from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC report access required';end if;
 if not toolbox_private.plc_minutes_allowed(p_unit_id,meeting_status,false) and not (meeting_status<>'approved' and (
  (a.is_spl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'senior-patrol-leader',null)) or
  (a.is_aspl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'assistant-senior-patrol-leader',null)) or
  (a.is_pl and p_patrol_id is not null and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'patrol-leader',p_patrol_id)))) then raise exception 'PLC report access required';end if;
 if not(a.is_spl or a.is_aspl or a.is_scribe or a.is_sm or a.is_asm) then
  if not a.is_pl or p_patrol_id is null then raise exception 'Patrol report access required';end if;
  select pm.patrol_id into own_patrol from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
   where pm.unit_id=p_unit_id and pm.member_id=a.member_id and pm.patrol_position='patrol-leader';
  if own_patrol is distinct from p_patrol_id then raise exception 'Patrol report access required';end if;
 end if;
 return toolbox_private.plc_participation_data(p_unit_id,p_minutes_id,p_patrol_id);
end;$$;
revoke all on function public.get_plc_participation_data(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_participation_data(uuid,uuid,uuid) to authenticated;

create or replace function toolbox_private.snapshot_plc_reports_on_approval()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.action='approve' then
  insert into toolbox_private.plc_report_snapshots(unit_id,minutes_id,minutes_version,report_id,snapshot)
   select r.unit_id,r.minutes_id,new.version,r.id,to_jsonb(r)||jsonb_build_object('owner_name',m.display_name,
    'equipment_data',case when r.position_code='quartermaster' then toolbox_private.plc_equipment_data(r.unit_id,r.minutes_id) else null end,
    'participation_data',case when r.position_code in ('senior-patrol-leader','assistant-senior-patrol-leader','patrol-leader') then toolbox_private.plc_participation_data(r.unit_id,r.minutes_id,r.patrol_id) else null end)
   from toolbox_private.plc_reports r join public.members m on m.unit_id=r.unit_id and m.id=r.owner_member_id
   where r.unit_id=new.unit_id and r.minutes_id=new.minutes_id and r.submitted and not r.late;
 end if;
 return new;
end;$$;

create or replace function toolbox_private.enqueue_late_plc_report_archive()
returns trigger language plpgsql security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype; owner_name text;
begin
 if not new.late or not new.submitted then return new;end if;
 if tg_op='UPDATE' and old.submitted then return new;end if;
 select * into strict d from toolbox_private.plc_minutes_documents where id=new.minutes_id and unit_id=new.unit_id;
 select m.display_name into strict owner_name from public.members m where m.id=new.owner_member_id and m.unit_id=new.unit_id;
 insert into toolbox_private.plc_drive_jobs(unit_id,minutes_id,revision,kind,report_id,meeting_date,payload)
  values(new.unit_id,new.minutes_id,d.version,'report',new.id,d.meeting_date,to_jsonb(new)||jsonb_build_object('owner_name',owner_name,
   'equipment_data',case when new.position_code='quartermaster' then toolbox_private.plc_equipment_data(new.unit_id,new.minutes_id) else null end,
   'participation_data',case when new.position_code in ('senior-patrol-leader','assistant-senior-patrol-leader','patrol-leader') then toolbox_private.plc_participation_data(new.unit_id,new.minutes_id,new.patrol_id) else null end)) on conflict do nothing;
 return new;
end;$$;
