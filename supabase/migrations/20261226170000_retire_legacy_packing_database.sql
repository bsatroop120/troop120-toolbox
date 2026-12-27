begin;
-- Retire the empty imported packing-list backend. Keep event RPC signatures
-- compatible with existing clients; non-null retired list IDs are rejected.
-- A concurrent or previously unnoticed legacy write must abort deployment.
lock table public.toolbox_packing_lists, public.toolbox_packing_source,
  toolbox_private.packing_list_pdfs, public.toolbox_personal_packing_checks,
  toolbox_private.event_information, toolbox_private.admin_navigation_layout
  in access exclusive mode;
do $$
begin
 if exists(select 1 from public.toolbox_packing_lists)
 or exists(select 1 from public.toolbox_packing_source)
 or exists(select 1 from toolbox_private.packing_list_pdfs)
 or exists(select 1 from public.toolbox_personal_packing_checks)
 or exists(select 1 from toolbox_private.event_information where packing_list_id is not null)
 or exists(select 1 from toolbox_private.admin_navigation_layout l,
   jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,
   jsonb_array_elements(s->'buttons') b where b->>'kind'='packing-list')
 then raise exception 'Legacy packing data remains; retirement aborted'; end if;
end $$;

CREATE OR REPLACE FUNCTION public.get_toolbox_event_information(p_unit_id uuid, p_event_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 select * into r from toolbox_private.event_information where unit_id=p_unit_id and id=ids[1];
 return jsonb_build_object(
  'body_html',coalesce(r.body_html,''),'version',coalesce(r.version,0),'updated_at',r.updated_at,
  'can_edit',toolbox_private.event_position_staff(p_unit_id,2),
  'show_in_next_event',r.show_in_next_event,
  'packing_document',case when r.packing_document is not null and toolbox_private.can_read_album_archive(p_unit_id) and toolbox_private.event_packing_document_allowed(p_unit_id,r.packing_document) then r.packing_document-'audiences' else null end,
  'packing_list',null);
end;$function$;

CREATE OR REPLACE FUNCTION public.save_toolbox_event_information_with_packing(p_unit_id uuid, p_event_key text, p_body_html text, p_expected_version integer, p_packing_list_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype; rid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_body_html is null or char_length(p_body_html)>100000 or octet_length(p_body_html)>400000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid event information';end if;
 if p_packing_list_id is not null then raise exception 'Packing list unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 rid:=ids[1];
 if rid is null then
  if p_expected_version<>0 then raise exception 'Event information changed; refresh before saving';end if;
  if (select count(*) from toolbox_private.event_information where unit_id=p_unit_id)>=3000 then raise exception 'Event information capacity reached';end if;
  insert into toolbox_private.event_information(unit_id,body_html,updated_by) values(p_unit_id,p_body_html,auth.uid()) returning id into rid;
 else
  update toolbox_private.event_information set body_html=p_body_html,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where unit_id=p_unit_id and id=rid and version=p_expected_version;
  if not found then raise exception 'Event information changed; refresh before saving';end if;
 end if;
 insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
 select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_information.saved','event_information',rid);
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$function$;

CREATE OR REPLACE FUNCTION toolbox_private.capture_trip_references(p_unit_id uuid, p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with keys as (select g.keys from toolbox_private.trip_details_groups(p_unit_id) g where g.event_key=p_key),
 information as (
  select distinct a.information_id from keys k
  join toolbox_private.event_information_aliases a on a.unit_id=p_unit_id and a.event_key=any(k.keys)
 ), packing as (
  select jsonb_build_object('title',p.title,'roles',p.visible_roles,'section_roles',p.section_roles) as item
  from toolbox_private.resource_event_packing_lists p join information i on i.information_id=p.information_id
  where p.unit_id=p_unit_id
 ), meals as (
  select jsonb_build_object('title',m.patrol_name,'patrol_id',m.patrol_id) as item
  from public.toolbox_meal_plans m where m.unit_id=p_unit_id and exists(
   select 1 from keys k cross join lateral unnest(k.keys) as v(key)
   where m.event_key=case when v.key like 'band:%' then substr(v.key,6) else v.key end)
 )
 select jsonb_strip_nulls(jsonb_build_object(
  'packing_list',(select jsonb_agg(item order by item->>'title') from packing),
  'meal_plan',(select jsonb_agg(item order by item->>'title') from meals)
 ))
$function$;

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
      continue when (section->>'hidden')::boolean or (section ? 'roles' and not toolbox_private.resource_audience_matches(p_unit_id,toolbox_private.admin_layout_roles(section)));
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
      if jsonb_array_length(visible_buttons)>0 or (section ? 'builtin' and section ? 'background') then
        visible_sections:=visible_sections||jsonb_build_array((section-'hidden'-'roles')||jsonb_build_object('buttons',visible_buttons));
      end if;
    end loop;
    output:=output||jsonb_build_array((item-'roles'-'hidden')||jsonb_build_object('sections',visible_sections));
  end loop;
  return jsonb_build_object('revision',coalesce(saved.revision,0),'items',output,'suppressed',suppressed)||case when jsonb_array_length(native_keys)>0 then jsonb_build_object('managedNative',native_keys) else '{}'::jsonb end;
end;
$function$;

CREATE OR REPLACE FUNCTION toolbox_private.validate_admin_layout(p_unit_id uuid, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare item jsonb; section jsonb; button jsonb; kind text; target text; anchor text; slot text; slots text[]; canonical_label text; native_keys text[]:='{}'; dashboard_count integer:=0; dashboard_positions integer[]:='{}';
        seen text[]:='{}'; anchors text[]:='{}';
        icons constant text[]:=array['home','calendar','image','people','pack','list','award','book','settings','file','video','link','checklist','star'];
        tools constant text[]:=array['annual-calendar','eagles-nest','trip-planner','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','reports','attendance','quartermaster','plc-agendas','plc-minutes','committee-minutes','position-of-responsibility','meeting-plans','themed-modules','packing-lists','welcome','orientation','first-campout','advancement-planning','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box'];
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
           or (coalesce(section->>'display','page')<>'both' and coalesce(button->>'display','page')<>coalesce(section->>'display','page'))
           or button->>'id'=any(seen)
           or jsonb_typeof(button->'target') is distinct from 'string'
        then raise invalid_parameter_value using message='Invalid or duplicate Button'; end if;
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
$function$;

drop function public.get_toolbox_packing_pdf(p_unit_id uuid, p_id uuid, p_refreshed_at timestamp with time zone);
drop function public.move_toolbox_packing_list(p_unit_id uuid, p_id uuid, p_expected_version integer, p_category text);
drop function public.remove_toolbox_packing_list(p_unit_id uuid, p_id uuid, p_expected_version integer);
drop function public.rename_toolbox_packing_list(p_unit_id uuid, p_id uuid, p_expected_version integer, p_display_title text);
drop function public.save_toolbox_packing_document(p_unit_id uuid, p_actor_id uuid, p_folder_id text, p_source_id text, p_category text, p_title text, p_body_text text, p_source_modified_at timestamp with time zone, p_expected_version integer, p_pdf_base64 text);
drop function public.save_toolbox_packing_snapshot(p_unit_id uuid, p_actor_id uuid, p_folder_id text, p_source_id text, p_category text, p_title text, p_body_text text, p_source_modified_at timestamp with time zone, p_expected_version integer);
drop function public.set_toolbox_packing_source(p_unit_id uuid, p_folder_id text, p_resource_key text);
alter table toolbox_private.event_information drop column packing_list_id;
drop table public.toolbox_personal_packing_checks;
drop table toolbox_private.packing_list_pdfs;
drop table public.toolbox_packing_lists;
drop table public.toolbox_packing_source;
commit;
