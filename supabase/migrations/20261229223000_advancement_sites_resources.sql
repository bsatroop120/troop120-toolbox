-- Keep the stable configured section identity and all existing resource associations.
CREATE OR REPLACE FUNCTION toolbox_private.get_admin_layout(p_unit_id uuid, p_edit boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare saved toolbox_private.admin_navigation_layout%rowtype;
        output jsonb:='[]'; suppressed jsonb:='[]'; visible_sections jsonb; visible_buttons jsonb;
        item jsonb; section jsonb; button jsonb; native_keys jsonb:='[]'; legacy_hidden jsonb;
begin
  if p_edit is null or (p_edit and not toolbox_private.can_manage_unit_permission(p_unit_id,'resources'))
     or (not p_edit and not toolbox_private.resource_audience_matches(p_unit_id,array['everyone']))
  then raise insufficient_privilege using message='Navigation access required'; end if;

  select * into saved from toolbox_private.admin_navigation_layout where unit_id=p_unit_id;
  select coalesce(jsonb_agg(b->>'native'),'[]'::jsonb) into native_keys
    from jsonb_array_elements(saved.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where b ? 'native';
  if p_edit then
    legacy_hidden:=coalesce((select to_jsonb(hidden) from toolbox_private.admin_navigation_visibility where unit_id=p_unit_id),'[]'::jsonb);
    return jsonb_build_object('revision',coalesce(saved.revision,0),'items',coalesce(saved.items,'[]'))
      ||case when jsonb_array_length(legacy_hidden)>0 then jsonb_build_object('legacyHidden',legacy_hidden) else '{}'::jsonb end;
  end if;
  for item in select value from jsonb_array_elements(saved.items) loop
    continue when item->>'anchor'='admin' and not toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
    if (item->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(item)) then
      if item->>'anchor' in ('packing','desk') then suppressed:=suppressed||jsonb_build_array(item->>'anchor'); end if;
      continue;
    end if;
    visible_sections:='[]';
    for section in select value from jsonb_array_elements(item->'sections') loop
      if (section->>'hidden')::boolean or (section ? 'roles' and not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(section))) then
        if item->>'anchor'='advancement' and section->>'builtin'='playbook' then
          suppressed:=suppressed||jsonb_build_array('advancement/playbook');
        end if;
        continue;
      end if;
      if section->>'builtin' like 'resource-%' and not exists(select 1 from public.toolbox_resource_sections r where r.unit_id=p_unit_id and r.id::text=substring(section->>'builtin' from 10) and not r.hidden and toolbox_private.resource_audience_matches(p_unit_id,r.visible_roles)) then continue; end if;
      visible_buttons:='[]';
      for button in select value from jsonb_array_elements(section->'buttons') loop
        continue when (button->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(button));
        if button->>'kind' in ('resource','uploaded-documents','written','checklist')
           and not toolbox_private.admin_layout_resource_visible(p_unit_id,button->>'target')
        then continue; end if;
        continue when button->>'kind'='packing-list';
        visible_buttons:=visible_buttons||jsonb_build_array(button-'roles'-'hidden');
      end loop;
      if jsonb_array_length(visible_buttons)>0 or (section ? 'builtin' and section ? 'background') or (item->>'anchor'='advancement' and section->>'builtin'='playbook') then
        visible_sections:=visible_sections||jsonb_build_array((section-'hidden'-'roles')||jsonb_build_object('buttons',visible_buttons));
      end if;
    end loop;
    output:=output||jsonb_build_array((item-'roles'-'hidden')||jsonb_build_object('sections',visible_sections));
  end loop;
  return jsonb_build_object('revision',coalesce(saved.revision,0),'items',output,'suppressed',suppressed)||case when jsonb_array_length(native_keys)>0 then jsonb_build_object('managedNative',native_keys) else '{}'::jsonb end;
end;
$function$;
