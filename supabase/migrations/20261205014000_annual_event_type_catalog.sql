-- 140: Administrator-managed annual calendar type definitions, without deleting events.
-- Stable keys survive renames; removed types render as Uncategorized.
begin;
create table toolbox_private.annual_event_type_catalog(
 unit_id uuid primary key references public.units(id) on delete restrict,
 entries jsonb not null check(jsonb_typeof(entries)='array'),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.annual_event_type_catalog enable row level security;
revoke all on toolbox_private.annual_event_type_catalog from public,anon,authenticated,service_role;
create function toolbox_private.annual_catalog_for_unit(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('version',version,'types',entries)
  from toolbox_private.annual_event_type_catalog where unit_id=p_unit_id),
  jsonb_build_object('version',0,'types','[{"key":"meeting","label":"Troop Meeting","color":"#92cddc","filter":false},{"key":"noMeeting","label":"No Meeting","color":"#f6b9b6","filter":false},{"key":"holiday","label":"Holiday","color":"#fabf8f","filter":true},{"key":"school","label":"School Event","color":"#fabf8f","filter":true},{"key":"leadership","label":"PLC / Committee","color":"#d99594","filter":true},{"key":"council","label":"Council Event","color":"#b2a1c7","filter":true},{"key":"district","label":"District Event","color":"#b2a1c7","filter":true},{"key":"outing","label":"Outing / Camping","color":"#c2d69b","filter":false},{"key":"fundraising","label":"Fundraising","color":"#f5e6ad","filter":false},{"key":"other","label":"Uncategorized","color":"#e3e7eb","filter":true}]'::jsonb));
$$;
create function toolbox_private.annual_catalog_has_type(p_unit_id uuid,p_type text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(toolbox_private.annual_catalog_for_unit(p_unit_id)->'types') e
 where e->>'key'=p_type);
$$;
create function public.get_toolbox_annual_event_type_catalog(p_unit_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 return toolbox_private.annual_catalog_for_unit(p_unit_id);
end;$$;
create function public.save_toolbox_annual_event_type_catalog(p_unit_id uuid,p_expected_actor uuid,p_expected_version integer,p_types jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e jsonb; k text; l text; c text; current_version integer;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid() or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 current_version:=(toolbox_private.annual_catalog_for_unit(p_unit_id)->>'version')::integer;
 if p_expected_version is distinct from current_version then raise exception 'Event types changed; reload before saving';end if;
 if jsonb_typeof(p_types) is distinct from 'array' then raise exception 'Invalid event types';end if;
 if jsonb_array_length(p_types) not between 3 and 30 then raise exception 'Use between 3 and 30 event types';end if;
 for e in select value from jsonb_array_elements(p_types) loop
  if jsonb_typeof(e) is distinct from 'object' then raise exception 'Invalid event type';end if;
  if (select count(*) from jsonb_object_keys(e))<>4 or jsonb_typeof(e->'key') is distinct from 'string'
   or jsonb_typeof(e->'label') is distinct from 'string' or jsonb_typeof(e->'color') is distinct from 'string'
   or jsonb_typeof(e->'filter') is distinct from 'boolean' then raise exception 'Invalid event type';end if;
  k:=e->>'key';l:=e->>'label';c:=e->>'color';
  if not (k in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or k ~ '^custom_[0-9a-f]{32}$') or length(l) not between 1 and 60 or l<>btrim(l) or l ~ '[[:cntrl:]]'
   or c !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid event type';end if;
 end loop;
 if (select count(distinct value->>'key') from jsonb_array_elements(p_types))<>jsonb_array_length(p_types)
 or (select count(distinct lower(value->>'label')) from jsonb_array_elements(p_types))<>jsonb_array_length(p_types)
 then raise exception 'Event types must have unique names and keys';end if;
 if not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='meeting')
 or not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='noMeeting')
 or not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='other')
 then raise exception 'Meeting, cancellation and Uncategorized types are required';end if;
 insert into toolbox_private.annual_event_type_catalog(unit_id,entries,version)
 values(p_unit_id,p_types,1) on conflict(unit_id) do update set entries=excluded.entries,
 version=annual_event_type_catalog.version+1,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.type_catalog_saved','annual_calendar',p_unit_id);
 return toolbox_private.annual_catalog_for_unit(p_unit_id);
