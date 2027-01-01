-- Shared, read-only projection of recorded attendance opportunities. Saved rosters
-- establish eligibility; current assignments are used only if the old roster
-- did not have a patrol snapshot field. An entirely unmarked sheet is not evidence
-- of attendance. Do not mutate records or change PLC minutes eligibility.
create function toolbox_private.attendance_opportunities(p_unit_id uuid,p_first date,p_last date)
returns table(sheet_id uuid,event_date date,title text,code text,name text,member_id text,display_name text,patrol_id text,patrol_name text,status text,matched boolean,override_type text,event_type text,meeting boolean)
language sql stable set search_path='' as $$
 with sheets as materialized (
 select a.id,a.event_date,a.event_type,a.title,t.name,a.roster
 from public.toolbox_attendance a
 join public.toolbox_attendance_types t on t.unit_id=a.unit_id and t.code=a.event_type
 where a.unit_id=p_unit_id and a.event_date between p_first and least(p_last,(now() at time zone 'America/New_York')::date)
 and a.plc_cancelled is not true
 and a.event_type not in ('plc','parent','committee','parent-meeting','committee-meeting')
 and (t.name||' '||a.title) !~* '\m(plc|patrol leaders?[''’]? council|parents?[''’]? (meeting|night)|committee meetings?|leader training|adult training|cancelled|canceled|no (troop )?meetings?)\M'
 and (exists(select 1 from jsonb_array_elements(a.roster) x where coalesce(btrim(x->>'member_id'),'')<>'' and x->>'status' in ('present','absent','excused'))
      or (a.plc_roster_verified is true and a.plc_cancelled is false))
 ), live as materialized (
  select 'scoutbook' as source,e from public.toolbox_scoutbook_calendar_events c cross join lateral jsonb_array_elements(c.events) e where c.unit_id=p_unit_id and c.enabled
  union all
  select 'google',e from public.toolbox_google_calendar_events c cross join lateral jsonb_array_elements(c.events) e where c.unit_id=p_unit_id and c.enabled
 ), retained as (
  select 'scoutbook' as source,event as e from toolbox_private.annual_calendar_history where unit_id=p_unit_id
  union all select 'google',event from toolbox_private.annual_google_calendar_history where unit_id=p_unit_id
 ), events as (
  select * from live union all
  select * from retained r where not exists(select from live l where l.source=r.source and l.e->>'event_key'=r.e->>'event_key')
 ), matches as (
  -- Sheets have no calendar FK. Resolve only unique exact event matches.
  select s.id,count(*) as n,min(t.event_type) as override_type,min(e->>'event_type') as calendar_type,
   bool_or(lower(coalesce(e->>'status','')) in ('canceled','cancelled')
    or e->>'cancelled'='true' or e->>'canceled'='true' or t.event_type in ('noMeeting','leadership') or lower(coalesce(e->>'event_type','')) in ('no meeting','no troop meeting','leadership','plc','plc meeting','committee meeting','leader training','adult training')
    or (e->>'ends_at')::timestamptz>now()) as excluded
  from events v join sheets s on lower(btrim(e->>'title'))=lower(btrim(s.title))
   and ((e->>'starts_at')::timestamptz at time zone 'America/New_York')::date=s.event_date
  left join toolbox_private.annual_calendar_event_types t on t.unit_id=p_unit_id and t.source=v.source and t.event_key=e->>'event_key'
  group by s.id
 ), entries as (
 select s.id,s.event_date,s.title,s.event_type,s.name,e->>'member_id' member_id,
 min(nullif(btrim(e->>'display_name'),'')) display_name,
 min(nullif(e->>'patrol_id','')) snapshot_patrol,
 min(nullif(btrim(e->>'patrol_name'),'')) snapshot_name,
 bool_or(e ? 'patrol_id') has_snapshot,
 case when bool_or(e->>'status'='present') then 'present' else 'absent' end status
 from sheets s cross join lateral jsonb_array_elements(s.roster) e
 where coalesce(btrim(e->>'member_id'),'')<>'' 
 group by s.id,s.event_date,s.title,s.event_type,s.name,e->>'member_id'
 having not bool_or(coalesce(e->>'eligible','')='false' or coalesce(e->>'status','')='excused')
 and count(distinct e->>'status') filter(where e->>'status' in ('present','absent'))<=1
 and count(distinct coalesce(e->>'patrol_id',''))<=1
 )
 select e.id,e.event_date,e.title,e.event_type,e.name,e.member_id,coalesce(e.display_name,m.display_name,'Scout'),
 case when e.has_snapshot then e.snapshot_patrol else pm.patrol_id::text end,
 case when e.has_snapshot then coalesce(e.snapshot_name,'Patrol') else p.name end,
 e.status,coalesce(v.n=1,false),case when v.n=1 then v.override_type end,case when v.n=1 then v.calendar_type end,
 case when v.n=1 and v.override_type is not null then v.override_type='meeting'
 when v.n=1 and lower(coalesce(v.calendar_type,'')) in ('meeting','troop meeting','troop meetings') then true else e.event_type='troop-meeting' end
 from entries e
 left join matches v on v.id=e.id
 left join public.members m on m.unit_id=p_unit_id and m.id::text=e.member_id
 left join public.patrol_members pm on pm.unit_id=p_unit_id and pm.member_id=m.id
 left join public.patrols p on p.unit_id=p_unit_id and p.id=pm.patrol_id
 where v.excluded is not true
 and (m.id is null or m.member_type='youth')
 and e.event_date>=coalesce(nullif(to_jsonb(m)->>'joined_on','')::date,'-infinity'::date);
