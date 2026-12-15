-- Extend private layout JSON with audience-filtered sections and protected section attachments.
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display'] end else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and p_entry->>'display' in ('page','nav','both')
    ))
    and (not (p_entry ? 'roles') or jsonb_typeof(p_entry->'roles')='array')
    and (not (p_entry ? 'builtin') or jsonb_typeof(p_entry->'builtin')='string')
    and jsonb_typeof(p_entry->'label')='string'
    and char_length(p_entry->>'label') between 1 and 80
    and p_entry->>'label'=btrim(p_entry->>'label')
    and p_entry->>'label' !~ '[[:cntrl:]]'
    and jsonb_typeof(p_entry->'hidden')='boolean'
    and p_entry->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',
    false
  );
$$;

create or replace function toolbox_private.validate_admin_layout(p_unit_id uuid,p_items jsonb)
returns void language plpgsql stable security invoker set search_path='' as $$
declare item jsonb; section jsonb; button jsonb; kind text; target text; anchor text; slot text; slots text[]; canonical_label text;
        seen text[]:='{}'; anchors text[]:='{}';
        icons constant text[]:=array['home','calendar','image','people','pack','list','award','book','settings','file','video','link','checklist','star'];
        tools constant text[]:=array['annual-calendar','eagles-nest','trip-planner','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','reports','attendance','quartermaster','plc-agendas','plc-minutes','committee-minutes','position-of-responsibility','meeting-plans','themed-modules','packing-lists','welcome','orientation','first-campout'];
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
       or jsonb_array_length(item->'sections')>25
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
          when 'patrols/patrol-tools' then 'Patrol Tools'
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
          when 'dashboard/plc-agenda' then 'PLC Agenda'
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
        if canonical_label is null or slot=any(slots) or section->>'label' is distinct from canonical_label
           or (section->>'hidden')::boolean or section ? 'roles' or section->>'display' is distinct from 'both'
        then raise invalid_parameter_value using message='Invalid protected Section attachment'; end if;
        slots:=array_append(slots,slot);
      end if;
      seen:=array_append(seen,section->>'id');
      for button in select value from jsonb_array_elements(section->'buttons') loop
        if not toolbox_private.admin_layout_entry_valid(button,array['id','label','icon','roles','hidden','kind','target'])
           or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(button))
           or not coalesce(button->>'icon'=any(icons),false)
           or (coalesce(section->>'display','page')<>'both' and coalesce(button->>'display','page')<>coalesce(section->>'display','page'))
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
        if kind='packing-list' and target ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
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
    continue when item->>'anchor'='admin' and not toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
    if (item->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(item)) then
      if item->>'anchor' in ('packing','desk') then suppressed:=suppressed||jsonb_build_array(item->>'anchor'); end if;
      continue;
    end if;
    visible_sections:='[]';
    for section in select value from jsonb_array_elements(item->'sections') loop
      continue when (section->>'hidden')::boolean or (section ? 'roles' and not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(section)));
      visible_buttons:='[]';
      for button in select value from jsonb_array_elements(section->'buttons') loop
        continue when (button->>'hidden')::boolean or not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(button));
        if button->>'kind' in ('resource','uploaded-documents','written','checklist')
           and not toolbox_private.admin_layout_resource_visible(p_unit_id,button->>'target')
        then continue; end if;
        if button->>'kind'='packing-list' and (
          not toolbox_private.can_read_album_archive(p_unit_id)
          or not exists(select 1 from public.toolbox_packing_lists p where p.unit_id=p_unit_id and p.id::text=(button->>'target'))
        ) then continue; end if;
        visible_buttons:=visible_buttons||jsonb_build_array(button-'roles'-'hidden');
      end loop;
      if jsonb_array_length(visible_buttons)>0 then
        visible_sections:=visible_sections||jsonb_build_array((section-'hidden'-'roles')||jsonb_build_object('buttons',visible_buttons));
      end if;
    end loop;
    output:=output||jsonb_build_array((item-'roles'-'hidden')||jsonb_build_object('sections',visible_sections));
  end loop;
  return jsonb_build_object('revision',coalesce(saved.revision,0),'items',output,'suppressed',suppressed);
end;
$$;
