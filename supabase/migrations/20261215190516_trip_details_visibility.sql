-- Preserve existing trip visibility and version-guard all publication changes.
-- Existing documents remain visible; new documents start hidden until published.
-- Retain existing RLS, revocations, grants, and versioned write authority.
alter table toolbox_private.trip_details add column show_trip_details boolean not null default true;
alter table toolbox_private.trip_details alter column show_trip_details set default false;

create or replace function toolbox_private.resolve_trip_details(p_unit_id uuid,p_event_key text,p_background boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 event_row record;
 ids uuid[];
 trip toolbox_private.trip_details%rowtype;
 automatic jsonb;
 attendance jsonb;
 destination text;
 can_edit boolean;
 shared_overrides jsonb;
 selection text;
 selected jsonb;
 directory jsonb;
 through_date date;
 settings jsonb;
begin
 if not p_background and not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 if not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false) then return null; end if;
 select * into event_row from toolbox_private.trip_details_groups(p_unit_id) where event_key=p_event_key;
 if not found then return null; end if;
 select array_agg(distinct trip_id) into ids from toolbox_private.trip_details_aliases
 where unit_id=p_unit_id and event_key=any(event_row.keys);
 if cardinality(ids)>1 then raise exception 'Conflicting Trip Details records'; end if;
 select * into trip from toolbox_private.trip_details where unit_id=p_unit_id and id=ids[1];
 can_edit:=not p_background and coalesce(toolbox_private.event_position_staff(p_unit_id,2),false);
 if trip.id is null then return jsonb_build_object('can_create',can_edit and event_row.ends_at>now()); end if;
 if not trip.show_trip_details and not (p_background or can_edit) then return null; end if;

 with source_events as (
  select e, 'band:'||coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title')) as key
  from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id
  union all
  select e,e->>'event_key' from public.toolbox_google_calendar_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id and b.enabled
  union all
  select e,e->>'event_key' from public.toolbox_scoutbook_calendar_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id and b.enabled
 )
 select nullif(btrim(e->>'location'),'') into destination from source_events
 where key=any(event_row.keys) and nullif(btrim(e->>'location'),'') is not null
 and toolbox_private.rsvp_setup_visible(p_unit_id,split_part(key,':',1))
 order by key limit 1;

 select array_agg(distinct event_id) into ids from toolbox_private.rsvp_aliases
 where unit_id=p_unit_id and event_key=any(event_row.keys);
 if cardinality(ids)>1 then raise exception 'Conflicting RSVP histories'; end if;
 select jsonb_build_object(
  'scouts',coalesce(jsonb_agg(jsonb_build_object('name',m.display_name) order by lower(m.display_name),m.id) filter(where m.member_type='youth'),'[]'::jsonb),
  'adults',coalesce(jsonb_agg(jsonb_build_object('name',m.display_name) order by lower(m.display_name),m.id) filter(where m.member_type='adult'),'[]'::jsonb),
  'scout_count',count(*) filter(where m.member_type='youth'),
  'adult_count',count(*) filter(where m.member_type='adult'),
  'attendee_count',count(*)
 ) into attendance
 from toolbox_private.rsvp_responses r
 join public.members m on m.unit_id=r.unit_id and m.id=r.member_id
 where r.unit_id=p_unit_id and r.event_id=ids[1] and r.status='going' and m.active
 and m.member_type in ('adult','youth') and not toolbox_private.is_system_member(m.unit_id,m.id);
 through_date:=coalesce(event_row.ends_at,event_row.starts_at)::date;
 select coalesce(jsonb_agg(toolbox_private.trip_adult_projection(p_unit_id,m.id,through_date) order by lower(m.display_name),m.id),'[]')
 into selected from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id
 where r.unit_id=p_unit_id and r.event_id=ids[1] and r.status='going' and m.active
 and m.member_type='adult' and not toolbox_private.is_system_member(m.unit_id,m.id);
 attendance:=jsonb_set(attendance,'{adults}',selected);
 shared_overrides:=trip.overrides-'coordinator'-'emergency_contact'-'drivers';
 foreach selection in array array['coordinator','emergency_contact'] loop
  if trip.overrides ? selection then
   selected:=trip.overrides->selection;
   if selected ? 'id' then
    selected:=toolbox_private.trip_adult_projection(p_unit_id,(selected->>'id')::uuid,through_date);
   end if;
   shared_overrides:=jsonb_set(shared_overrides,array[selection],coalesce(selected,'null'));
  end if;
 end loop;
 if trip.overrides ? 'drivers' then
  select coalesce(jsonb_agg(projected.person order by chosen.position),'[]') into selected
  from jsonb_array_elements_text(trip.overrides->'drivers') with ordinality chosen(member_id,position)
  cross join lateral (select toolbox_private.trip_adult_projection(p_unit_id,chosen.member_id::uuid,through_date) as person) projected
  where projected.person ? 'passenger_capacity';
  shared_overrides:=jsonb_set(shared_overrides,'{drivers}',selected);
 end if;
 if can_edit then
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.display_name,
   'passenger_capacity',case when d.driver_eligible then d.passenger_capacity end)) order by lower(m.display_name),m.id),'[]')
  into directory from public.members m left join toolbox_private.adult_trip_details d on d.unit_id=m.unit_id and d.member_id=m.id
  where m.unit_id=p_unit_id and m.active and m.member_type='adult' and not toolbox_private.is_system_member(m.unit_id,m.id);
 end if;
 if p_background then
  select jsonb_build_object('layout',coalesce(t.layout,toolbox_private.default_trip_details_layout()),
   'travel_defaults',coalesce(t.travel_defaults,'{}')) into settings
  from public.units u left join toolbox_private.trip_details_settings t on t.unit_id=u.id where u.id=p_unit_id;
 else
  settings:=public.get_toolbox_trip_details_settings(p_unit_id);
 end if;
 automatic:=(settings->'travel_defaults')||attendance||jsonb_build_object(
  'title',event_row.title,'starts_at',event_row.starts_at,'ends_at',event_row.ends_at,'location',destination);
 can_edit:=can_edit and event_row.ends_at>now();
 return jsonb_build_object('id',trip.id,'version',trip.version,'show_trip_details',trip.show_trip_details,'overrides',shared_overrides,'automatic',automatic,'settings',settings,
  'directory',directory,'selections',case when can_edit then trip.overrides-coalesce((select array_agg(k) from jsonb_object_keys(trip.overrides) k where k not in ('coordinator','emergency_contact','drivers')),array[]::text[]) end,
  'archive_pending',event_row.ends_at<=now(),'can_edit',can_edit,'can_delete',can_edit and coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'events'),false));