$$;
revoke all on function toolbox_private.attendance_opportunities(uuid,date,date) from public,anon,authenticated,service_role;

-- Personal projection keeps the original permission boundary and response.
create or replace function public.get_toolbox_scout_portfolio_attendance(p_unit_id uuid,p_scout_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.can_read_toolbox_advancement(p_unit_id,p_scout_id) is not true
 then raise exception 'Scout access required' using errcode='42501';end if;
 return jsonb_build_object('types',toolbox_private.annual_catalog_for_unit(p_unit_id)->'types',
 'rows',coalesce((select jsonb_agg(to_jsonb(e)-array['sheet_id','member_id','display_name','patrol_id','patrol_name','event_date']||jsonb_build_object('date',e.event_date) order by e.event_date desc,e.title,e.sheet_id)
 from toolbox_private.attendance_opportunities(p_unit_id,'1900-01-01'::date,(now() at time zone 'America/New_York')::date) e where e.member_id=p_scout_id::text and exists(select from public.members m where m.id=p_scout_id and m.unit_id=p_unit_id and m.active and m.member_type='youth')),'[]'::jsonb));
end;$$;

-- The existing patrol navigation scope is authoritative. Individual details are
-- limited to current active patrol Scouts, including their previous patrol history.
-- Former members contribute only anonymous event-level historical totals.
create function public.get_toolbox_patrol_attendance_report(p_unit_id uuid,p_patrol_id uuid,p_first date,p_last date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) is not true
 then raise exception 'Patrol access required' using errcode='42501';end if;
 if p_first is null or p_last is null or p_first>p_last or p_first<'1900-01-01'::date or p_last>(now() at time zone 'America/New_York')::date
 then raise exception 'Invalid report period' using errcode='22023';end if;
 with members as materialized (
 select m.id,m.display_name from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
 where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth'
 ), opportunities as materialized (
 select * from toolbox_private.attendance_opportunities(p_unit_id,p_first,p_last)
 ), totals as (
 select e.sheet_id,e.event_date,e.title,e.code,e.name,e.matched,e.override_type,e.event_type,e.meeting,
 count(*) filter(where e.status='present') attended,count(*) total
 from opportunities e where e.patrol_id=p_patrol_id::text group by 1,2,3,4,5,6,7,8,9
 )
 select jsonb_build_object('types',toolbox_private.annual_catalog_for_unit(p_unit_id)->'types',
 'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name) order by lower(m.display_name),m.id) from members m),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(e)-array['display_name','patrol_id','patrol_name','event_date']||jsonb_build_object('date',e.event_date) order by e.event_date desc,e.title,e.sheet_id,e.member_id)
 from opportunities e join members m on m.id::text=e.member_id),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(t)-'event_date'||jsonb_build_object('date',t.event_date) order by t.event_date desc,t.title,t.sheet_id) from totals t),'[]'::jsonb))
 into result;
 return result;
end;$$;
revoke all on function public.get_toolbox_patrol_attendance_report(uuid,uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_patrol_attendance_report(uuid,uuid,date,date) to authenticated;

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
 with entries as materialized (
 select e.* from toolbox_private.attendance_opportunities(p_unit_id,first_day,last_day) e
 where e.meeting=(p_metric='meetings')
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
  select *,case when score>0 or p_group='patrols' then rank() over(order by score desc) else null end as pos from scores
 )
 select coalesce(jsonb_agg(jsonb_build_object('name',label,'count',score,'rank',pos,'self',is_self) order by pos,label,id) filter(where score>0 or p_group='patrols'),'[]'::jsonb),
  (jsonb_agg(jsonb_build_object('count',score,'rank',pos) order by id) filter(where is_self))->0,
  (select count(*)::int from public.toolbox_attendance a where a.unit_id=p_unit_id and a.event_date between first_day and least(last_day,today) and a.plc_cancelled is not true and ((p_metric='meetings' and a.event_type='troop-meeting') or (p_metric='activities' and a.event_type not in ('troop-meeting','plc','parent','committee','parent-meeting','committee-meeting'))) and not exists(select from jsonb_array_elements(a.roster) x where x->>'status' in ('present','absent','excused')) and not (a.plc_roster_verified is true and a.plc_cancelled is false))
 into result_rows,mine,skipped from ranked;
 return jsonb_build_object('rows',result_rows,'mine',mine,'start',first_day,'end',last_day,'today',today,
  'skipped_sheets',skipped,'metric',p_metric,'group',p_group,
  'eligibility_rule','recorded-status',
  'patrol_rate_rule',case when p_group='patrols' then 'snapshot-opportunities' else null end);
end;$$;
