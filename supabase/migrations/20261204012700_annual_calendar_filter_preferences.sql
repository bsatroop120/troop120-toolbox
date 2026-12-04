-- 127: Account-specific hidden annual calendar filters. Never grants access.
begin;
create table toolbox_private.annual_calendar_filter_preferences(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 filter_group text not null check(filter_group in ('source','type')),
 filter_key text not null,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id,filter_group,filter_key),
 check((filter_group='source' and (filter_key in ('scoutbook','band','google') or filter_key ~ '^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'))
 or (filter_group='type' and filter_key in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other')))
);
alter table toolbox_private.annual_calendar_filter_preferences enable row level security;
revoke all on toolbox_private.annual_calendar_filter_preferences from public,anon,authenticated,service_role;

-- Explicit actor binding protects a queued browser request across account changes.
create function public.get_toolbox_annual_filter_preferences(p_unit_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 select jsonb_build_object(
 'hidden_sources',coalesce(jsonb_agg(f.filter_key order by f.filter_key) filter(where f.filter_group='source'),'[]'::jsonb),
 'hidden_types',coalesce(jsonb_agg(f.filter_key order by f.filter_key) filter(where f.filter_group='type'),'[]'::jsonb))
 into r from toolbox_private.annual_calendar_filter_preferences f
 where f.unit_id=p_unit_id and f.profile_id=auth.uid()
 and (f.filter_group='type' or f.filter_key in ('scoutbook','band','google')
 or exists(select 1 from toolbox_private.supplemental_calendar_sources s where s.unit_id=p_unit_id and s.enabled
 and 'supplemental:'||s.id::text=f.filter_key and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility)));
 return r;
end;$$;

-- One-key writes avoid overwriting unrelated choices made on another device.
-- A visible choice deletes its hidden row; reset affects this account only.
create function public.save_toolbox_annual_filter_preference(p_unit_id uuid,p_expected_actor uuid,p_group text,p_key text,p_visible boolean)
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
 (p_group='type' and p_key in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other'))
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

-- Deleted subscriptions cannot leave orphaned filter identifiers.
create function toolbox_private.delete_supplemental_filter_preferences()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from toolbox_private.annual_calendar_filter_preferences
 where unit_id=old.unit_id and filter_group='source' and filter_key='supplemental:'||old.id::text;
 return old;
end;$$;
create trigger supplemental_calendar_delete_filters after delete on toolbox_private.supplemental_calendar_sources
 for each row execute function toolbox_private.delete_supplemental_filter_preferences();

revoke all on function public.get_toolbox_annual_filter_preferences(uuid,uuid),public.save_toolbox_annual_filter_preference(uuid,uuid,text,text,boolean),toolbox_private.delete_supplemental_filter_preferences() from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_filter_preferences(uuid,uuid),public.save_toolbox_annual_filter_preference(uuid,uuid,text,text,boolean) to authenticated;
commit;