end;
$$;

create or replace function public.get_toolbox_trip_details(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare history toolbox_private.trip_details_archive%rowtype;
 visible boolean;
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 if not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false) then return null; end if;
 select h.* into history from toolbox_private.trip_details_archive h
 join toolbox_private.trip_details_aliases a on a.unit_id=h.unit_id and a.trip_id=h.trip_id
 where a.unit_id=p_unit_id and a.event_key=p_event_key;
 if found then
  select t.show_trip_details into visible from toolbox_private.trip_details t where t.unit_id=p_unit_id and t.id=history.trip_id;
  if not coalesce(visible,false) and not coalesce(toolbox_private.event_position_staff(p_unit_id,2),false) then return null; end if;
  return jsonb_build_object('id',history.trip_id,'show_trip_details',visible,'archived',true,'can_edit',false,'can_delete',false,
   'settings',jsonb_build_object('layout',history.layout),'captured_at',history.captured_at,'completed_at',history.completed_at,'automatic',toolbox_private.visible_trip_archive_values(p_unit_id,history.document_values)||history.corrections,'overrides','{}'::jsonb);
 end if;
 return toolbox_private.resolve_trip_details(p_unit_id,p_event_key,false);
end
$$;

create or replace function public.list_toolbox_trip_details_archive(p_unit_id uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('id',h.trip_id,'completed_at',h.completed_at,'captured_at',h.captured_at,
   'layout',h.layout,'values',toolbox_private.visible_trip_archive_values(p_unit_id,h.document_values)||h.corrections,'correction_version',h.correction_version,
   'can_correct',toolbox_private.can_manage_unit_permission(p_unit_id,'events')) order by h.completed_at desc,h.trip_id desc)
  from (select h.* from toolbox_private.trip_details_archive h join toolbox_private.trip_details t on t.unit_id=h.unit_id and t.id=h.trip_id where h.unit_id=p_unit_id
   and (t.show_trip_details or coalesce(toolbox_private.event_position_staff(p_unit_id,2),false))
   and exists(select 1 from toolbox_private.trip_details_aliases a where a.unit_id=h.unit_id and a.trip_id=h.trip_id
    and toolbox_private.rsvp_setup_visible(h.unit_id,split_part(a.event_key,':',1)))
   and (p_before is null or (h.completed_at,h.trip_id)<(p_before,p_before_id))
   order by h.completed_at desc,h.trip_id desc limit 100) h
 ),'[]');
end
$$;

