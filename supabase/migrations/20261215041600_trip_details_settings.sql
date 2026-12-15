create table toolbox_private.trip_details_settings (
 unit_id uuid primary key references public.units(id) on delete cascade,
 layout jsonb not null,
 travel_defaults jsonb not null,
 version integer not null default 1
);
alter table toolbox_private.trip_details_settings enable row level security;
revoke all on toolbox_private.trip_details_settings from public,anon,authenticated,service_role;

create function toolbox_private.default_trip_details_layout()
returns jsonb language sql immutable set search_path='' as $$
 select $layout${"version":1,"sections":[{"id":"event","label":"Event","fields":[{"id":"title","label":"Event","type":"text","width":12},{"id":"starts_at","label":"Start","type":"datetime","width":6},{"id":"ends_at","label":"End","type":"datetime","width":6},{"id":"location","label":"Destination","type":"text","width":8},{"id":"location_url","label":"Location Map","type":"link","width":4}]},{"id":"travel","label":"Travel","fields":[{"id":"departure_location","label":"Departure Location","type":"text","width":6},{"id":"departure_time","label":"Departure Time","type":"datetime","width":6},{"id":"pickup_location","label":"Pickup Location","type":"text","width":6},{"id":"pickup_time","label":"Expected Return","type":"datetime","width":6},{"id":"drivers","label":"Drivers","type":"people","width":12}]},{"id":"contacts","label":"Contacts & Safety","fields":[{"id":"coordinator","label":"Trip Coordinator","type":"contact","width":6},{"id":"emergency_contact","label":"Emergency Contact","type":"contact","width":6},{"id":"medical_facility","label":"Emergency Department","type":"text","width":6},{"id":"medical_phone","label":"Medical Facility Phone","type":"text","width":6},{"id":"medical_address","label":"Medical Facility Address","type":"text","width":8},{"id":"medical_url","label":"Directions","type":"link","width":4}]},{"id":"attendance","label":"Attending","fields":[{"id":"scouts","label":"Scouts","type":"people","width":6},{"id":"adults","label":"Adults","type":"people","width":6},{"id":"scout_count","label":"Scout Count","type":"number","width":4},{"id":"adult_count","label":"Adult Count","type":"number","width":4},{"id":"attendee_count","label":"Total Attending","type":"number","width":4}]},{"id":"preparation","label":"Preparation","fields":[{"id":"packing_list","label":"Packing List","type":"resource","width":6},{"id":"meal_plan","label":"Meal Plan","type":"resource","width":6},{"id":"weather","label":"Weather Forecast","type":"textarea","width":12},{"id":"notes","label":"Important Instructions","type":"textarea","width":12}]}]}$layout$::jsonb
$$;

create function public.get_toolbox_trip_details_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare settings toolbox_private.trip_details_settings%rowtype;
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 select * into settings from toolbox_private.trip_details_settings where unit_id=p_unit_id;
 return jsonb_build_object('layout',coalesce(settings.layout,toolbox_private.default_trip_details_layout()),
  'travel_defaults',coalesce(settings.travel_defaults,'{}'),'version',coalesce(settings.version,0),
  'can_publish',coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false));
end
$$;

create function public.publish_toolbox_trip_details_settings(p_unit_id uuid,p_expected_version integer,p_layout jsonb,p_travel_defaults jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; section jsonb; f jsonb; section_ids text[]:='{}'; field_ids text[]:='{}'; k text; expected_type text; builtin jsonb;
begin
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false) then
  raise exception 'Troop settings access required' using errcode='42501';
 end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 prior:=public.get_toolbox_trip_details_settings(p_unit_id);
 if (prior->>'version')::integer is distinct from p_expected_version then
  raise exception 'Trip Details settings changed. Reload before publishing.' using errcode='40001';
 end if;
 if jsonb_typeof(p_layout) is distinct from 'object' or p_layout->'version' is distinct from '1'::jsonb
  or jsonb_typeof(p_layout->'sections') is distinct from 'array' or octet_length(p_layout::text)>40000
  or (p_layout ? 'retired' and jsonb_typeof(p_layout->'retired') is distinct from 'array')
  or jsonb_typeof(p_travel_defaults) is distinct from 'object' or octet_length(p_travel_defaults::text)>2000 then
  raise exception 'Invalid Trip Details settings';
 end if;
 if jsonb_array_length(p_layout->'sections') not between 1 and 40 then raise exception 'Invalid sections'; end if;
 builtin:=toolbox_private.default_trip_details_layout();
 for section in select value from jsonb_array_elements(p_layout->'sections') loop
  k:=section->>'id';
  if coalesce(k,'') !~ '^[a-z][a-z0-9_-]{0,79}$' or k=any(section_ids)
   or jsonb_typeof(section->'label') is distinct from 'string' or char_length(btrim(section->>'label')) not between 1 and 100
   or jsonb_typeof(section->'fields') is distinct from 'array' then raise exception 'Invalid layout section'; end if;
  section_ids:=array_append(section_ids,k);
  if jsonb_array_length(section->'fields')>100 then raise exception 'Too many fields in a section'; end if;
  for f in select value from jsonb_array_elements(section->'fields') loop
   k:=f->>'id';
   select field->>'type' into expected_type from jsonb_array_elements(builtin->'sections') s,
    lateral jsonb_array_elements(s->'fields') field where field->>'id'=k;
   if coalesce(k,'') !~ '^[a-z][a-z0-9_-]{0,79}$' or k=any(field_ids) or k in ('constructor','prototype')
    or jsonb_typeof(f->'label') is distinct from 'string' or char_length(btrim(f->>'label')) not between 1 and 100
    or coalesce(f->>'width','') !~ '^([1-9]|1[0-2])$' or jsonb_typeof(f->'width') is distinct from 'number'
    or (f ? 'rows' and (coalesce(f->>'rows','') !~ '^([1-9]|1[0-9]|20)$' or jsonb_typeof(f->'rows') is distinct from 'number'))
    or (expected_type is not null and f->>'type' is distinct from expected_type)
    or (expected_type is null and (k not like 'custom-%' or coalesce(f->>'type','') not in ('text','textarea','link'))) then
    raise exception 'Invalid layout field';
   end if;
   field_ids:=array_append(field_ids,k);
  end loop;
 end loop;
 if cardinality(field_ids)>200 then raise exception 'Too many layout fields'; end if;
 for k in select jsonb_object_keys(p_travel_defaults) loop
  if k not in ('departure_location','departure_time','pickup_location','pickup_time')
   or jsonb_typeof(p_travel_defaults->k) is distinct from 'string' or char_length(p_travel_defaults->>k)>300
   or (k in ('departure_time','pickup_time') and p_travel_defaults->>k !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
   then raise exception 'Invalid travel default'; end if;
 end loop;
 insert into toolbox_private.trip_details_settings(unit_id,layout,travel_defaults)
 values(p_unit_id,p_layout,p_travel_defaults)
 on conflict(unit_id) do update set layout=excluded.layout,travel_defaults=excluded.travel_defaults,
  version=trip_details_settings.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'trip_details.layout_published','unit',p_unit_id);
 return public.get_toolbox_trip_details_settings(p_unit_id);
end
$$;
revoke all on function toolbox_private.default_trip_details_layout(),
 public.get_toolbox_trip_details_settings(uuid),public.publish_toolbox_trip_details_settings(uuid,integer,jsonb,jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_details_settings(uuid),public.publish_toolbox_trip_details_settings(uuid,integer,jsonb,jsonb) to authenticated;
