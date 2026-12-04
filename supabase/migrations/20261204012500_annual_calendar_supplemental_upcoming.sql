-- 125: Bounded, account-authorized supplemental upcoming event summaries.
-- Read-only overlays; never insert supplemental events into RSVP or legacy caches.
begin;
create function public.get_toolbox_supplemental_calendar_upcoming(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; t timestamptz:=now(); horizon timestamptz:=now()+interval '548 days';
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 with authorized as materialized (
  select s.id,s.name,s.visibility,s.default_type,st.events,st.refreshed_at,st.last_status
  from toolbox_private.supplemental_calendar_sources s
  left join toolbox_private.supplemental_calendar_sync st on st.source_id=s.id
  where s.unit_id=p_unit_id and s.enabled
  and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility)
 ), upcoming as (
  select a.id, a.name, a.visibility, a.default_type, e.item
  from authorized a cross join lateral jsonb_array_elements(a.events) e(item)
  where (e.item->>'starts_at')::timestamptz<=horizon
  and case when (e.item->>'ends_at')::timestamptz>(e.item->>'starts_at')::timestamptz
   then (e.item->>'ends_at')::timestamptz>t else (e.item->>'starts_at')::timestamptz>=t end
  order by (e.item->>'starts_at')::timestamptz,a.id,e.item->>'event_key'
  limit 501
 ), limited as (
  select * from upcoming order by (item->>'starts_at')::timestamptz,id,item->>'event_key' limit 500
 )
 select jsonb_build_object(
  'events',coalesce((select jsonb_agg(jsonb_build_object(
    'source','supplemental:'||id::text,'event_key','supplemental:'||id::text||':'||split_part(item->>'event_key',':',2),
    'source_name',name,'visibility',visibility,'default_type',default_type,
    'title',item->'title','starts_at',item->'starts_at','ends_at',item->'ends_at','all_day',item->'all_day',
    'categories',coalesce(item->'categories','[]'::jsonb))
    order by (item->>'starts_at')::timestamptz,id,item->>'event_key') from limited),'[]'::jsonb),
  'truncated',(select count(*)>500 from upcoming),
  'source_count',(select count(*) from authorized),
  'needs_sync',exists(select 1 from authorized where refreshed_at is null or last_status='failed'),
  'refreshed_at',(select max(refreshed_at) from authorized)
 ) into result;
 return result;
end;$$;
revoke all on function public.get_toolbox_supplemental_calendar_upcoming(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_supplemental_calendar_upcoming(uuid) to authenticated;
commit;
