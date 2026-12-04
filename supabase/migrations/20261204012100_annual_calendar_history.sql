-- 121: Retain lightweight Scoutbook history independently of upcoming events and RSVPs.
begin;
create table toolbox_private.annual_calendar_retention(
 unit_id uuid primary key references public.units(id) on delete restrict,
 completed_years integer not null default 5 check(completed_years between 1 and 5)
);
create table toolbox_private.annual_calendar_history(
 unit_id uuid not null references public.units(id) on delete restrict,
 event_key text not null check(event_key ~ '^scoutbook:[a-f0-9]{64}$'),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>=starts_at),
 event jsonb not null check(jsonb_typeof(event)='object' and octet_length(event::text)<=4096),
 last_seen_at timestamptz not null,
 primary key(unit_id,event_key)
);
create index annual_calendar_history_dates_idx on toolbox_private.annual_calendar_history(unit_id,starts_at,ends_at);
alter table toolbox_private.annual_calendar_retention enable row level security;
alter table toolbox_private.annual_calendar_history enable row level security;
revoke all on toolbox_private.annual_calendar_retention,toolbox_private.annual_calendar_history from public,anon,authenticated,service_role;

create function toolbox_private.annual_retention_years(p_unit_id uuid)
returns integer language sql stable set search_path='' as $$
 select coalesce((select completed_years from toolbox_private.annual_calendar_retention where unit_id=p_unit_id),5);
$$;
create function toolbox_private.annual_scouting_year(p_at timestamptz)
returns integer language sql immutable set search_path='' as $$
 select extract(year from p_at at time zone 'America/New_York')::integer
 - case when extract(month from p_at at time zone 'America/New_York')<8 then 1 else 0 end;
$$;
create function toolbox_private.prune_annual_calendar_history(p_unit_id uuid,p_at timestamptz)
returns void language sql set search_path='' as $$
 delete from toolbox_private.annual_calendar_history h where h.unit_id=p_unit_id
 and greatest(h.starts_at,h.ends_at-interval '1 microsecond') <
 (make_date(toolbox_private.annual_scouting_year(p_at)-toolbox_private.annual_retention_years(p_unit_id),8,1)::timestamp at time zone 'America/New_York');
$$;

-- Only retain completed events actually observed in a successful annual feed.
-- Missing events still within Scoutbook's reported one-year lookback are removed,
-- not silently restored later. Older absences are inferred age-outs, not proof
-- of completion or continued existence in Scoutbook. No rule is assumed for Google.
create function toolbox_private.capture_annual_calendar_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.prune_annual_calendar_history(new.unit_id,new.refreshed_at);
 if new.source<>'scoutbook' then return new;end if;
 delete from toolbox_private.annual_calendar_history h
 where h.unit_id=new.unit_id and (
  (greatest(h.starts_at,h.ends_at-interval '1 microsecond') >= ((new.refreshed_at at time zone 'America/New_York')-interval '1 year') at time zone 'America/New_York'
   and not exists(select 1 from jsonb_array_elements(new.events) e where e->>'event_key'=h.event_key))
  or exists(select 1 from jsonb_array_elements(new.events) e where e->>'event_key'=h.event_key
   and ((e->>'starts_at')::timestamptz>new.refreshed_at or (e->>'ends_at')::timestamptz>new.refreshed_at))
 );
 insert into toolbox_private.annual_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
 select distinct on (e->>'event_key') new.unit_id,e->>'event_key',(e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz,e,new.refreshed_at
 from jsonb_array_elements(new.events) e
 where (e->>'starts_at')::timestamptz<=new.refreshed_at and (e->>'ends_at')::timestamptz<=new.refreshed_at
 order by e->>'event_key'
 on conflict(unit_id,event_key) do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at,event=excluded.event,last_seen_at=excluded.last_seen_at;
 perform toolbox_private.prune_annual_calendar_history(new.unit_id,new.refreshed_at);
 return new;
end;$$;
create trigger annual_calendar_capture_history after insert or update on toolbox_private.annual_calendar_snapshots
 for each row execute function toolbox_private.capture_annual_calendar_history();

-- A replaced subscription is a different authorization/source boundary.
-- Disabling the same subscription hides history but does not destroy it.
create function toolbox_private.clear_replaced_annual_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.feed_url is distinct from new.feed_url then
  delete from toolbox_private.annual_calendar_history where unit_id=new.unit_id;
  delete from toolbox_private.annual_calendar_snapshots where unit_id=new.unit_id and source='scoutbook';
 end if;
 return new;
end;$$;
create trigger scoutbook_calendar_clear_replaced_history after update of feed_url on toolbox_private.scoutbook_calendar_settings
 for each row execute function toolbox_private.clear_replaced_annual_history();

create function public.get_toolbox_annual_calendar_retention(p_unit_id uuid)
returns integer language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 return toolbox_private.annual_retention_years(p_unit_id);
end;$$;
create function public.save_toolbox_annual_calendar_retention(p_unit_id uuid,p_completed_years integer)
returns integer language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_completed_years is null or p_completed_years not between 1 and 5 then raise exception 'Choose one to five completed scouting years';end if;
 insert into toolbox_private.annual_calendar_retention(unit_id,completed_years) values(p_unit_id,p_completed_years)
 on conflict(unit_id) do update set completed_years=excluded.completed_years;
 perform toolbox_private.prune_annual_calendar_history(p_unit_id,clock_timestamp());
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.retention_changed','annual_calendar',p_unit_id);
 return p_completed_years;
end;$$;

-- One year per request, current snapshot wins over archived copies.
-- Existing visibility, enabled state and fresh-feed checks are inherited.
create function public.get_toolbox_annual_calendar_year(p_unit_id uuid,p_source text,p_year integer)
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
 )
 select coalesce(jsonb_agg(item order by (item->>'starts_at')::timestamptz,item->>'event_key'),'[]'::jsonb),count(*) filter(where archived)
 into items,n from combined
 where (item->>'starts_at')::timestamptz<hi
 and greatest((item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz-interval '1 microsecond')>=lo;
 return (s-'events')||jsonb_build_object('events',items,'archive_count',n,'retention_years',retained);
end;$$;

-- Administrators can remove an inferred age-out that was actually deleted.
-- If the event is still supplied by the provider, correct it in Scoutbook first.
create function public.remove_toolbox_annual_history_event(p_unit_id uuid,p_event_key text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if exists(select 1 from toolbox_private.annual_calendar_snapshots s cross join lateral jsonb_array_elements(s.events) e where s.unit_id=p_unit_id and s.source='scoutbook' and e->>'event_key'=p_event_key) then raise exception 'Correct the event in Scoutbook first';end if;
 delete from toolbox_private.annual_calendar_history where unit_id=p_unit_id and event_key=p_event_key;
 if not found then return false;end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.history_removed','annual_calendar',p_unit_id);
 return true;
end;$$;
revoke all on function toolbox_private.annual_retention_years(uuid),toolbox_private.annual_scouting_year(timestamptz),toolbox_private.prune_annual_calendar_history(uuid,timestamptz),toolbox_private.capture_annual_calendar_history(),toolbox_private.clear_replaced_annual_history(),public.get_toolbox_annual_calendar_retention(uuid),public.save_toolbox_annual_calendar_retention(uuid,integer),public.get_toolbox_annual_calendar_year(uuid,text,integer),public.remove_toolbox_annual_history_event(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_calendar_retention(uuid),public.save_toolbox_annual_calendar_retention(uuid,integer),public.get_toolbox_annual_calendar_year(uuid,text,integer),public.remove_toolbox_annual_history_event(uuid,text) to authenticated;
commit;
