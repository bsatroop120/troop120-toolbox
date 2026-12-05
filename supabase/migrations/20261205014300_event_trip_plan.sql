-- Use the same calendar and Trip Planner access checks as their normal routes.
create function public.get_toolbox_event_trip_plan(p_unit_id uuid,p_event_key text,p_include_plan boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  event_keys text[];
  legacy_band_refs text[];
  trip_id uuid;
begin
  if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
    or not coalesce(toolbox_private.trip_access(p_unit_id),false)
    or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false)
  then return null; end if;

  select array(select k from unnest(g.keys) k
    where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(k,':',1)))
  into event_keys from toolbox_private.rsvp_groups(p_unit_id) g where g.event_key=p_event_key;
  if event_keys is null then return null; end if;

  if toolbox_private.rsvp_setup_visible(p_unit_id,'band') then
    select array_agg(left((e->>'starts_at')||'|'||(e->>'title'),500)) into legacy_band_refs
    from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e
    where b.unit_id=p_unit_id and
      ('band:'||coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title')))=any(event_keys);
  end if;

  select p.id into trip_id
  from toolbox_private.trip_plans p where p.unit_id=p_unit_id
    and (p.general->>'band_event'=any(event_keys) or p.general->>'band_event'=any(legacy_band_refs))
  order by p.updated_at desc,p.id limit 1;
  if trip_id is null then return null; end if;
  if p_include_plan is true then return public.get_toolbox_trip_plan(p_unit_id,trip_id); end if;
  return jsonb_build_object('linked',true);
end;
$$;
revoke all on function public.get_toolbox_event_trip_plan(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_trip_plan(uuid,text,boolean) to authenticated;
