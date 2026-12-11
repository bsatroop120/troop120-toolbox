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
 elsif p_period='month' then first_day:=date_trunc('month',today::timestamp)::date;last_day:=(first_day+interval '1 month - 1 day')::date;
 elsif p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today;
 else raise exception 'Invalid leaderboard period' using errcode='22023';end if;
 with sheets as materialized (
  select a.id,a.roster,case when p_metric='activities' then exists(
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
  select r->>'member_id' as member_id,min(r->>'patrol_id') as patrol_id,
   coalesce(min(r->>'status') filter(where r->>'status' in ('present','absent')),'unmarked') as status
  from sheets s cross join lateral jsonb_array_elements(s.roster) r
  where s.eligible and coalesce(btrim(r->>'member_id'),'')<>''
   and (r->>'status' in ('present','absent') or
        (p_metric='activities' and p_group='patrols' and r->>'status'='unmarked'))
  group by s.id,r->>'member_id'
  having count(distinct r->>'status') filter(where r->>'status' in ('present','absent'))<=1
   and count(distinct coalesce(r->>'patrol_id',''))=1
 ), own_scout as (
  select distinct m.id from public.member_accounts a join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
  where a.profile_id=actor and a.unit_id=p_unit_id and m.active and m.member_type='youth'
 ), own_patrol as (
  select distinct pm.patrol_id as id from public.patrol_members pm join own_scout s on s.id=pm.member_id
  where pm.unit_id=p_unit_id
 ), scores as (
  select m.id,split_part(trim(m.display_name),' ',1)||
   case when position(' ' in trim(m.display_name))>0 then ' '||left(regexp_replace(trim(m.display_name),'^.*[[:space:]]+',''),1)||'.' else '' end as label,
   (count(*) filter(where e.status='present'))::numeric as score,
   exists(select 1 from own_scout o where o.id=m.id) as is_self
  from entries e join public.members m on m.unit_id=p_unit_id and m.id::text=e.member_id
  where p_group='scouts' and m.active and m.member_type='youth'
  group by m.id,m.display_name
  union all
  select p.id,p.name,round(100.0*count(*) filter(where e.status='present')/count(*),1),
   exists(select 1 from own_patrol o where o.id=p.id)
  from entries e join public.patrols p on p.unit_id=p_unit_id and p.id::text=e.patrol_id
  where p_group='patrols' and p.active
  group by p.id,p.name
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
