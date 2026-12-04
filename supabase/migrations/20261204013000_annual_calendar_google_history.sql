-- 130: Historical retention for the original shared Google Calendar source.
-- Keep Scoutbook history separate and never infer Google provider lookback.
begin;
create table toolbox_private.annual_google_calendar_history(
 unit_id uuid not null references public.units(id) on delete restrict,
 event_key text not null check(event_key ~ '^google:[a-f0-9]{64}$'),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>=starts_at),
 event jsonb not null check(jsonb_typeof(event)='object' and octet_length(event::text)<=4096),
 last_seen_at timestamptz not null,
 primary key(unit_id,event_key)
);
create index annual_google_calendar_history_dates_idx on toolbox_private.annual_google_calendar_history(unit_id,starts_at,ends_at);
alter table toolbox_private.annual_google_calendar_history enable row level security;
revoke all on toolbox_private.annual_google_calendar_history from public,anon,authenticated,service_role;

create function toolbox_private.capture_annual_google_calendar_history()
returns trigger language plpgsql security definer set search_path='' as $$
declare cutoff timestamptz; boundary timestamptz;
begin
 if new.source<>'google' then return new;end if;
 cutoff:=make_date(toolbox_private.annual_scouting_year(new.refreshed_at)-toolbox_private.annual_retention_years(new.unit_id),8,1)::timestamp at time zone 'America/New_York';
 boundary:=new.window_start::timestamp at time zone 'America/New_York';
 if tg_op='UPDATE' and new.window_start>old.window_start then
  insert into toolbox_private.annual_google_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
  select distinct on(e->>'event_key') new.unit_id,e->>'event_key',(e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz,e,old.refreshed_at
  from jsonb_array_elements(old.events) e
  where (e->>'ends_at')::timestamptz<=old.refreshed_at
  and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz-interval '1 microsecond')<boundary
  and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz-interval '1 microsecond')>=cutoff
  and not exists(select 1 from jsonb_array_elements(new.events) fresh where fresh->>'event_key'=e->>'event_key')
  order by e->>'event_key'
  on conflict(unit_id,event_key) do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at,event=excluded.event,last_seen_at=excluded.last_seen_at;
 end if;
 delete from toolbox_private.annual_google_calendar_history h where h.unit_id=new.unit_id
 and (greatest(h.starts_at,h.ends_at-interval '1 microsecond')<cutoff
 or exists(select 1 from jsonb_array_elements(new.events) e where e->>'event_key'=h.event_key));
 return new;
end;$$;
create trigger annual_calendar_capture_google_history after insert or update on toolbox_private.annual_calendar_snapshots
 for each row execute function toolbox_private.capture_annual_google_calendar_history();

create function toolbox_private.clear_replaced_annual_google_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.feed_url is distinct from new.feed_url then
  delete from toolbox_private.annual_google_calendar_history where unit_id=new.unit_id;
  delete from toolbox_private.annual_calendar_snapshots where unit_id=new.unit_id and source='google';
 end if;
 return new;
end;$$;
create trigger google_calendar_clear_replaced_history after update of feed_url on toolbox_private.google_calendar_settings
 for each row execute function toolbox_private.clear_replaced_annual_google_history();

create function toolbox_private.prune_annual_google_history_on_retention()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from toolbox_private.annual_google_calendar_history h where h.unit_id=new.unit_id
 and greatest(h.starts_at,h.ends_at-interval '1 microsecond')<
 (make_date(toolbox_private.annual_scouting_year(clock_timestamp())-new.completed_years,8,1)::timestamp at time zone 'America/New_York');
 return new;
end;$$;
create trigger annual_calendar_retention_prune_google_history after insert or update on toolbox_private.annual_calendar_retention
 for each row execute function toolbox_private.prune_annual_google_history_on_retention();

