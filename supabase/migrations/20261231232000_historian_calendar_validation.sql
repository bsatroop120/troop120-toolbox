-- Historian alone uses the retained Annual Calendar as well as the live event catalog.
-- Keep current entries authoritative and use the existing cross-source signature rule.
create or replace function toolbox_private.check_historian_calendar_link()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_row record;
begin
 if new.calendar_event_key is null then return new;end if;
 with current_sources as (
  select 'scoutbook'::text as source,events,refreshed_at from public.toolbox_scoutbook_calendar_events where unit_id=new.unit_id and enabled
  union all
  select 'google',events,refreshed_at from public.toolbox_google_calendar_events where unit_id=new.unit_id and enabled
 ), snapshots as (
  select s.source,s.events from toolbox_private.annual_calendar_snapshots s join current_sources c using(source)
  where s.unit_id=new.unit_id and s.refreshed_at=c.refreshed_at and toolbox_private.rsvp_setup_visible(new.unit_id,s.source)
 ), current_keys as (
  select e->>'event_key' as k from current_sources c cross join lateral jsonb_array_elements(c.events) e
 ), annual_items as (
  select s.source,e as item from snapshots s cross join lateral jsonb_array_elements(s.events) e
 ), retained as (
  select 'scoutbook'::text as source,h.event as item,h.starts_at,h.ends_at from toolbox_private.annual_calendar_history h where h.unit_id=new.unit_id and exists(select 1 from snapshots s where s.source='scoutbook')
  union all
  select 'google',h.event,h.starts_at,h.ends_at from toolbox_private.annual_google_calendar_history h where h.unit_id=new.unit_id and exists(select 1 from snapshots s where s.source='google')
 ), candidates as (
  select source,item from annual_items
  union all
  select r.source,r.item from retained r
  where greatest(r.starts_at,r.ends_at-interval '1 microsecond') >=
   (make_date(toolbox_private.annual_scouting_year(now())-toolbox_private.annual_retention_years(new.unit_id),8,1)::timestamp at time zone 'America/New_York')
   and not exists(select 1 from annual_items a where a.item->>'event_key'=r.item->>'event_key')
 ), annual_parsed as (
  select distinct item->>'event_key' as event_key,source,item->>'title' as title,
   (item->>'starts_at')::timestamptz as starts_at,(item->>'ends_at')::timestamptz as ends_at,
   coalesce((item->>'all_day')::boolean,false) as all_day
  from candidates
  where item->>'event_key' ~ ('^'||source||':[a-f0-9]{64}$')
   and not exists(select 1 from current_keys where k=item->>'event_key')
   and lower(coalesce(item->>'status','')) not in ('cancelled','canceled')
   and coalesce(item->>'cancelled','false')<>'true' and coalesce(item->>'canceled','false')<>'true'
   and jsonb_typeof(item->'title')='string' and jsonb_typeof(item->'starts_at')='string' and jsonb_typeof(item->'ends_at')='string'
 ), valid_annual as (
  select * from annual_parsed where ends_at>=starts_at
 ), unique_annual as (
  select event_key from valid_annual group by event_key having count(*)=1
 ), catalog as materialized (
  select * from toolbox_private.trip_details_catalog(new.unit_id)
  union all
  select a.event_key,a.source,a.title,a.starts_at,a.ends_at,
   jsonb_build_array(lower(btrim(regexp_replace(a.title,'[[:space:]]+',' ','g'))),extract(epoch from a.starts_at),extract(epoch from a.ends_at),a.all_day)
  from valid_annual a join unique_annual u using(event_key)
 ), groups as (
  select signature,array_agg(event_key order by event_key) as ks,count(*)=count(distinct source) as unambiguous from catalog group by signature
 )
 select c.event_key,c.title,c.ends_at,case when g.unambiguous then g.ks else array[c.event_key] end as keys
 into event_row from catalog c join groups g on g.signature=c.signature where c.event_key=new.calendar_event_key;
 if not found or event_row.ends_at>clock_timestamp() or lower(event_row.title)~'\m(cancelled|canceled)\M' then raise exception 'Select a past, non-canceled event from this unit';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=new.unit_id and x.state<>'trashed' and x.calendar_event_key=any(event_row.keys)) then raise exception 'A history record already references this calendar event';end if;
 return new;
end;$$;
