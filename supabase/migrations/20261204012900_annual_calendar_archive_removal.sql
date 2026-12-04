-- 129: Actor-bound removal of authorized, archive-only annual events.
begin;
create function public.remove_toolbox_annual_archived_event(p_unit_id uuid,p_expected_actor uuid,p_source text,p_year integer,p_event_key text)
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
revoke all on function public.remove_toolbox_annual_archived_event(uuid,uuid,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.remove_toolbox_annual_archived_event(uuid,uuid,text,integer,text) to authenticated;
commit;