create or replace function public.get_toolbox_annual_calendar_year(p_unit_id uuid,p_source text,p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s jsonb; items jsonb; n integer; y integer; retained integer; lo timestamptz; hi timestamptz;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 retained:=toolbox_private.annual_retention_years(p_unit_id);
 y:=toolbox_private.annual_scouting_year(now());
 if p_year is null or p_year<y-retained or p_year>y+1 then raise exception 'Scouting year outside retention range';end if;
 s:=public.get_toolbox_annual_calendar_snapshot(p_unit_id,p_source);
 if s is null then return null;end if;
 lo:=make_date(p_year,8,1)::timestamp at time zone 'America/New_York';
 hi:=make_date(p_year+1,8,1)::timestamp at time zone 'America/New_York';
 with current_events as (
  select e as item from jsonb_array_elements(s->'events') e
 ), combined as (
  select item,false as archived from current_events
  union all
  select h.event||jsonb_build_object('archived',true),true from toolbox_private.annual_calendar_history h
  where p_source='scoutbook' and h.unit_id=p_unit_id
  and h.starts_at<hi and greatest(h.starts_at,h.ends_at-interval '1 microsecond')>=lo
  and not exists(select 1 from current_events c where c.item->>'event_key'=h.event_key)
  union all
  select h.event||jsonb_build_object('archived',true),true from toolbox_private.annual_google_calendar_history h
  where p_source='google' and h.unit_id=p_unit_id
  and h.starts_at<hi and greatest(h.starts_at,h.ends_at-interval '1 microsecond')>=lo
  and not exists(select 1 from current_events c where c.item->>'event_key'=h.event_key)
 )
 select coalesce(jsonb_agg(item order by (item->>'starts_at')::timestamptz,item->>'event_key'),'[]'::jsonb),count(*) filter(where archived)
 into items,n from combined
 where (item->>'starts_at')::timestamptz<hi
 and greatest((item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz-interval '1 microsecond')>=lo;
 return (s-'events')||jsonb_build_object('events',items,'archive_count',n,'retention_years',retained);
end;$$;

create or replace function public.remove_toolbox_annual_archived_event(p_unit_id uuid,p_expected_actor uuid,p_source text,p_year integer,p_event_key text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s uuid; payload jsonb; item jsonb; removed boolean;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source is null or p_event_key is null then raise exception 'Calendar event unavailable';end if;
 if p_source='scoutbook' and p_event_key ~ '^scoutbook:[a-f0-9]{64}$' then
  payload:=public.get_toolbox_annual_calendar_classified_year(p_unit_id,'scoutbook',p_year);
  if payload is null or (payload->>'can_manage_types')::boolean is distinct from true then raise exception 'Calendar event unavailable';end if;
  select e into item from jsonb_array_elements(payload->'events') e where e->>'event_key'=p_event_key limit 1;
  if item is null or (item->>'archived')::boolean is distinct from true then raise exception 'Calendar event is not archived';end if;
  removed:=public.remove_toolbox_annual_history_event(p_unit_id,p_event_key);
  if removed then
   delete from toolbox_private.annual_calendar_event_types where unit_id=p_unit_id and source='scoutbook' and event_key=p_event_key;
  end if;
  return removed;
 elsif p_source='google' and p_event_key ~ '^google:[a-f0-9]{64}[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 and p_event_key ~ ('^'||p_source||':[a-f0-9]{64}$') then
  s:=split_part(p_source,':',2)::uuid;
  payload:=public.get_toolbox_supplemental_calendar_classified_year(p_unit_id,p_year,false);
  select e into item from jsonb_array_elements(payload) r cross join lateral jsonb_array_elements(r->'events') e
  where r->>'id'=s::text and (r->>'can_manage_types')::boolean is true and e->>'event_key'=p_event_key limit 1;
  if item is null or (item->>'archived')::boolean is distinct from true then raise exception 'Calendar event unavailable';end if;
  -- The current snapshot could contain a rescheduled occurrence outside the selected year.
  if exists(select 1 from toolbox_private.supplemental_calendar_sync st cross join lateral jsonb_array_elements(st.events) e
   where st.source_id=s and e->>'event_key'='google:'||split_part(p_event_key,':',3)) then raise exception 'Correct the event in its source calendar first';end if;
  removed:=public.remove_toolbox_supplemental_history_event(p_unit_id,s,p_event_key);
  if removed then
   delete from toolbox_private.supplemental_calendar_event_types where source_id=s and event_key='google:'||split_part(p_event_key,':',3);
  end if;
  return removed;
 end if;
 raise exception 'Calendar event unavailable';
end;$$;
 then
  payload:=public.get_toolbox_annual_calendar_classified_year(p_unit_id,'google',p_year);
  if payload is null or (payload->>'can_manage_types')::boolean is distinct from true then raise exception 'Calendar event unavailable';end if;
  select e into item from jsonb_array_elements(payload->'events') e where e->>'event_key'=p_event_key limit 1;
  if item is null or (item->>'archived')::boolean is distinct from true then raise exception 'Calendar event is not archived';end if;
  if exists(select 1 from toolbox_private.annual_calendar_snapshots st cross join lateral jsonb_array_elements(st.events) e where st.unit_id=p_unit_id and st.source='google' and e->>'event_key'=p_event_key) then raise exception 'Correct the event in Google Calendar first';end if;
  delete from toolbox_private.annual_google_calendar_history where unit_id=p_unit_id and event_key=p_event_key;
  removed:=found;
  if removed then
   delete from toolbox_private.annual_calendar_event_types where unit_id=p_unit_id and source='google' and event_key=p_event_key;
   insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(p_unit_id,auth.uid(),'annual_calendar.history_removed','annual_calendar',p_unit_id);
  end if;
  return removed;
 elsif p_source ~ '^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 and p_event_key ~ ('^'||p_source||':[a-f0-9]{64}$') then
  s:=split_part(p_source,':',2)::uuid;
  payload:=public.get_toolbox_supplemental_calendar_classified_year(p_unit_id,p_year,false);
  select e into item from jsonb_array_elements(payload) r cross join lateral jsonb_array_elements(r->'events') e
  where r->>'id'=s::text and (r->>'can_manage_types')::boolean is true and e->>'event_key'=p_event_key limit 1;
  if item is null or (item->>'archived')::boolean is distinct from true then raise exception 'Calendar event unavailable';end if;
  -- The current snapshot could contain a rescheduled occurrence outside the selected year.
  if exists(select 1 from toolbox_private.supplemental_calendar_sync st cross join lateral jsonb_array_elements(st.events) e
   where st.source_id=s and e->>'event_key'='google:'||split_part(p_event_key,':',3)) then raise exception 'Correct the event in its source calendar first';end if;
  removed:=public.remove_toolbox_supplemental_history_event(p_unit_id,s,p_event_key);
  if removed then
   delete from toolbox_private.supplemental_calendar_event_types where source_id=s and event_key='google:'||split_part(p_event_key,':',3);
  end if;
  return removed;
 end if;
 raise exception 'Calendar event unavailable';
end;$$;

revoke all on function toolbox_private.capture_annual_google_calendar_history(),toolbox_private.clear_replaced_annual_google_history(),toolbox_private.prune_annual_google_history_on_retention() from public,anon,authenticated,service_role;
commit;
