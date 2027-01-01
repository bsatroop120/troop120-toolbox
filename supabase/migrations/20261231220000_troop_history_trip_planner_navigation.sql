-- Rename only the historical built-in's unchanged default label.
-- Preserve IDs, placement, audiences, hidden state and administrator-created labels.
do $migration$
begin
lock table toolbox_private.admin_navigation_layout in share row exclusive mode;
update toolbox_private.admin_navigation_layout l
set revision=revision+1,items=(
 select coalesce(jsonb_agg(jsonb_set(i.value,'{sections}',(
  select coalesce(jsonb_agg(jsonb_set(s.value,'{buttons}',(
   select coalesce(jsonb_agg(case when b.value->>'native'='trip-archive'
     and b.value->>'label'='Trip Details Archive' then jsonb_set(b.value,'{label}','"Troop History"'::jsonb)
     else b.value end order by b.ordinality),'[]'::jsonb)
   from jsonb_array_elements(s.value->'buttons') with ordinality b(value,ordinality)
  )) order by s.ordinality),'[]'::jsonb)
  from jsonb_array_elements(i.value->'sections') with ordinality s(value,ordinality)
 )) order by i.ordinality),'[]'::jsonb)
 from jsonb_array_elements(l.items) with ordinality i(value,ordinality))
where exists(
 select 1 from jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,
 jsonb_array_elements(s->'buttons') b where b->>'native'='trip-archive' and b->>'label'='Trip Details Archive'
);
end;
$migration$;

-- Trip Planner remains the same permission-checked existing tool.
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured','native'] end else array[]::text[] end
      || case when 'kind'=any(p_allowed) then array['dashboardOpenBehavior','dashboardShowFilename','dashboardIncludeSubfolders','dashboardExcludedFolders'] else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and (p_entry->>'display' in ('page','nav','both')
        or ('kind'=any(p_allowed) and p_entry->>'display'='dashboard' and p_entry->'dashboard'='true'::jsonb and not (p_entry ? 'native')))
    ))
    and (not (p_entry ? 'native') or (
      'kind'=any(p_allowed) and p_entry->>'kind'='tool'
      and p_entry->>'native'=p_entry->>'target'
      and p_entry->>'native' in ('annual-calendar','eagles-nest','trail-to-eagle','venmo','plc-minutes','reports','attendance','quartermaster','advancement-planning','themed-modules','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box','packing-lists','historian','trip-planner')
    ))
    and (not (p_entry ? 'structured') or (p_entry->'structured'='true'::jsonb and p_entry->>'kind' in ('resource','google-document','website')))
    and (not (p_entry ? 'dashboard') or ('kind'=any(p_allowed) and p_entry->'dashboard'='true'::jsonb))
    and (not (p_entry ? 'dashboardOrder') or ('kind'=any(p_allowed) and jsonb_typeof(p_entry->'dashboardOrder')='number' and p_entry->>'dashboardOrder' ~ '^[1-4]$'))
    and (not (p_entry ? 'dashboardOpenBehavior') or (
      'kind'=any(p_allowed) and p_entry->'dashboard'='true'::jsonb
      and jsonb_typeof(p_entry->'dashboardOpenBehavior')='string'
      and p_entry->>'dashboardOpenBehavior' in ('original','newest-file')
      and (p_entry->>'dashboardOpenBehavior'<>'newest-file' or p_entry->>'kind'='google-folder')
    ))
    and (not (p_entry ? 'dashboardShowFilename') or (p_entry->>'dashboardOpenBehavior'='newest-file' and jsonb_typeof(p_entry->'dashboardShowFilename')='boolean'))
    and (not (p_entry ? 'dashboardIncludeSubfolders') or (p_entry->>'dashboardOpenBehavior'='newest-file' and jsonb_typeof(p_entry->'dashboardIncludeSubfolders')='boolean'))
    and (not (p_entry ? 'dashboardExcludedFolders') or (
      p_entry->>'dashboardOpenBehavior'='newest-file'
      and jsonb_typeof(p_entry->'dashboardIncludeSubfolders')='boolean'
      and jsonb_typeof(p_entry->'dashboardExcludedFolders')='array'
      and jsonb_array_length(p_entry->'dashboardExcludedFolders')<=200
      and (
        p_entry->'dashboardIncludeSubfolders'='false'::jsonb and jsonb_array_length(p_entry->'dashboardExcludedFolders')=0
        or p_entry->'dashboardIncludeSubfolders'='true'::jsonb
        and not exists (
          select 1 from jsonb_array_elements(p_entry->'dashboardExcludedFolders') as excluded(value)
          where jsonb_typeof(excluded.value)<>'string' or excluded.value #>> '{}' !~ '^[A-Za-z0-9_-]{10,200}$'
        )
        and (select count(*)=count(distinct value) from jsonb_array_elements(p_entry->'dashboardExcludedFolders') as excluded(value))
      )
    ))
    and (p_entry->>'dashboardOpenBehavior' is distinct from 'newest-file' or (p_entry ? 'dashboardShowFilename' and p_entry ? 'dashboardIncludeSubfolders' and p_entry ? 'dashboardExcludedFolders'))
    and (not (p_entry ? 'roles') or jsonb_typeof(p_entry->'roles')='array')
    and (not (p_entry ? 'builtin') or jsonb_typeof(p_entry->'builtin')='string')
    and jsonb_typeof(p_entry->'label')='string'
    and char_length(p_entry->>'label') between 1 and 80
    and p_entry->>'label'=btrim(p_entry->>'label')
    and p_entry->>'label' !~ '[[:cntrl:]]'
    and p_entry->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',
    false
  );
$$;

-- A configured Trip Planner page/nav shortcut suppresses the legacy fallback even
-- when hidden from a member. Do not suppress for Dashboard-only assignments.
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
  select coalesce(jsonb_agg(distinct case when b ? 'native' then b->>'native' else 'trip-planner' end),'[]'::jsonb) into native_keys
    from jsonb_array_elements(saved.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where b ? 'native' or (b->>'kind'='tool' and b->>'target'='trip-planner' and coalesce(b->>'display','page')<>'dashboard');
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

