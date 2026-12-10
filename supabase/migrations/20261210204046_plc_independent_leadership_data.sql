-- An ordinary, fully marked attendance sheet is eligible without a second
-- verification action. Explicit cancellation or an explicitly rejected
-- eligibility decision remains authoritative. Never count incomplete,
-- empty or duplicate-member sheets by inference.
create function toolbox_private.plc_attendance_sheet_eligible(p_verified boolean,p_cancelled boolean,p_roster jsonb)
returns boolean language sql immutable set search_path='' as $$
 select case
  when p_cancelled is true then false
  when p_verified is true and p_cancelled is false then true
  when p_cancelled is not null or p_verified is true then false
  when jsonb_typeof(p_roster) is distinct from 'array' then false
  else (select count(*)>0 and count(*)=count(distinct r->>'member_id')
   and coalesce(bool_and(coalesce(btrim(r->>'member_id'),'')<>'' and coalesce(r->>'status','') in ('present','absent','excused')),false)
   from jsonb_array_elements(p_roster) r)
 end;
$$;
revoke all on function toolbox_private.plc_attendance_sheet_eligible(boolean,boolean,jsonb) from public,anon,authenticated,service_role;

create or replace function toolbox_private.plc_participation_data(p_unit_id uuid,p_minutes_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_meeting_date date; previous_date date; year_start date; people jsonb; unknown_count integer;
begin
 select d.meeting_date into v_meeting_date from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC minutes unavailable';end if;
 select max(prior_date) into previous_date from (
  select d.meeting_date prior_date from toolbox_private.plc_minutes_documents d
  where d.unit_id=p_unit_id and d.deleted_at is null and d.meeting_date<v_meeting_date
   and exists(select 1 from toolbox_private.plc_minutes_revisions r where r.unit_id=d.unit_id and r.minutes_id=d.id and r.action='submit')
  union all
  select a.event_date from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date<v_meeting_date and a.event_type='plc'
   and toolbox_private.plc_attendance_sheet_eligible(a.plc_roster_verified,a.plc_cancelled,a.roster)
 ) held;
 year_start:=make_date(extract(year from v_meeting_date)::integer-case when extract(month from v_meeting_date)<8 then 1 else 0 end,8,1);
 select count(*) into unknown_count from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date between year_start and v_meeting_date
  and a.event_type in ('troop-meeting','campout','service-project','other') and a.plc_cancelled is not true and not toolbox_private.plc_attendance_sheet_eligible(a.plc_roster_verified,a.plc_cancelled,a.roster);
 with entries as (
  select a.id,a.event_date,a.title,case when a.event_type='troop-meeting' then 'meeting' else 'event' end as kind,x.value v
  from public.toolbox_attendance a cross join lateral jsonb_array_elements(a.roster) x
  where a.unit_id=p_unit_id and a.event_date<=v_meeting_date and a.event_date>=least(year_start,coalesce(previous_date,year_start))
    and a.event_type in ('troop-meeting','campout','service-project','other') and toolbox_private.plc_attendance_sheet_eligible(a.plc_roster_verified,a.plc_cancelled,a.roster)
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
 ), complete_roster as (
  select * from per_person
  union all
  select m.id::text,p.id::text,m.display_name,coalesce(p.name,'Unassigned'),
   0::bigint,0::bigint,0::bigint,0::bigint,0::bigint,0::bigint,0::bigint,0::bigint,'[]'::jsonb
  from public.members m left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
  left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
  where m.unit_id=p_unit_id and m.active and m.member_type='youth' and (p_patrol_id is null or p.id=p_patrol_id)
   and not exists(select 1 from per_person h where h.member_id=m.id::text and h.patrol_id is not distinct from p.id::text)
 ) select coalesce(jsonb_agg(to_jsonb(p) order by p.patrol_name,p.display_name,p.member_id),'[]'::jsonb) into people from complete_roster p;
 return jsonb_build_object('prior_meeting_date',previous_date,'year_start',year_start,'through',v_meeting_date,'unverified_sheet_count',unknown_count,
  'individuals',people,'advancement',toolbox_private.plc_earned_advancement(p_unit_id,p_patrol_id,v_meeting_date,previous_date,year_start),
  'advancement_note','Earned advancement uses published Scoutbook BIAR dates for the current active roster; incomplete or older exports may omit awards. Annotated, ambiguous, invalid and future dates and progress percentages are not counted.');
end;$$;
revoke all on function toolbox_private.plc_participation_data(uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Capture independent, immutable automatic data at approval, including patrols
-- without submitted reports. Preserve the existing attendance snapshot trigger.
-- Approved minutes are readable only through existing restricted history access.
create or replace function toolbox_private.snapshot_plc_meeting_attendance()
returns trigger language plpgsql security definer set search_path='' as $$
declare patrol_data jsonb;
begin
 if new.action in ('submit','approve') then
  new.snapshot:=new.snapshot||jsonb_build_object('attendance_data',toolbox_private.plc_meeting_attendance_data(new.unit_id,new.minutes_id));
 end if;
 if new.action='approve' then
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'data',toolbox_private.plc_participation_data(new.unit_id,new.minutes_id,p.id)) order by p.name,p.id),'[]'::jsonb)
   into patrol_data
   from public.patrols p
   where p.unit_id=new.unit_id and (p.active or exists(
    select 1 from toolbox_private.plc_reports r where r.unit_id=p.unit_id and r.minutes_id=new.minutes_id and r.patrol_id=p.id
   ));
  new.snapshot:=new.snapshot||jsonb_build_object('leadership_data',jsonb_build_object(
   'troop',toolbox_private.plc_participation_data(new.unit_id,new.minutes_id,null),
   'equipment',toolbox_private.plc_equipment_data(new.unit_id,new.minutes_id),
   'patrols',patrol_data));
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.snapshot_plc_meeting_attendance() from public,anon,authenticated,service_role;
