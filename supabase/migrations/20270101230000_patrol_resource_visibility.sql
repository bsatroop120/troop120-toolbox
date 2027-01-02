-- Optional patrolIds array; omitted means all current and future patrols.
-- Existing navigation rows and destination permissions remain unchanged.
CREATE OR REPLACE FUNCTION toolbox_private.admin_layout_entry_valid(p_entry jsonb, p_allowed text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured','native'] end else array[]::text[] end
      || case when 'kind'=any(p_allowed) then array['dashboardOpenBehavior','dashboardShowFilename','dashboardIncludeSubfolders','dashboardExcludedFolders','patrolIds'] else array[]::text[] end))='{}'
    and (not (p_entry ? 'patrolIds') or ('kind'=any(p_allowed)
      and jsonb_typeof(p_entry->'patrolIds')='array'
      and jsonb_array_length(p_entry->'patrolIds')<=100
      and not exists (select 1 from jsonb_array_elements(p_entry->'patrolIds') p where jsonb_typeof(p)<>'string' or p #>> '{}' !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12} or (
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
$function$
)
      and (select count(*)=count(distinct p) from jsonb_array_elements(p_entry->'patrolIds') p)))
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
$function$
;
CREATE OR REPLACE FUNCTION toolbox_private.validate_admin_layout(p_unit_id uuid, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare item jsonb; section jsonb; button jsonb; kind text; target text; anchor text; slot text; slots text[]; canonical_label text; native_keys text[]:='{}'; dashboard_count integer:=0; dashboard_positions integer[]:='{}';
        seen text[]:='{}'; anchors text[]:='{}';
        icons constant text[]:=array['home','calendar','image','people','pack','list','award','book','settings','file','video','link','checklist','star','menu'];
        tools constant text[]:=array['annual-calendar','eagles-nest','trip-planner','electronic-use-policy','camping-gear','trail-to-eagle','venmo','reports','attendance','quartermaster','plc-agendas','plc-minutes','committee-minutes','position-of-responsibility','meeting-plans','themed-modules','packing-lists','welcome','orientation','first-campout','advancement-planning','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box','historian'];
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or pg_column_size(p_items)>200000
     or jsonb_array_length(p_items)>35
  then raise invalid_parameter_value using message='Invalid Nav Items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if not toolbox_private.admin_layout_entry_valid(item,array['id','label','icon','roles','hidden','sections','anchor'])
       or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(item))
       or not coalesce(item->>'icon'=any(icons),false)
       or item->>'id'=any(seen)
       or jsonb_typeof(item->'sections') is distinct from 'array'
       or jsonb_array_length(item->'sections')>60
       or (select count(*) from jsonb_array_elements(item->'sections') s where coalesce(s->>'builtin','') !~ '^(resource-[a-f0-9-]{36})$')>25
    then raise invalid_parameter_value using message='Invalid or duplicate Nav Item'; end if;
    seen:=array_append(seen,item->>'id');
    anchor:=item->>'anchor'; slots:='{}';
    if item ? 'anchor' then
      if not coalesce(anchor in ('patrols','packing','leadership','advancement','desk','new','dashboard','communications','admin','settings'),false)
         or anchor=any(anchors)
      then raise invalid_parameter_value using message='Invalid or duplicate built-in Nav Item'; end if;
      if anchor not in ('packing','desk') and (
         item->>'label' is distinct from case anchor when 'patrols' then 'Patrols'
           when 'leadership' then 'PLC & Leadership' when 'advancement' then 'My Advancement'
           when 'new' then 'New Scouts & Parents' when 'dashboard' then 'Dashboard'
           when 'communications' then 'Posts & Chats' when 'admin' then 'Administration' when 'settings' then 'My Settings' end
         or item->'roles' is distinct from '["everyone"]'::jsonb or (item->>'hidden')::boolean
      ) then raise invalid_parameter_value using message='Protected Nav Item'; end if;
      anchors:=array_append(anchors,anchor);
    end if;
    for section in select value from jsonb_array_elements(item->'sections') loop
      if not toolbox_private.admin_layout_entry_valid(section,array['id','label','hidden','buttons'])
         or (section ? 'roles' and not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(section)))
         or section->>'id'=any(seen)
         or jsonb_typeof(section->'buttons') is distinct from 'array'
         or jsonb_array_length(section->'buttons')>50
      then raise invalid_parameter_value using message='Invalid or duplicate Section'; end if;
      if section ? 'builtin' then
        slot:=section->>'builtin';
        canonical_label:=case anchor||'/'||slot
          when 'dashboard/announcements' then 'Announcements'
          when 'dashboard/quick-access' then 'Quick Access'
          when 'patrols/patrol-tools' then 'Patrol Operations'
          when 'patrols/patrol-sites' then 'Sites & Resources'
          when 'packing/directory' then 'Packing List Directory'
          when 'leadership/plc' then 'Patrol Leaders’ Council'
          when 'leadership/operations' then 'Troop Operations'
          when 'leadership/planning' then 'Program Planning'
          when 'advancement/rank' then 'Rank'
          when 'advancement/badges' then 'Merit Badges'
          when 'advancement/playbook' then 'Playbook'
          when 'desk/information' then 'Troop Information'
          when 'desk/planning' then 'Planning & Preparation'
          when 'desk/services' then 'Troop Services'
          when 'new/welcome' then 'Welcome'
          when 'new/orientation' then 'Orientation Slideshow'
          when 'new/campout' then 'First Campout Gear'
          when 'communications/communication' then 'Posts & Chats'
          when 'admin/tools' then 'Administration Tools'
          when 'settings/preferences' then 'Settings'
          when 'dashboard/upcoming-card' then 'Upcoming Events'
          when 'dashboard/meeting-plans' then 'Meeting Plans'
          when 'dashboard/plc-minutes' then 'PLC Minutes'
          when 'dashboard/scoutbook-reports' then 'Scoutbook Reports'
          when 'settings/scrolling-announcements' then 'Scrolling Announcements'
          when 'settings/appearance' then 'Appearance'
          when 'settings/color-scheme' then 'Color Scheme'
          when 'settings/button-colors' then 'Button Colors'
          when 'settings/quick-access' then 'Quick Access'
          when 'settings/notifications' then 'Notifications'
          when 'settings/navigation-order' then 'Navigation Order'
          when 'new/handbook' then 'Parent & Scout Handbook'
        end;
        -- Legacy resource sections keep their original permission and content store.
        -- A stale saved color may remain after a legacy resource section is removed.
        if slot ~ '^resource-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
          if exists(select 1 from public.toolbox_resource_sections r where r.unit_id=p_unit_id and r.id::text=substring(slot from 10) and r.area=case anchor when 'desk' then 'troop-desk' when 'packing' then 'packing-lists' when 'leadership' then 'plc-leadership' when 'advancement' then 'advancement' when 'new' then 'new-scouts-parents' end)
             or exists(select 1 from toolbox_private.admin_navigation_layout l, jsonb_array_elements(l.items) i, jsonb_array_elements(i->'sections') s where l.unit_id=p_unit_id and i->>'anchor'=anchor and s->>'builtin'=slot) then
            canonical_label:=section->>'label';
          end if;
        end if;
        if (slot like 'resource-%') and jsonb_array_length(section->'buttons')<>0 then
          raise invalid_parameter_value using message='Existing resource section is color-only';
        end if;
        if canonical_label is null or slot=any(slots)
           or section->>'display' is distinct from 'both'
        then raise invalid_parameter_value using message='Invalid protected Section attachment'; end if;
        slots:=array_append(slots,slot);
      end if;
      seen:=array_append(seen,section->>'id');
      for button in select value from jsonb_array_elements(section->'buttons') loop
        if not toolbox_private.admin_layout_entry_valid(button,array['id','label','icon','roles','hidden','kind','target','dashboard','dashboardOrder'])
           or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(button))
           or not coalesce(button->>'icon'=any(icons),false)
           or (coalesce(section->>'display','page')<>'both' and coalesce(button->>'display','page') not in (coalesce(section->>'display','page'),'dashboard'))
           or button->>'id'=any(seen)
           or jsonb_typeof(button->'target') is distinct from 'string'
        then raise invalid_parameter_value using message='Invalid or duplicate Button'; end if;
        -- Selected-patrol destinations must remain on the patrol page, never in global navigation or Dashboard cards.
        if button ? 'patrolIds' then
          if anchor is distinct from 'patrols' or button ? 'native'
             or coalesce(button->>'display','page') <> 'page' or button ? 'dashboard'
             or exists(select 1 from jsonb_array_elements_text(button->'patrolIds') p(id)
               where not exists(select 1 from public.patrols r where r.unit_id=p_unit_id and r.id::text=p.id)
                 and not exists(select 1 from toolbox_private.admin_navigation_layout old,
                   jsonb_array_elements(old.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
                   where old.unit_id=p_unit_id and i->>'anchor'='patrols' and b->>'id'=button->>'id' and b->'patrolIds' ? p.id))
          then raise invalid_parameter_value using message='Invalid patrol assignment'; end if;
        end if;
        if anchor='packing' and button->>'kind'='tool' and button->>'target'='packing-lists' then raise invalid_parameter_value using message='Packing Lists cannot link to itself'; end if;
        if button ? 'native' then
          if button->>'native'=any(native_keys) then raise invalid_parameter_value using message='Duplicate native tool'; end if;
          if button->>'native' in ('patrol-menu','patrol-roster','patrol-chuck-box') and anchor is distinct from 'patrols' then raise invalid_parameter_value using message='Patrol context required'; end if;
          native_keys:=array_append(native_keys,button->>'native');
        end if;
        if button ? 'dashboard' then
          if button->'dashboard' is distinct from 'true'::jsonb
             or jsonb_typeof(button->'dashboardOrder') is distinct from 'number'
             or (button->>'dashboardOrder') !~ '^[1-4]$'
          then raise invalid_parameter_value using message='Invalid Dashboard card setting'; end if;
          dashboard_count:=dashboard_count+1;
          if dashboard_count>4 or (button->>'dashboardOrder')::integer=any(dashboard_positions)
          then raise invalid_parameter_value using message='A unit can show up to four uniquely ordered Dashboard buttons'; end if;
          dashboard_positions:=array_append(dashboard_positions,(button->>'dashboardOrder')::integer);
        elsif button ? 'dashboardOrder' then
          raise invalid_parameter_value using message='Dashboard position requires Show on Dashboard';
        end if;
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
  if exists(
    select 1 from toolbox_private.admin_navigation_layout old,
      jsonb_array_elements(old.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where old.unit_id=p_unit_id and b ? 'native' and not (b->>'native'=any(native_keys))
  ) then raise invalid_parameter_value using message='Protected native tool cannot be deleted'; end if;
end;
$function$
;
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
    return jsonb_build_object('revision',coalesce(saved.revision,0),'items',coalesce(saved.items,'[]'),
      'patrols',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'active',p.active) order by lower(p.name),p.id) from public.patrols p where p.unit_id=p_unit_id),'[]'::jsonb))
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
        if button ? 'patrolIds' then
          -- Return only allowed patrol IDs; members with no permitted selected patrol never receive the button destination.
          button:=jsonb_set(button,'{patrolIds}',coalesce((select jsonb_agg(p.id::text order by p.id) from public.patrols p
            where p.unit_id=p_unit_id and button->'patrolIds' ? p.id::text
              and toolbox_private.can_read_meal_patrol(p_unit_id,p.id)),'[]'::jsonb));
          continue when jsonb_array_length(button->'patrolIds')=0;
        end if;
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
$function$
;

