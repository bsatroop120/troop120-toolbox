-- Existing per-unit resource and imported packing-list destinations.
create or replace function toolbox_private.validate_admin_layout(p_unit_id uuid,p_items jsonb)
returns void language plpgsql stable security invoker set search_path='' as $$
declare item jsonb; section jsonb; button jsonb; kind text; target text; anchor text;
        seen text[]:='{}'; anchors text[]:='{}';
        icons constant text[]:=array['home','calendar','image','people','pack','list','award','book','settings','file','video','link','checklist','star'];
        tools constant text[]:=array['annual-calendar','eagles-nest','trip-planner','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','reports','attendance','quartermaster','plc-agendas','plc-minutes','committee-minutes','position-of-responsibility','meeting-plans','themed-modules','packing-lists','welcome','orientation','first-campout'];
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or pg_column_size(p_items)>200000
     or jsonb_array_length(p_items)>25
  then raise invalid_parameter_value using message='Invalid Nav Items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if not toolbox_private.admin_layout_entry_valid(item,array['id','label','icon','roles','hidden','sections','anchor'])
       or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(item))
       or not coalesce(item->>'icon'=any(icons),false)
       or item->>'id'=any(seen)
       or jsonb_typeof(item->'sections') is distinct from 'array'
       or jsonb_array_length(item->'sections')>25
    then raise invalid_parameter_value using message='Invalid or duplicate Nav Item'; end if;
    seen:=array_append(seen,item->>'id');
    if item ? 'anchor' then
      anchor:=item->>'anchor';
      if not coalesce(anchor in ('patrols','packing','leadership','advancement','desk','new'),false)
         or anchor=any(anchors)
      then raise invalid_parameter_value using message='Invalid or duplicate built-in Nav Item'; end if;
      if anchor not in ('packing','desk') and (
         item->>'label' is distinct from case anchor when 'patrols' then 'Patrols'
           when 'leadership' then 'PLC & Leadership' when 'advancement' then 'My Advancement'
           when 'new' then 'New Scouts & Parents' end
         or item->'roles' is distinct from '["everyone"]'::jsonb or (item->>'hidden')::boolean
      ) then raise invalid_parameter_value using message='Protected Nav Item'; end if;
      anchors:=array_append(anchors,anchor);
    end if;
    for section in select value from jsonb_array_elements(item->'sections') loop
      if not toolbox_private.admin_layout_entry_valid(section,array['id','label','hidden','buttons'])
         or section->>'id'=any(seen)
         or jsonb_typeof(section->'buttons') is distinct from 'array'
         or jsonb_array_length(section->'buttons')>50
      then raise invalid_parameter_value using message='Invalid or duplicate Section'; end if;
      seen:=array_append(seen,section->>'id');
      for button in select value from jsonb_array_elements(section->'buttons') loop
        if not toolbox_private.admin_layout_entry_valid(button,array['id','label','icon','roles','hidden','kind','target'])
           or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(button))
           or not coalesce(button->>'icon'=any(icons),false)
           or button->>'id'=any(seen)
           or jsonb_typeof(button->'target') is distinct from 'string'
        then raise invalid_parameter_value using message='Invalid or duplicate Button'; end if;
        seen:=array_append(seen,button->>'id');
        kind:=button->>'kind'; target:=button->>'target';
        if kind='tool' and target=any(tools) then continue; end if;
        if kind in ('website','video') and char_length(target)<=2048
           and target ~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#]|$)' and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind='google-document' and target ~ '^https://docs\.google\.com/document/d/[A-Za-z0-9_-]+'
           and char_length(target)<=2048 and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind='google-folder' and target ~ '^https://drive\.google\.com/drive/folders/[A-Za-z0-9_-]+'
           and char_length(target)<=2048 and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind='packing-list' and target ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}
           and target ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
           and exists(select 1 from public.toolbox_resources r where r.unit_id=p_unit_id and r.id=target::uuid
             and (kind='resource' or (kind='uploaded-documents' and r.card_type='native-upload')
               or (kind='written' and (r.card_type='written' or r.url is null and r.card_type is null))
               or (kind='checklist' and r.card_type='checklist')))
        then continue; end if;
        raise invalid_parameter_value using message='Invalid or unavailable Destination';
      end loop;
    end loop;
  end loop;
