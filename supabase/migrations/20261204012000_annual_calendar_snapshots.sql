-- 120: Separate annual summaries from the existing upcoming calendar and RSVP data.
begin;
create table toolbox_private.annual_calendar_snapshots(
 unit_id uuid not null references public.units(id) on delete restrict,
 source text not null check(source in ('scoutbook','google')),
 window_start date not null,
 window_end date not null,
 events jsonb not null check(jsonb_typeof(events)='array' and jsonb_array_length(events)<=1000 and octet_length(events::text)<=1000000),
 refreshed_at timestamptz not null,
 primary key(unit_id,source),
 check(extract(month from window_start)=8 and extract(day from window_start)=1 and window_end=(window_start+interval '3 years')::date)
);
alter table toolbox_private.annual_calendar_snapshots enable row level security;
revoke all on toolbox_private.annual_calendar_snapshots from public,anon,authenticated,service_role;

create function public.finish_toolbox_annual_calendar_refresh(p_unit_id uuid,p_source text,p_actor_id uuid,p_lease_id uuid,p_force boolean,p_events jsonb,p_annual jsonb)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare saved timestamptz; lo date; hi date; items jsonb; ev jsonb; c jsonb;
begin
 if p_source is null or p_source not in ('scoutbook','google') then raise exception 'Invalid annual source';end if;
 if p_annual is not null then
  if p_events is null or jsonb_typeof(p_annual) is distinct from 'object' or (p_annual-array['window_start','window_end','events'])<>'{}'::jsonb then raise exception 'Invalid annual snapshot';end if;
  lo:=(p_annual->>'window_start')::date;hi:=(p_annual->>'window_end')::date;items:=p_annual->'events';
  if lo is null or hi is null or extract(month from lo)<>8 or extract(day from lo)<>1 or hi<>(lo+interval '3 years')::date
    or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>1000 or octet_length(items::text)>1000000 then raise exception 'Invalid annual window';end if;
  for ev in select value from jsonb_array_elements(items) loop
   if jsonb_typeof(ev) is distinct from 'object' or (ev-array['title','starts_at','ends_at','all_day','source','event_key','categories'])<>'{}'::jsonb
    or not(ev ?& array['title','starts_at','ends_at','all_day','source','event_key'])
    or ev->>'source' is distinct from p_source or coalesce(ev->>'event_key','') !~ ('^'||p_source||':[a-f0-9]{64}$')
    or jsonb_typeof(ev->'title') is distinct from 'string' or length(ev->>'title') not between 1 and 240
    or jsonb_typeof(ev->'all_day') is distinct from 'boolean' or jsonb_typeof(ev->'starts_at') is distinct from 'string' or jsonb_typeof(ev->'ends_at') is distinct from 'string'
    or (ev->>'ends_at')::timestamptz < (ev->>'starts_at')::timestamptz
    or (ev->>'starts_at')::timestamptz >= (hi::timestamp at time zone 'America/New_York')
    or (ev->>'ends_at')::timestamptz < (lo::timestamp at time zone 'America/New_York')
   then raise exception 'Invalid annual event';end if;
   if ev?'categories' then
    if jsonb_typeof(ev->'categories') is distinct from 'array' or jsonb_array_length(ev->'categories')>4 then raise exception 'Invalid annual categories';end if;
    for c in select value from jsonb_array_elements(ev->'categories') loop
     if jsonb_typeof(c) is distinct from 'string' or length(c#>>'{}') not between 1 and 60 then raise exception 'Invalid annual category';end if;
    end loop;
   end if;
  end loop;
 end if;
 -- Existing finish functions enforce the service lease, membership, enabled source,
 -- and update the original upcoming snapshot. Both writes share a transaction.
 if p_source='scoutbook' then
  saved:=public.finish_toolbox_scoutbook_calendar_refresh(p_unit_id,p_actor_id,p_lease_id,p_force,p_events);
 else
  saved:=public.finish_toolbox_google_calendar_refresh(p_unit_id,p_actor_id,p_lease_id,p_force,p_events);
 end if;
 if saved is not null and p_annual is not null then
  insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
  values(p_unit_id,p_source,lo,hi,items,saved)
  on conflict(unit_id,source) do update set window_start=excluded.window_start,window_end=excluded.window_end,events=excluded.events,refreshed_at=excluded.refreshed_at;
 end if;
 return saved;
end;$$;
create function public.get_toolbox_annual_calendar_snapshot(p_unit_id uuid,p_source text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare current_refresh timestamptz; result jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if p_source is null or p_source not in ('scoutbook','google') then raise exception 'Invalid annual source';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,p_source) then return null;end if;
 if p_source='scoutbook' then
  select refreshed_at into current_refresh from public.toolbox_scoutbook_calendar_events where unit_id=p_unit_id and enabled;
 else
  select refreshed_at into current_refresh from public.toolbox_google_calendar_events where unit_id=p_unit_id and enabled;
 end if;
 if current_refresh is null then return null;end if;
 -- A feed change clears the existing refresh timestamp. Requiring exact equality
 -- also prevents serving a superseded annual snapshot after any newer sync.
 select jsonb_build_object('window_start',window_start,'window_end',window_end,'events',events,'refreshed_at',refreshed_at)
 into result from toolbox_private.annual_calendar_snapshots
 where unit_id=p_unit_id and source=p_source and refreshed_at=current_refresh;
 return result;
end;$$;
revoke all on function public.finish_toolbox_annual_calendar_refresh(uuid,text,uuid,uuid,boolean,jsonb,jsonb),public.get_toolbox_annual_calendar_snapshot(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.finish_toolbox_annual_calendar_refresh(uuid,text,uuid,uuid,boolean,jsonb,jsonb) to service_role;
grant execute on function public.get_toolbox_annual_calendar_snapshot(uuid,text) to authenticated;
commit;
