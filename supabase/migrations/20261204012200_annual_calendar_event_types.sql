-- 122: Per-event annual classifications, independent of RSVP and source data.
begin;
create table toolbox_private.annual_calendar_event_types(
 unit_id uuid not null references public.units(id) on delete restrict,
 source text not null check(source in ('scoutbook','google')),
 event_key text not null check(event_key ~ ('^'||source||':[a-f0-9]{64}$')),
 event_type text not null check(event_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other')),
 last_event_end timestamptz not null,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,source,event_key)
);
alter table toolbox_private.annual_calendar_event_types enable row level security;
revoke all on toolbox_private.annual_calendar_event_types from public,anon,authenticated,service_role;

create function public.get_toolbox_annual_calendar_classified_year(p_unit_id uuid,p_source text,p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s jsonb; items jsonb;
begin
 s:=public.get_toolbox_annual_calendar_year(p_unit_id,p_source,p_year);
 if s is null then return null;end if;
 select coalesce(jsonb_agg(
  case when o.event_type is null then e.item else e.item||jsonb_build_object('override_type',o.event_type) end
  order by e.ord),'[]'::jsonb) into items
 from jsonb_array_elements(s->'events') with ordinality as e(item,ord)
 left join toolbox_private.annual_calendar_event_types o
 on o.unit_id=p_unit_id and o.source=p_source and o.event_key=e.item->>'event_key';
 return (s-'events')||jsonb_build_object('events',items,'can_manage_types',toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true));
end;$$;

-- Only admins may modify an event in an authorized calendar year.
-- Null resets automatic classification; unknown IDs and type codes are rejected.
create function public.save_toolbox_annual_calendar_event_type(p_unit_id uuid,p_source text,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; item jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source is null or p_source not in ('scoutbook','google') or p_event_key is null
 or p_event_key !~ ('^'||p_source||':[a-f0-9]{64}$')
 or (p_event_type is not null and p_event_type not in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other'))
 then raise exception 'Invalid calendar event classification';end if;
 s:=public.get_toolbox_annual_calendar_year(p_unit_id,p_source,p_year);
 if s is null then raise exception 'Calendar source unavailable';end if;
 select e into item from jsonb_array_elements(s->'events') e where e->>'event_key'=p_event_key limit 1;
 if item is null then raise exception 'Calendar event unavailable';end if;
 if p_event_type is null then
  delete from toolbox_private.annual_calendar_event_types where unit_id=p_unit_id and source=p_source and event_key=p_event_key;
 else
  insert into toolbox_private.annual_calendar_event_types(unit_id,source,event_key,event_type,last_event_end)
  values(p_unit_id,p_source,p_event_key,p_event_type,(item->>'ends_at')::timestamptz)
  on conflict(unit_id,source,event_key) do update set event_type=excluded.event_type,last_event_end=excluded.last_event_end,updated_at=clock_timestamp();
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.event_type_changed','annual_calendar',p_unit_id);
 return jsonb_build_object('event_key',p_event_key,'override_type',p_event_type);
end;$$;

-- Update the end time without changing the override when an event is rescheduled.
-- Retain missing keys within the retention window: a provider can omit events
-- temporarily or a reschedule can move them beyond its export horizon.
create function toolbox_private.refresh_annual_calendar_event_types()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update toolbox_private.annual_calendar_event_types o set last_event_end=(e.item->>'ends_at')::timestamptz
 from jsonb_array_elements(new.events) e(item)
 where o.unit_id=new.unit_id and o.source=new.source and o.event_key=e.item->>'event_key';
 delete from toolbox_private.annual_calendar_event_types o
 where o.unit_id=new.unit_id and o.source=new.source
 and o.last_event_end < (make_date(toolbox_private.annual_scouting_year(new.refreshed_at)-toolbox_private.annual_retention_years(new.unit_id),8,1)::timestamp at time zone 'America/New_York');
 return new;
end;$$;
create trigger annual_calendar_refresh_types after insert or update on toolbox_private.annual_calendar_snapshots
 for each row execute function toolbox_private.refresh_annual_calendar_event_types();

create function toolbox_private.clear_replaced_annual_event_types()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.feed_url is distinct from new.feed_url then
  delete from toolbox_private.annual_calendar_event_types
  where unit_id=new.unit_id and source=tg_argv[0];
 end if;
 return new;
end;$$;
create trigger scoutbook_calendar_clear_replaced_types after update of feed_url on toolbox_private.scoutbook_calendar_settings
 for each row execute function toolbox_private.clear_replaced_annual_event_types('scoutbook');
create trigger google_calendar_clear_replaced_types after update of feed_url on toolbox_private.google_calendar_settings
 for each row execute function toolbox_private.clear_replaced_annual_event_types('google');

create function toolbox_private.prune_annual_types_after_retention_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from toolbox_private.annual_calendar_event_types o where o.unit_id=new.unit_id
 and o.last_event_end < (make_date(toolbox_private.annual_scouting_year(clock_timestamp())-new.completed_years,8,1)::timestamp at time zone 'America/New_York');
 return new;
end;$$;
create trigger annual_calendar_retention_prune_types after insert or update on toolbox_private.annual_calendar_retention
 for each row execute function toolbox_private.prune_annual_types_after_retention_change();

revoke all on function public.get_toolbox_annual_calendar_classified_year(uuid,text,integer),public.save_toolbox_annual_calendar_event_type(uuid,text,integer,text,text),toolbox_private.refresh_annual_calendar_event_types(),toolbox_private.clear_replaced_annual_event_types(),toolbox_private.prune_annual_types_after_retention_change() from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_calendar_classified_year(uuid,text,integer),public.save_toolbox_annual_calendar_event_type(uuid,text,integer,text,text) to authenticated;
commit;