create or replace function public.write_toolbox_trip_details(
 p_unit_id uuid,p_event_key text,p_operation text,p_expected_version integer,p_changes jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 state jsonb;
 trip_id uuid;
 event_keys text[];
 next_overrides jsonb;
 next_show boolean;
 change jsonb;
 field text;
 selected jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
  or not coalesce(toolbox_private.event_position_staff(p_unit_id,2),false) then
  raise exception 'Event editing access required' using errcode='42501';
 end if;
 state:=public.get_toolbox_trip_details(p_unit_id,p_event_key);
 if state is null then raise exception 'Calendar event unavailable'; end if;
 trip_id:=(state->>'id')::uuid;
 if state->>'archived'='true' or (trip_id is null and state->>'can_create' is distinct from 'true')
  or (trip_id is not null and state->>'can_edit' is distinct from 'true') then
  raise exception 'This trip is closed for editing' using errcode='42501';
 end if;
 if p_operation='create' then
  if trip_id is not null then return state; end if;
  select keys into strict event_keys from toolbox_private.trip_details_groups(p_unit_id) where event_key=p_event_key;
  insert into toolbox_private.trip_details(unit_id) values(p_unit_id) returning id into trip_id;
  insert into toolbox_private.trip_details_aliases(unit_id,event_key,trip_id)
  select p_unit_id,key,trip_id from unnest(event_keys) as k(key);
 elsif p_operation in ('save','delete') then
  if trip_id is null or (state->>'version')::integer is distinct from p_expected_version then
   raise exception 'Trip Details changed. Reload before saving.' using errcode='40001';
  end if;
  if p_operation='delete' then
   if not coalesce((state->>'can_delete')::boolean,false) then raise exception 'Event management access required' using errcode='42501'; end if;
   delete from toolbox_private.trip_details where unit_id=p_unit_id and id=trip_id;
  else
   if p_changes is null or jsonb_typeof(p_changes)<>'array' or octet_length(p_changes::text)>65000 then
    raise exception 'Invalid Trip Details changes';
   end if;
   select overrides,show_trip_details into next_overrides,next_show from toolbox_private.trip_details where unit_id=p_unit_id and id=trip_id;
   for change in select value from jsonb_array_elements(p_changes) loop
    field:=change->>'field';
    if field='show_trip_details' then
     if change->'reset' is distinct from 'false'::jsonb or jsonb_typeof(change->'value') is distinct from 'boolean' then raise exception 'Invalid Trip Details visibility'; end if;
     next_show:=(change->>'value')::boolean;
     continue;
    end if;
    if field is null or (field not in ('title','starts_at','ends_at','location','location_url','departure_location',
      'departure_time','pickup_location','pickup_time','medical_facility','medical_phone','medical_address','medical_url','weather','notes','coordinator','emergency_contact','drivers')
      and not (field like 'custom-%' and exists(select 1 from jsonb_array_elements(state#>'{settings,layout,sections}') s,
       lateral jsonb_array_elements(s->'fields') f where f->>'id'=field)))
      or jsonb_typeof(change->'reset') is distinct from 'boolean' then raise exception 'Invalid Trip Details field'; end if;
    if (change->>'reset')::boolean then
     next_overrides:=next_overrides-field;
    elsif field in ('coordinator','emergency_contact','drivers') then
     selected:=change->'value';
     if field='drivers' and jsonb_typeof(selected)='array' then
      if jsonb_array_length(selected)>50 or exists(
       select 1 from jsonb_array_elements_text(selected) x
       where not exists(select 1 from jsonb_array_elements(state->'directory') d where d->>'id'=x and d ? 'passenger_capacity')
      ) or (select count(distinct x) from jsonb_array_elements_text(selected) x)<>jsonb_array_length(selected)
      then raise exception 'Select eligible drivers from this troop'; end if;
     elsif field<>'drivers' and jsonb_typeof(selected)='object' and selected ? 'id' then
      if not exists(select 1 from jsonb_array_elements(state->'directory') d where d->>'id'=selected->>'id')
      then raise exception 'Select an adult from this troop'; end if;
      selected:=jsonb_build_object('id',selected->'id');
     elsif field<>'drivers' and selected='null'::jsonb then
      null;
     elsif field<>'drivers' and jsonb_typeof(selected)='object' and jsonb_typeof(selected->'name')='string'
       and char_length(btrim(selected->>'name')) between 1 and 120
       and (not selected ? 'phone' or (jsonb_typeof(selected->'phone')='string' and char_length(selected->>'phone')<=80)) then
      selected:=jsonb_strip_nulls(jsonb_build_object('name',btrim(selected->>'name'),
       'phone',case when selected->'share_phone'='true' then nullif(btrim(selected->>'phone'),'') end));
     else raise exception 'Invalid Trip Details selection';
     end if;
     next_overrides:=jsonb_set(next_overrides,array[field],selected);
    elsif jsonb_typeof(change->'value')='string' and char_length(change->>'value')<=6000 then
     next_overrides:=jsonb_set(next_overrides,array[field],change->'value');
    else raise exception 'Invalid Trip Details value';
    end if;
   end loop;
   update toolbox_private.trip_details set overrides=next_overrides,show_trip_details=next_show,version=version+1 where unit_id=p_unit_id and id=trip_id;
  end if;
 else raise exception 'Invalid Trip Details operation';
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'trip_details.'||p_operation,'trip_details',trip_id);
 return public.get_toolbox_trip_details(p_unit_id,p_event_key);
end;
$$;
