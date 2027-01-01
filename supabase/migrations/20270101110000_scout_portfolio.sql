-- Project only the requested Scout's recorded decisions. Never grant families
-- access to attendance sheets, other roster entries or raw calendar feeds.
create function public.get_toolbox_scout_portfolio_attendance(p_unit_id uuid,p_scout_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; today date:=(now() at time zone 'America/New_York')::date;
begin
 if auth.uid() is null or public.can_read_toolbox_advancement(p_unit_id,p_scout_id) is not true
 then raise exception 'Scout access required' using errcode='42501';end if;

 -- Eligibility comes from the saved roster at the event, never today's expanded
 -- editor roster. Imported members' account creation times are not join dates.
 with sheets as materialized (
  select a.id,a.event_date,a.event_type,a.title,t.name,min(entry->>'status') as decision
  from public.toolbox_attendance a
  join public.toolbox_attendance_types t on t.unit_id=a.unit_id and t.code=a.event_type
  join public.members m on m.unit_id=a.unit_id and m.id=p_scout_id and m.active and m.member_type='youth'
  cross join lateral jsonb_array_elements(a.roster) entry
  where a.unit_id=p_unit_id and a.event_date<=today and a.plc_cancelled is not true
   and a.event_date>=coalesce(nullif(to_jsonb(m)->>'joined_on','')::date,'-infinity'::date)
   and entry->>'member_id'=p_scout_id::text and entry->>'status' in ('present','absent')
   and entry->>'eligible' is distinct from 'false'
   and a.event_type not in ('plc','parent','committee','parent-meeting','committee-meeting')
   and (t.name||' '||a.title) !~* '\m(plc|patrol leaders?[''’]? council|parents?[''’]? (meeting|night)|committee meetings?|cancelled|canceled)\M'
   and (a.event_type<>'troop-meeting' or toolbox_private.plc_attendance_sheet_eligible(a.plc_roster_verified,a.plc_cancelled,a.roster))
  group by a.id,t.name
  having count(distinct entry->>'status')=1 and count(distinct coalesce(entry->>'patrol_id',''))=1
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
    or e->>'cancelled'='true' or e->>'canceled'='true' or t.event_type in ('noMeeting','leadership')
    or (e->>'ends_at')::timestamptz>now()) as excluded
  from events v join sheets s on lower(btrim(e->>'title'))=lower(btrim(s.title))
   and ((e->>'starts_at')::timestamptz at time zone 'America/New_York')::date=s.event_date
  left join toolbox_private.annual_calendar_event_types t on t.unit_id=p_unit_id and t.source=v.source and t.event_key=e->>'event_key'
  group by s.id
 )
 select jsonb_build_object('types',toolbox_private.annual_catalog_for_unit(p_unit_id)->'types',
  'rows',coalesce(jsonb_agg(jsonb_build_object('date',s.event_date,'title',s.title,
   'code',s.event_type,'name',s.name,'status',s.decision,'matched',m.n=1,
   'override_type',case when m.n=1 then m.override_type end,
   'event_type',case when m.n=1 then m.calendar_type end)
   order by s.event_date desc,s.title,s.id),'[]'::jsonb)) into result
 from sheets s left join matches m on m.id=s.id where m.excluded is not true;
 return result;
end;$$;
revoke all on function public.get_toolbox_scout_portfolio_attendance(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_scout_portfolio_attendance(uuid,uuid) to authenticated;