end;
$$;
           and exists(select 1 from public.toolbox_packing_lists p where p.unit_id=p_unit_id and p.id::text=target)
        then continue; end if;
        if kind in ('resource','uploaded-documents','written','checklist')
           and target ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
           and exists(select 1 from public.toolbox_resources r where r.unit_id=p_unit_id and r.id=target::uuid
             and (kind='resource' or (kind='uploaded-documents' and r.card_type='native-upload')
               or (kind='written' and (r.card_type='written' or r.url is null and r.card_type is null))
               or (kind='checklist' and r.card_type='checklist')))
        then continue; end if;
        raise invalid_parameter_value using message='Invalid or unavailable Destination';
      end loop;
    end loop;
  end loop;
end;
$$;

create or replace function toolbox_private.get_admin_layout(p_unit_id uuid,p_edit boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare saved toolbox_private.admin_navigation_layout%rowtype;
        output jsonb:='[]'; suppressed jsonb:='[]'; visible_sections jsonb; visible_buttons jsonb;
        item jsonb; section jsonb; button jsonb;
begin
  if p_edit is null or (p_edit and not toolbox_private.can_manage_unit_permission(p_unit_id,'resources'))
     or (not p_edit and not toolbox_private.resource_audience_matches(p_unit_id,array['everyone']))
  then raise insufficient_privilege using message='Navigation access required'; end if;

  select * into saved from toolbox_private.admin_navigation_layout where unit_id=p_unit_id;
  if p_edit then
    return jsonb_build_object('revision',coalesce(saved.revision,0),'items',coalesce(saved.items,'[]'));
  end if;
  for item in select value from jsonb_array_elements(saved.items) loop
    if (item->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(item)) then
      if item->>'anchor' in ('packing','desk') then suppressed:=suppressed||jsonb_build_array(item->>'anchor'); end if;
      continue;
    end if;
    visible_sections:='[]';
    for section in select value from jsonb_array_elements(item->'sections') loop
      continue when (section->>'hidden')::boolean;
      visible_buttons:='[]';
      for button in select value from jsonb_array_elements(section->'buttons') loop
        continue when (button->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(button));
        if button->>'kind' in ('resource','uploaded-documents','written','checklist')
           and not toolbox_private.admin_layout_resource_visible(p_unit_id,button->>'target')
        then continue; end if;
        if button->>'kind'='packing-list' and (
          not toolbox_private.can_read_album_archive(p_unit_id)
          or not exists(select 1 from public.toolbox_packing_lists p where p.unit_id=p_unit_id and p.id::text=button->>'target')
        ) then continue; end if;
        visible_buttons:=visible_buttons||jsonb_build_array(button-'roles'-'hidden');
      end loop;
      if jsonb_array_length(visible_buttons)>0 then
        visible_sections:=visible_sections||jsonb_build_array((section-'hidden')||jsonb_build_object('buttons',visible_buttons));
      end if;
    end loop;
    output:=output||jsonb_build_array((item-'roles'-'hidden')||jsonb_build_object('sections',visible_sections));
  end loop;
  return jsonb_build_object('revision',coalesce(saved.revision,0),'items',output,'suppressed',suppressed);
end;
$$;

-- Use invoker rights and the already-authorized resource and layout RPCs.
-- PostgreSQL rolls back the entire call, including audit rows, if any save fails.
create function public.save_toolbox_admin_navigation_layout_with_resources(
  p_unit_id uuid,p_expected_revision integer,p_items jsonb,p_resources jsonb
)
returns jsonb language plpgsql security invoker set search_path='' as $body$
declare resource jsonb; result jsonb; resource_id text; card_type text; refs integer;
        i record; s record; b record; path text[]; mapping jsonb:='{}'::jsonb;
        adjusted jsonb:=p_items; existing jsonb; roles text[];
begin
  if auth.uid() is null then raise insufficient_privilege using message='Navigation access required'; end if;
  -- This existing RPC verifies the unit's resource management permission before any write.
  existing:=public.get_toolbox_admin_navigation_layout(p_unit_id,true);
  if p_expected_revision is null or (existing->>'revision')::integer is distinct from p_expected_revision
  then raise serialization_failure using message='Navigation changed. Reload before saving.';end if;
  if jsonb_typeof(p_items) is distinct from 'array' or pg_column_size(p_items)>200000 or jsonb_array_length(p_items)>25
     or jsonb_typeof(p_resources) is distinct from 'array' or pg_column_size(p_resources)>500000
     or jsonb_array_length(p_resources) not between 1 and 25
  then raise invalid_parameter_value using message='Invalid resource drafts';end if;

  -- Create only new cards whose temporary IDs are explicitly referenced in the submitted layout.
  for resource in select value from jsonb_array_elements(p_resources) loop
    if jsonb_typeof(resource) is distinct from 'object'
      or (resource - array['id','title','description','body','card_type','category','visible_roles','hidden','checklist_items'])<>'{}'::jsonb
      or not coalesce(resource->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',false)
      or jsonb_typeof(resource->'visible_roles') is distinct from 'array'
      or jsonb_typeof(resource->'hidden') is distinct from 'boolean'
      or jsonb_typeof(resource->'title') is distinct from 'string'
      or jsonb_typeof(resource->'description') is distinct from 'string'
      or jsonb_typeof(resource->'category') is distinct from 'string'
      or jsonb_typeof(resource->'body') is distinct from 'string'
      or jsonb_typeof(resource->'checklist_items') is distinct from 'array'
    then raise invalid_parameter_value using message='Invalid resource draft';end if;
    resource_id:=resource->>'id';card_type:=resource->>'card_type';
    if mapping ? resource_id or not coalesce(card_type in ('checklist','written'),false)
       or exists(select 1 from public.toolbox_resources r where r.unit_id=p_unit_id and r.id::text=resource_id)
    then raise invalid_parameter_value using message='Invalid or duplicate resource draft';end if;
    select count(*) into refs
      from jsonb_array_elements(p_items) item
      cross join lateral jsonb_array_elements(item->'sections') section
      cross join lateral jsonb_array_elements(section->'buttons') button
      where button->>'target'=resource_id and (button->>'kind'=card_type or button->>'kind'='resource');
    if refs=0 then raise invalid_parameter_value using message='Unreferenced resource draft';end if;
    roles:=array(select jsonb_array_elements_text(resource->'visible_roles'));
    result:=public.save_toolbox_resource_card(p_unit_id,null,0,resource->>'category',resource->>'title',null,
      resource->>'body',roles,(resource->>'hidden')::boolean,card_type,resource->>'description',
      case card_type when 'checklist' then 'checklist' else 'book' end,resource->'checklist_items');
    mapping:=mapping||jsonb_build_object(resource_id,jsonb_build_object('id',result->>'id','type',card_type));
  end loop;

  -- Replace references, not content. Multiple buttons can share the same new master.
  for i in select value,ord from jsonb_array_elements(p_items) with ordinality x(value,ord) loop
    for s in select value,ord from jsonb_array_elements(i.value->'sections') with ordinality x(value,ord) loop
      for b in select value,ord from jsonb_array_elements(s.value->'buttons') with ordinality x(value,ord) loop
        resource_id:=b.value->>'target';
        if b.value->>'kind' in ('resource','checklist','written','uploaded-documents') and mapping ? resource_id then
          if b.value->>'kind' not in ('resource',mapping->resource_id->>'type')
          then raise invalid_parameter_value using message='Incorrect resource type';end if;
          path:=array[(i.ord-1)::text,'sections',(s.ord-1)::text,'buttons',(b.ord-1)::text,'target'];
          adjusted:=jsonb_set(adjusted,path,mapping->resource_id->'id',false);
        end if;
      end loop;
    end loop;
  end loop;
  -- Existing optimistic revision, unit lock, destination validation and audit still apply.
  return public.save_toolbox_admin_navigation_layout(p_unit_id,p_expected_revision,adjusted);
end;
$body$;
revoke all on function public.save_toolbox_admin_navigation_layout_with_resources(uuid,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_admin_navigation_layout_with_resources(uuid,integer,jsonb,jsonb) to authenticated;
