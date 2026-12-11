-- Historical leaderboard identity and calendar-month selection.
begin;
-- Snapshot only the abbreviated name and member type, not new raw identity data.
-- Account deletion retains the existing foreign-key erasure behavior.
alter table toolbox_private.login_race_events
 add column snapshot_label text,
 add column snapshot_member_type text;

-- Only backfill retained events whose existing membership link predates the
-- session. Unresolvable past identities remain unattributed, never guessed.
update toolbox_private.login_race_events e
set snapshot_label=split_part(trim(m.display_name),' ',1)||
 case when position(' ' in trim(m.display_name))>0 then ' '||left(regexp_replace(trim(m.display_name),'^.*[[:space:]]+',''),1)||'.' else '' end,
 snapshot_member_type=m.member_type
from public.member_accounts a join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
where a.unit_id=e.unit_id and a.profile_id=e.profile_id and a.linked_at<=e.signed_in_at
 and m.member_type in ('youth','adult') and not toolbox_private.is_system_profile(a.unit_id,a.profile_id);

create function toolbox_private.snapshot_login_race_identity()
returns trigger language plpgsql set search_path='' as $$
begin
 new.snapshot_label:=null;new.snapshot_member_type:=null;
 select split_part(trim(m.display_name),' ',1)||
  case when position(' ' in trim(m.display_name))>0 then ' '||left(regexp_replace(trim(m.display_name),'^.*[[:space:]]+',''),1)||'.' else '' end,
  m.member_type
 into new.snapshot_label,new.snapshot_member_type
 from public.member_accounts a join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
 where a.unit_id=new.unit_id and a.profile_id=new.profile_id and m.active
  and toolbox_private.login_race_member(a.unit_id,a.profile_id,false)
  and not toolbox_private.is_system_profile(a.unit_id,a.profile_id)
 order by a.linked_at desc,m.id limit 1;
 return new;
end;$$;
revoke all on function toolbox_private.snapshot_login_race_identity() from public,anon,authenticated,service_role;
create trigger snapshot_login_race_identity before insert on toolbox_private.login_race_events
for each row execute function toolbox_private.snapshot_login_race_identity();