end;$$;
revoke all on function toolbox_private.annual_catalog_for_unit(uuid),toolbox_private.annual_catalog_has_type(uuid,text),
 public.get_toolbox_annual_event_type_catalog(uuid,uuid),public.save_toolbox_annual_event_type_catalog(uuid,uuid,integer,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_event_type_catalog(uuid,uuid),
 public.save_toolbox_annual_event_type_catalog(uuid,uuid,integer,jsonb) to authenticated;
-- Existing columns retain stable IDs; RPCs validate membership in the active
-- unit catalog, and old assignments remain readable after a type is removed.
alter table toolbox_private.annual_calendar_event_types
 drop constraint annual_calendar_event_types_event_type_check,
 add constraint annual_calendar_event_types_event_type_check check((event_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or event_type ~ '^custom_[0-9a-f]{32}$'));
alter table toolbox_private.supplemental_calendar_event_types
 drop constraint supplemental_calendar_event_types_event_type_check,
 add constraint supplemental_calendar_event_types_event_type_check check((event_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or event_type ~ '^custom_[0-9a-f]{32}$'));
alter table toolbox_private.supplemental_calendar_sources
 drop constraint supplemental_calendar_sources_default_type_check,
 add constraint supplemental_calendar_sources_default_type_check check((default_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or default_type ~ '^custom_[0-9a-f]{32}$'));
alter table toolbox_private.annual_calendar_filter_preferences
 drop constraint annual_calendar_filter_preferences_check,
 add constraint annual_calendar_filter_preferences_check check(
 (filter_group='source' and (filter_key in ('scoutbook','band','google') or filter_key ~ '^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'))
 or (filter_group='type' and (filter_key in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or filter_key ~ '^custom_[0-9a-f]{32}$')));
create or replace function public.save_toolbox_annual_calendar_event_type(p_unit_id uuid,p_source text,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; item jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source is null or p_source not in ('scoutbook','google') or p_event_key is null
 or p_event_key !~ ('^'||p_source||':[a-f0-9]{64}$')
 or (p_event_type is not null and not toolbox_private.annual_catalog_has_type(p_unit_id,p_event_type))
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
create or replace function public.save_toolbox_supplemental_calendar_event_type(p_unit_id uuid,p_expected_actor uuid,p_source_id uuid,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb; item jsonb; k text;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid() or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source_id is null or p_event_key is null or p_event_key !~ ('^supplemental:'||p_source_id::text||':[a-f0-9]{64}$')
 or (p_event_type is not null and not toolbox_private.annual_catalog_has_type(p_unit_id,p_event_type))
 then raise exception 'Invalid event classification';end if;
 if not exists(select 1 from toolbox_private.supplemental_calendar_sources s
  where s.unit_id=p_unit_id and s.id=p_source_id and s.owner_profile_id=auth.uid() and s.enabled
  and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility))
 then raise exception 'Calendar event unavailable';end if;
 rows:=public.get_toolbox_supplemental_calendar_retained_year(p_unit_id,p_year,false);
 select e into item from jsonb_array_elements(rows) r cross join lateral jsonb_array_elements(r->'events') e
 where r->>'id'=p_source_id::text and e->>'event_key'=p_event_key limit 1;
 if item is null then raise exception 'Calendar event unavailable';end if;
 k:='google:'||split_part(p_event_key,':',3);
 if p_event_type is null then
  delete from toolbox_private.supplemental_calendar_event_types where source_id=p_source_id and event_key=k;
 else
  insert into toolbox_private.supplemental_calendar_event_types(source_id,event_key,event_type,last_starts_at,last_ends_at)
  values(p_source_id,k,p_event_type,(item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz)
  on conflict(source_id,event_key) do update set event_type=excluded.event_type,last_starts_at=excluded.last_starts_at,
   last_ends_at=excluded.last_ends_at,updated_at=clock_timestamp();
 end if;
 -- Private calendar edits are intentionally not written to shared activity logs.
 return jsonb_build_object('event_key',p_event_key,'override_type',p_event_type);
end;$$;
create or replace function public.save_toolbox_annual_filter_preference(p_unit_id uuid,p_expected_actor uuid,p_group text,p_key text,p_visible boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if p_group='reset' and p_key is null and p_visible is null then
  delete from toolbox_private.annual_calendar_filter_preferences where unit_id=p_unit_id and profile_id=auth.uid();
  return true;
 end if;
 if p_visible is null or p_key is null or p_group is null or not (
 (p_group='type' and toolbox_private.annual_catalog_has_type(p_unit_id,p_key))
 or (p_group='source' and (p_key in ('scoutbook','band','google')
 or exists(select 1 from toolbox_private.supplemental_calendar_sources s where s.unit_id=p_unit_id and s.enabled
 and 'supplemental:'||s.id::text=p_key and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility))))) then raise exception 'Invalid or unavailable calendar filter';end if;
 if p_visible then
  delete from toolbox_private.annual_calendar_filter_preferences where unit_id=p_unit_id and profile_id=auth.uid() and filter_group=p_group and filter_key=p_key;
 else
  insert into toolbox_private.annual_calendar_filter_preferences(unit_id,profile_id,filter_group,filter_key)
  values(p_unit_id,auth.uid(),p_group,p_key) on conflict(unit_id,profile_id,filter_group,filter_key) do nothing;
 end if;
 return true;
end;$$;
create or replace function public.save_toolbox_calendar_source(p_unit_id uuid,p_id uuid,p_name text,p_feed_url text,p_visibility text,p_default_type text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.supplemental_calendar_sources%rowtype; v_url text; v_name text;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_id is not null then
  select * into s from toolbox_private.supplemental_calendar_sources where id=p_id and unit_id=p_unit_id and owner_profile_id=auth.uid();
  if not found then raise exception 'Calendar source unavailable';end if;
 elsif (select count(*) from toolbox_private.supplemental_calendar_sources where unit_id=p_unit_id and owner_profile_id=auth.uid())>=12 then
  raise exception 'Maximum of twelve additional calendar sources per administrator';
 end if;
 v_name:=btrim(p_name);v_url:=coalesce(nullif(btrim(p_feed_url),''),s.feed_url);
 if v_name is null or length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]'
 or v_url is null or length(v_url)>1500 or v_url !~ '^https://calendar[.]google[.]com/calendar/ical/[A-Za-z0-9_@.+%~-]+/(public|private-[A-Za-z0-9_-]{16,128})/basic[.]ics$'
 or p_visibility is null or p_visibility not in ('everyone','adult_leaders','only_me')
 or p_default_type is null or not toolbox_private.annual_catalog_has_type(p_unit_id,p_default_type)
 or p_enabled is null then raise exception 'Invalid calendar source settings';end if;
 -- Never allow arbitrary URLs, URL credentials, queries, fragments, ports or
 -- non-Google hosts. The future fetch service must independently validate URLs.
 -- Do not use the private address or token as a display name.
 if v_name like '%https://%' or v_name like '%webcal://%' or v_name ~ 'private-[A-Za-z0-9_-]{16,128}' then raise exception 'Use a calendar name, not its subscription address';end if;
 if p_id is null then
  insert into toolbox_private.supplemental_calendar_sources(unit_id,owner_profile_id,name,feed_url,visibility,default_type,enabled)
  values(p_unit_id,auth.uid(),v_name,v_url,p_visibility,p_default_type,p_enabled) returning * into s;
 else
  update toolbox_private.supplemental_calendar_sources set name=v_name,feed_url=v_url,visibility=p_visibility,default_type=p_default_type,enabled=p_enabled,updated_at=clock_timestamp()
  where id=p_id and unit_id=p_unit_id and owner_profile_id=auth.uid() returning * into s;
 end if;
 -- Log no private names, URLs, or ownership/visibility details.
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'calendar.source_saved','calendar_source',s.id);
 return toolbox_private.supplemental_calendar_metadata(s);
end;$$;
commit;
