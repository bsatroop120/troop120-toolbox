-- 093: Shared, administrator-published Trip Planner layout, independent of trip data and Drive credentials.
create table toolbox_private.trip_layout_settings(
 unit_id uuid primary key references public.units(id) on delete restrict,
 layout jsonb not null check(jsonb_typeof(layout)='object' and octet_length(layout::text)<=24000),
 version integer not null default 1 check(version>0)
);
alter table toolbox_private.trip_layout_settings enable row level security;
revoke all on toolbox_private.trip_layout_settings from public,anon,authenticated,service_role;

create function toolbox_private.trip_layout_validate(p_layout jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare
 section_spec constant jsonb:=$sections${"event-information":false,"event-contacts":true,"travel-plan":false,"trip-details":false,"transportation":true,"administration":true,"safety":true,"event-notes":false,"planned-itinerary":false,"weather-forecast":false}$sections$::jsonb;
 field_spec constant jsonb:=$fields${"general:$title":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:$start":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:$end":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:$status":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:event_type":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:packing_list":{"adult":false,"home":"event-information","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:trip_leader":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:trip_leader_phone":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:second_adult":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:second_adult_phone":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:coordinator":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:coordinator_phone":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:emergency_contact":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:emergency_phone":{"adult":true,"home":"event-contacts","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:departure_location":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:pickup_location":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:destination":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:departure_time":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:pickup_time":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:address":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:distance":{"adult":false,"home":"travel-plan","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:$maps":{"adult":false,"home":"travel-plan","fixed":true,"min":3,"textarea":false,"vehicle":false},"general:details":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:scout_count":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:scout_fee":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:food":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:fuel":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:rental":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:other":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:adult_count":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:adult_fee":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:travel_money":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:permits":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:hazards":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:purpose":{"adult":false,"home":"trip-details","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:$cost":{"adult":false,"home":"trip-details","fixed":true,"min":6,"textarea":false,"vehicle":false},"adult:equipment":{"adult":true,"home":"transportation","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:$vehicles":{"adult":true,"home":"transportation","fixed":true,"min":12,"textarea":false,"vehicle":true},"adult:$task0":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task1":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task2":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task3":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task4":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task5":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task6":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:$task7":{"adult":true,"home":"administration","fixed":true,"min":4,"textarea":false,"vehicle":false},"adult:safety_coordinator":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:safety_phone":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:first_aid":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:medical_facility":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:nearest_town":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:police_phone":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:wfa":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:medical_address":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"adult:medical_phone":{"adult":true,"home":"safety","fixed":false,"min":2,"textarea":false,"vehicle":false},"general:notes":{"adult":false,"home":"event-notes","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:itinerary":{"adult":false,"home":"planned-itinerary","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:forecast":{"adult":false,"home":"weather-forecast","fixed":false,"min":2,"textarea":true,"vehicle":false},"general:$weather":{"adult":false,"home":"weather-forecast","fixed":true,"min":3,"textarea":false,"vehicle":false}}$fields$::jsonb;
 s jsonb; f jsonb; other jsonb; spec jsonb; sid text; fid text;
 seen_sections text[]:=array[]::text[]; seen_fields text[]:=array[]::text[];
 placed jsonb; x integer; y integer; w integer; h integer; lines integer;
begin
 if p_layout is null or jsonb_typeof(p_layout) is distinct from 'object' or octet_length(p_layout::text)>24000
   or p_layout - 'version' - 'sections'<>'{}'::jsonb or p_layout->'version' is distinct from '2'::jsonb
   or jsonb_typeof(p_layout->'sections') is distinct from 'array' then raise exception 'Invalid trip layout';end if;
 if jsonb_array_length(p_layout->'sections')<>10 then raise exception 'Invalid trip layout';end if;
 for s in select value from jsonb_array_elements(p_layout->'sections') loop
  if jsonb_typeof(s) is distinct from 'object' or s-'id'-'fields'<>'{}'::jsonb or jsonb_typeof(s->'id') is distinct from 'string'
     or jsonb_typeof(s->'fields') is distinct from 'array' then raise exception 'Invalid trip layout section';end if;
  sid:=s->>'id';
  if not (section_spec ? sid) or sid=any(seen_sections) then raise exception 'Invalid trip layout section';end if;
  seen_sections:=array_append(seen_sections,sid);placed:='[]'::jsonb;
  for f in select value from jsonb_array_elements(s->'fields') loop
   if jsonb_typeof(f) is distinct from 'object' or f-'id'-'width'-'row'-'column'-'rows'<>'{}'::jsonb or jsonb_typeof(f->'id') is distinct from 'string' then raise exception 'Invalid trip layout field';end if;
   fid:=f->>'id';spec:=field_spec->fid;
   if spec is null or fid=any(seen_fields) or spec->'adult' is distinct from section_spec->sid
      or ((spec->>'fixed')::boolean and spec->>'home'<>sid) then raise exception 'Invalid trip layout field';end if;
   if jsonb_typeof(f->'width') is distinct from 'number' or jsonb_typeof(f->'row') is distinct from 'number' or jsonb_typeof(f->'column') is distinct from 'number'
      or f->>'width' !~ '^[0-9]{1,2}$' or f->>'column' !~ '^[0-9]{1,2}$' or f->>'row' !~ '^[0-9]{1,3}$' then raise exception 'Invalid trip layout coordinates';end if;
   x:=(f->>'column')::integer;y:=(f->>'row')::integer;w:=(f->>'width')::integer;h:=1;
   if (spec->>'textarea')::boolean then
    if jsonb_typeof(f->'rows') is distinct from 'number' or f->>'rows' !~ '^[0-9]{1,2}$' then raise exception 'Invalid trip layout height';end if;
    lines:=(f->>'rows')::integer;if lines<1 or lines>14 then raise exception 'Invalid trip layout height';end if;
    h:=greatest(1,ceil((30+18*lines)/60.0)::integer);
   elsif f ? 'rows' then raise exception 'Invalid trip layout height';
   elsif (spec->>'vehicle')::boolean then h:=5;
   end if;
   if w<(spec->>'min')::integer or w>12 or x<1 or x+w>13 or y<1 or y+h>121 then raise exception 'Invalid trip layout coordinates';end if;
   for other in select value from jsonb_array_elements(placed) loop
    if x<(other->>'x')::integer+(other->>'w')::integer and (other->>'x')::integer<x+w
       and y<(other->>'y')::integer+(other->>'h')::integer and (other->>'y')::integer<y+h then raise exception 'Trip layout fields overlap';end if;
   end loop;
   placed:=placed||jsonb_build_array(jsonb_build_object('x',x,'y',y,'w',w,'h',h));
   seen_fields:=array_append(seen_fields,fid);
  end loop;
 end loop;
 if cardinality(seen_fields)<>59 then raise exception 'Trip layout fields missing';end if;
end;
$$;
revoke all on function toolbox_private.trip_layout_validate(jsonb) from public,anon,authenticated,service_role;

create function public.get_toolbox_trip_layout(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.trip_layout_settings%rowtype;
begin
 if not toolbox_private.trip_access(p_unit_id) then raise exception 'Trip planning access required';end if;
 select * into s from toolbox_private.trip_layout_settings where unit_id=p_unit_id;
 return jsonb_build_object('version',coalesce(s.version,0),'layout',s.layout);
end;
$$;
revoke all on function public.get_toolbox_trip_layout(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_layout(uuid) to authenticated;

create function public.save_toolbox_trip_layout(p_unit_id uuid,p_expected_version integer,p_layout jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.trip_layout_settings%rowtype;
begin
 if not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 perform toolbox_private.trip_layout_validate(p_layout);
 perform 1 from public.units where id=p_unit_id for update;
 if not found or not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into s from toolbox_private.trip_layout_settings where unit_id=p_unit_id for update;
 if p_expected_version is distinct from coalesce(s.version,0) then raise exception 'Trip layout changed; reload before publishing';end if;
 insert into toolbox_private.trip_layout_settings(unit_id,layout) values(p_unit_id,p_layout)
 on conflict(unit_id) do update set layout=excluded.layout,version=toolbox_private.trip_layout_settings.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'trip_layout.published','trip_layout_settings',p_unit_id);
 return public.get_toolbox_trip_layout(p_unit_id);
end;
$$;
revoke all on function public.save_toolbox_trip_layout(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_trip_layout(uuid,integer,jsonb) to authenticated;