create or replace function toolbox_private.read_login_race_v2(p_unit_id uuid,p_period text,p_day date,p_include_adults boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; today date:=(statement_timestamp() at time zone 'America/New_York')::date;
 first_day date; last_day date; tracking date; out_rows jsonb; mine jsonb;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,false) then raise exception 'Active unit membership required' using errcode='42501';end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=actor) then raise exception 'Valid session required' using errcode='42501';end if;
 if p_period='week' then first_day:=date_trunc('week',today::timestamp)::date;last_day:=first_day+6;
 elsif p_period='month' and (p_day is null or p_day<=today) then
  first_day:=date_trunc('month',coalesce(p_day,today)::timestamp)::date;
  last_day:=(first_day+interval '1 month - 1 day')::date;
  if p_day is not null then last_day:=least(last_day,today);end if;
 elsif p_period='day' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=p_day;
 elsif p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today;
 else raise exception 'Invalid race period' using errcode='22023';end if;
 select ((case when p_include_adults then greatest(tracking_started_at,adult_tracking_started_at) else tracking_started_at end) at time zone 'America/New_York')::date into tracking from toolbox_private.login_race_settings where singleton;
 with recorded as (
  select e.profile_id,e.snapshot_member_type as member_type,
   (array_agg(e.snapshot_label order by e.signed_in_at,e.session_id))[1] as label,
   count(*)::int as n
  from toolbox_private.login_race_events e
  where e.unit_id=p_unit_id
   and e.snapshot_label is not null
   and (e.snapshot_member_type='youth' or (coalesce(p_include_adults,false) and e.snapshot_member_type='adult'))
   and e.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and e.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'
  group by e.profile_id,e.snapshot_member_type
 ), counted as (
  select * from recorded
  union all
  -- Preserve a zero-count personal result for an eligible current viewer.
  select distinct a.profile_id,m.member_type,split_part(trim(m.display_name),' ',1)||
   case when position(' ' in trim(m.display_name))>0 then ' '||left(regexp_replace(trim(m.display_name),'^.*[[:space:]]+',''),1)||'.' else '' end,0
  from public.member_accounts a join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
  join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id
  where a.unit_id=p_unit_id and a.profile_id=actor and m.active and not toolbox_private.is_system_profile(a.unit_id,a.profile_id)
   and ((m.member_type='youth' and r.role_code='scout') or
    (coalesce(p_include_adults,false) and m.member_type='adult' and r.role_code in ('admin','unit_admin','leader','parent')))
   and not exists(select 1 from recorded h where h.profile_id=a.profile_id and h.member_type=m.member_type)
 ), ranked as (
  select *,case when n>0 then rank() over(order by n desc) else null end as pos from counted
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',label,'count',n,'rank',pos,'self',profile_id=actor,'member_type',member_type) order by pos,label,profile_id) filter(where n>0),'[]'::jsonb),
   (jsonb_agg(jsonb_build_object('count',n,'rank',pos)) filter(where profile_id=actor))->0
 into out_rows,mine from ranked;
 return jsonb_build_object('rows',out_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,'tracking_start',tracking,'include_adults',coalesce(p_include_adults,false),
  'unattributed_events',(select count(*) from toolbox_private.login_race_events e where e.unit_id=p_unit_id and e.snapshot_label is null
   and e.signed_in_at>=first_day::timestamp at time zone 'America/New_York'
   and e.signed_in_at<(last_day+1)::timestamp at time zone 'America/New_York'));
end;$$;

-- Patrol activity participation uses the saved event roster as the denominator.
-- Unmarked roster entries are opportunities with no recorded participation,
-- not confirmed absences. Excused entries and entirely unmarked sheets remain
-- excluded. Individual Scout counts and meeting/PLC rules are unchanged.
create or replace function toolbox_private.read_attendance_leaderboard(p_unit_id uuid,p_metric text,p_group text,p_period text,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid uuid; today date:=(statement_timestamp() at time zone 'America/New_York')::date;
 first_day date; last_day date; skipped integer; result_rows jsonb; mine jsonb;
begin
 if not toolbox_private.login_race_member(p_unit_id,actor,false) then
  raise exception 'Active unit membership required' using errcode='42501';end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=actor) then
  raise exception 'Valid session required' using errcode='42501';end if;
 if p_metric is null or p_metric not in ('meetings','activities') or p_group is null or p_group not in ('scouts','patrols') then
  raise exception 'Invalid attendance board' using errcode='22023';end if;
 if p_period='week' then first_day:=date_trunc('week',today::timestamp)::date;last_day:=first_day+6;
 elsif p_period='month' and (p_day is null or p_day<=today) then
  first_day:=date_trunc('month',coalesce(p_day,today)::timestamp)::date;
  last_day:=(first_day+interval '1 month - 1 day')::date;
  if p_day is not null then last_day:=least(last_day,today);end if;
 elsif p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today;
 else raise exception 'Invalid leaderboard period' using errcode='22023';end if;
 with sheets as materialized (
  select a.id,a.event_date,a.roster,case when p_metric='activities' then exists(
    select 1 from jsonb_array_elements(a.roster) r
    where coalesce(btrim(r->>'member_id'),'')<>'' and r->>'status' in ('present','absent')
   ) else toolbox_private.plc_attendance_sheet_eligible(a.plc_roster_verified,a.plc_cancelled,a.roster) end as eligible
  from public.toolbox_attendance a
  where a.unit_id=p_unit_id and a.event_date between first_day and least(last_day,today)
   and a.plc_cancelled is not true
   and ((p_metric='meetings' and a.event_type='troop-meeting') or
        (p_metric='activities' and a.event_type not in ('troop-meeting','plc')))
 ), entries as (
  -- Count one opportunity per saved member per held activity for patrol rates.
  -- Unmarked duplicates do not override an explicit status. Conflicting
  -- explicit statuses or patrol assignments cannot earn a point.
  select s.id as sheet_id,s.event_date,r->>'member_id' as member_id,min(r->>'patrol_id') as patrol_id,
   min(nullif(btrim(r->>'display_name'),'')) as display_name,
   min(nullif(btrim(r->>'patrol_name'),'')) as patrol_name,
   coalesce(min(r->>'status') filter(where r->>'status' in ('present','absent')),'unmarked') as status
  from sheets s cross join lateral jsonb_array_elements(s.roster) r
  where s.eligible and coalesce(btrim(r->>'member_id'),'')<>''
   and (r->>'status' in ('present','absent') or
        (p_metric='activities' and p_group='patrols' and r->>'status'='unmarked'))
  group by s.id,s.event_date,r->>'member_id'
  having count(distinct r->>'status') filter(where r->>'status' in ('present','absent'))<=1
   and count(distinct coalesce(r->>'patrol_id',''))=1
 ), own_scout as (
  select distinct m.id from public.member_accounts a join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
  where a.profile_id=actor and a.unit_id=p_unit_id and m.active and m.member_type='youth'
 ), own_patrol as (
  -- Derive the viewer's historical patrol from the saved attendance snapshot.
  select distinct e.patrol_id as id from entries e join own_scout s on s.id::text=e.member_id
  where e.patrol_id is not null and e.patrol_id<>''
 ), historical_scores as (
  -- Saved attendance rosters contain youth members only. Do not join today's
  -- roster, which changes when members depart, move patrols, or are renamed.
  select e.member_id as id,
   coalesce((array_agg(e.display_name order by e.event_date,e.sheet_id) filter(where e.display_name is not null))[1],'Scout') as name,
   (count(*) filter(where e.status='present'))::numeric as score,
   exists(select 1 from own_scout o where o.id::text=e.member_id) as is_self
  from entries e where p_group='scouts' group by e.member_id
  union all
  select e.patrol_id as id,
   coalesce((array_agg(e.patrol_name order by e.event_date,e.sheet_id,e.member_id) filter(where e.patrol_name is not null))[1],'Patrol'),
   round(100.0*count(*) filter(where e.status='present')/count(*),1),
   exists(select 1 from own_patrol o where o.id=e.patrol_id)
  from entries e where p_group='patrols' and e.patrol_id is not null and e.patrol_id<>''
  group by e.patrol_id
 ), scores as (
  select id,case when p_group='patrols' then name else split_part(trim(name),' ',1)||
   case when position(' ' in trim(name))>0 then ' '||left(regexp_replace(trim(name),'^.*[[:space:]]+',''),1)||'.' else '' end end as label,
   score,is_self from historical_scores
 ), ranked as (
  select *,case when score>0 or (p_metric='activities' and p_group='patrols') then rank() over(order by score desc) else null end as pos from scores
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',label,'count',score,'rank',pos,'self',is_self) order by pos,label,id) filter(where score>0 or (p_metric='activities' and p_group='patrols')),'[]'::jsonb),
  (jsonb_agg(jsonb_build_object('count',score,'rank',pos) order by id) filter(where is_self))->0,
  (select count(*)::int from sheets where not eligible)
 into result_rows,mine,skipped from ranked;
 return jsonb_build_object('rows',result_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,
  'skipped_sheets',skipped,'metric',p_metric,'group',p_group,
  'eligibility_rule',case when p_metric='activities' then 'recorded-status' else 'complete-sheet' end,
  'patrol_rate_rule',case when p_metric='activities' and p_group='patrols' then 'snapshot-opportunities' else null end);
end;$$;
revoke all on function toolbox_private.read_attendance_leaderboard(uuid,text,text,text,date) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_attendance_leaderboard(uuid,text,text,text,date) to authenticated;

commit;
