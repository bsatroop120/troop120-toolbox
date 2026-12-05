alter table toolbox_private.annual_calendar_filter_preferences
 drop constraint annual_calendar_filter_preferences_check,
 add constraint annual_calendar_filter_preferences_check check(
 (filter_group='source' and (filter_key in ('scoutbook','band','google','us-holidays') or filter_key ~ '^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'))
 or (filter_group='type' and (filter_key in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or filter_key ~ '^custom_[0-9a-f]{32}$')));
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
 or (p_group='source' and (p_key in ('scoutbook','band','google','us-holidays')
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

-- Keep the legacy read response limited to keys older clients understand.
create function public.get_toolbox_annual_filter_preferences_with_holidays(p_unit_id uuid,p_expected_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare settings jsonb;
begin
  settings:=public.get_toolbox_annual_filter_preferences(p_unit_id,p_expected_actor);
  if exists(select 1 from toolbox_private.annual_calendar_filter_preferences f
    where f.unit_id=p_unit_id and f.profile_id=auth.uid()
      and f.filter_group='source' and f.filter_key='us-holidays')
  then
    settings:=jsonb_set(settings,'{hidden_sources}',settings->'hidden_sources'||jsonb_build_array('us-holidays'));
  end if;
  return settings;
end;
$$;
revoke all on function public.get_toolbox_annual_filter_preferences_with_holidays(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_filter_preferences_with_holidays(uuid,uuid) to authenticated;
