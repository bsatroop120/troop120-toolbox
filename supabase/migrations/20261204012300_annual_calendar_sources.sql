-- 123: Private registry for additional calendar subscriptions.
-- Existing calendar integrations and RSVP access are deliberately unchanged.
begin;
create table toolbox_private.supplemental_calendar_sources(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 owner_profile_id uuid not null references public.profiles(id) on delete cascade,
 name text not null check(length(name) between 1 and 80 and name=btrim(name) and name !~ '[[:cntrl:]]'),
 feed_url text not null check(length(feed_url)<=1500 and feed_url ~ '^https://calendar[.]google[.]com/calendar/ical/[A-Za-z0-9_@.+%~-]+/(public|private-[A-Za-z0-9_-]{16,128})/basic[.]ics$'),
 visibility text not null default 'only_me' check(visibility in ('everyone','adult_leaders','only_me')),
 default_type text not null default 'other' check(default_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other')),
 enabled boolean not null default false,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp()
);
create index supplemental_calendar_sources_unit_idx on toolbox_private.supplemental_calendar_sources(unit_id,owner_profile_id);
alter table toolbox_private.supplemental_calendar_sources enable row level security;
revoke all on toolbox_private.supplemental_calendar_sources from public,anon,authenticated,service_role;

-- Authorization uses the authenticated account, not a client-selected role.
-- Only Me is not visible to another administrator. Owners must still be active
-- members. Adult leaders means adult admin/leader roles, never parent-only.
create function toolbox_private.supplemental_calendar_visible(p_unit_id uuid,p_owner uuid,p_visibility text)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false)
 and (p_visibility='everyone' or (p_visibility='adult_leaders' and toolbox_private.has_staff_access(p_unit_id,false))
 or (p_visibility='only_me' and p_owner=auth.uid()));
$$;
create function toolbox_private.supplemental_calendar_metadata(p_source toolbox_private.supplemental_calendar_sources)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',p_source.id,'name',p_source.name,'visibility',p_source.visibility,
 'default_type',p_source.default_type,'enabled',p_source.enabled,'can_manage',p_source.owner_profile_id=auth.uid()
 and toolbox_private.band_actor_allowed(p_source.unit_id,auth.uid(),true));
$$;

-- Management metadata omits all feed addresses and hides other owners' private
-- records, even from troop admins. Only the owner can change sharing or URL.
create function public.list_toolbox_calendar_sources_admin(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(toolbox_private.supplemental_calendar_metadata(s) order by lower(s.name),s.id)
 from toolbox_private.supplemental_calendar_sources s where s.unit_id=p_unit_id
 and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility)),'[]'::jsonb);
end;$$;
-- Member discovery is separate from administration. Disabled sources are hidden.
-- This endpoint returns metadata only; no feed content is fetched or published.
create function public.list_toolbox_calendar_sources(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 return coalesce((select jsonb_agg(toolbox_private.supplemental_calendar_metadata(s) order by lower(s.name),s.id)
 from toolbox_private.supplemental_calendar_sources s where s.unit_id=p_unit_id and s.enabled
 and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility)),'[]'::jsonb);
end;$$;
create function public.save_toolbox_calendar_source(p_unit_id uuid,p_id uuid,p_name text,p_feed_url text,p_visibility text,p_default_type text,p_enabled boolean)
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
 or p_default_type is null or p_default_type not in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other')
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
create function public.remove_toolbox_calendar_source(p_unit_id uuid,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 delete from toolbox_private.supplemental_calendar_sources where unit_id=p_unit_id and id=p_id and owner_profile_id=auth.uid();
 if not found then return false;end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'calendar.source_removed','calendar_source',p_id);
 return true;
end;$$;
revoke all on function toolbox_private.supplemental_calendar_visible(uuid,uuid,text),toolbox_private.supplemental_calendar_metadata(toolbox_private.supplemental_calendar_sources),public.list_toolbox_calendar_sources_admin(uuid),public.list_toolbox_calendar_sources(uuid),public.save_toolbox_calendar_source(uuid,uuid,text,text,text,text,boolean),public.remove_toolbox_calendar_source(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_calendar_sources_admin(uuid),public.list_toolbox_calendar_sources(uuid),public.save_toolbox_calendar_source(uuid,uuid,text,text,text,text,boolean),public.remove_toolbox_calendar_source(uuid,uuid) to authenticated;
commit;
