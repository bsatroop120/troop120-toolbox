begin;
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured','native'] end else array[]::text[] end
      || case when 'kind'=any(p_allowed) then array['dashboardOpenBehavior','dashboardShowFilename','dashboardIncludeSubfolders','dashboardExcludedFolders'] else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and p_entry->>'display' in ('page','nav','both')
    ))
    and (not (p_entry ? 'native') or (
      'kind'=any(p_allowed) and p_entry->>'kind'='tool'
      and p_entry->>'native'=p_entry->>'target'
      and p_entry->>'native' in ('annual-calendar','eagles-nest','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','plc-minutes','reports','attendance','quartermaster','committee-minutes','meeting-plans','advancement-planning','themed-modules','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box','packing-lists')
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

create or replace function toolbox_private.validate_admin_layout(p_unit_id uuid,p_items jsonb)
returns void language plpgsql stable security invoker set search_path='' as $$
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
       or (select count(*) from jsonb_array_elements(item->'sections') s where coalesce(s->>'builtin','') !~ '^(packing-(backpacking|truck-camping|day-hikes|summer-camp|uss-yorktown|chuck-box)|resource-[a-f0-9-]{36})$')>25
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
          when 'packing/packing-backpacking' then 'Backpacking'
          when 'packing/packing-truck-camping' then 'Truck Camping'
          when 'packing/packing-day-hikes' then 'Day Hikes'
          when 'packing/packing-summer-camp' then 'Summer Camp'
          when 'packing/packing-uss-yorktown' then 'USS Yorktown'
          when 'packing/packing-chuck-box' then 'Chuck Box'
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
        if (slot like 'resource-%' or slot like 'packing-%') and jsonb_array_length(section->'buttons')<>0 then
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
  if exists(
    select 1 from toolbox_private.admin_navigation_layout old,
      jsonb_array_elements(old.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where old.unit_id=p_unit_id and b ? 'native' and not (b->>'native'=any(native_keys))
  ) then raise invalid_parameter_value using message='Protected native tool cannot be deleted'; end if;
end;
$$;


-- Retire only the old-method lists in the approved unit and categories.
-- Foreign keys clear legacy event links and cascade old checklist progress.
-- Modern resource and navigation destinations (including Frontcountry) are untouched.
update toolbox_private.admin_navigation_layout l
set revision=revision+1,items=(select coalesce(jsonb_agg(jsonb_set(i.value,'{sections}',(
  select coalesce(jsonb_agg(jsonb_set(s.value,'{buttons}',(
    select coalesce(jsonb_agg(b.value order by b.ordinality),'[]'::jsonb)
    from jsonb_array_elements(s.value->'buttons') with ordinality b(value,ordinality)
    where coalesce(b.value->>'native','')<>'patrol-chuck-box' and not (b.value->>'kind'='packing-list' and exists(
      select 1 from public.toolbox_packing_lists p where p.unit_id=l.unit_id and p.id::text=b.value->>'target'))
      and not (coalesce(i.value->>'anchor','')='packing' and b.value->>'kind'='tool' and b.value->>'target'='packing-lists')
  )) order by s.ordinality),'[]'::jsonb)
  from jsonb_array_elements(i.value->'sections') with ordinality s(value,ordinality)
)) order by i.ordinality),'[]'::jsonb)
from jsonb_array_elements(l.items) with ordinality i(value,ordinality))
where l.unit_id in(select id from public.units where slug='troop-120');

delete from public.toolbox_packing_lists where unit_id in(select id from public.units where slug='troop-120')
and category in ('backpacking','truck-camping','day-hikes','summer-camp','uss-yorktown','chuck-box');
delete from public.toolbox_packing_source where unit_id in(select id from public.units where slug='troop-120');

-- Event assignments are independent of navigation placement and visibility.
-- Preserve the selected document and its original role restrictions, not a caller URL.
alter table toolbox_private.event_information add column packing_document jsonb;
create function toolbox_private.event_packing_document_allowed(p_unit_id uuid,p_doc jsonb)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_typeof(p_doc->'audiences')='array' and not exists(
  select 1 from jsonb_array_elements(p_doc->'audiences') a
  where not coalesce(toolbox_private.resource_audience_matches(p_unit_id,array(select jsonb_array_elements_text(a))),false)
 ),false);
$$;
revoke all on function toolbox_private.event_packing_document_allowed(uuid,jsonb) from public,anon,authenticated,service_role;

create function toolbox_private.event_packing_document_catalog(p_unit_id uuid)
returns setof jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',b->>'id','label',b->>'label','kind','google-document','target',b->>'target',
 'structured',coalesce(b->'structured','false'::jsonb),
 'audiences',jsonb_build_array(coalesce(i->'roles','["everyone"]'::jsonb),coalesce(s->'roles','["everyone"]'::jsonb),coalesce(b->'roles','["everyone"]'::jsonb)))
 from toolbox_private.admin_navigation_layout l,
 jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
 where l.unit_id=p_unit_id and i->>'anchor'='packing' and b->>'kind'='google-document'
 and b->>'target' ~ '^https://docs[.]google[.]com/document/(u/[0-9]+/)?d/[A-Za-z0-9_-]{10,200}(/(edit|view|preview|mobilebasic))?/?([?][^#]*)?(#.*)?$'
 and exists(select 1 from jsonb_array_elements(toolbox_private.get_admin_layout(p_unit_id,false)->'items') vi,
 jsonb_array_elements(vi->'sections') vs,jsonb_array_elements(vs->'buttons') vb where vb->>'id'=b->>'id');
$$;
revoke all on function toolbox_private.event_packing_document_catalog(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_toolbox_event_information(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
  'packing_list',case when coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   then (select jsonb_build_object('id',l.id,'title',coalesce(l.display_title,l.title),'category',l.category)
         from public.toolbox_packing_lists l where l.id=r.packing_list_id and l.unit_id=p_unit_id)
   else null end);
end;$$;


create function public.get_toolbox_event_packing_documents(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (public.get_toolbox_event_information(p_unit_id,p_event_key)->>'can_edit')::boolean then raise exception 'Adult leadership access required';end if;
 return coalesce((select jsonb_agg(d-'audiences' order by d->>'label') from toolbox_private.event_packing_document_catalog(p_unit_id) d),'[]'::jsonb);
end;$$;

create function public.save_toolbox_event_information_with_document(p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer,p_packing_list_id uuid,p_show_in_next_event boolean,p_document_id uuid,p_keep_document boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; picked jsonb;
begin
 if p_keep_document is null or (p_keep_document and p_document_id is not null) or (p_document_id is not null and p_packing_list_id is not null) then raise exception 'Invalid packing document';end if;
 perform public.save_toolbox_event_information_with_packing_and_next_event(p_unit_id,p_event_key,p_body_html,p_expected_version,p_packing_list_id,p_show_in_next_event);
 if p_document_id is not null then
  select d into picked from toolbox_private.event_packing_document_catalog(p_unit_id) d where d->>'id'=p_document_id::text;
  if picked is null then raise exception 'Packing list unavailable';end if;
 end if;
 select information_id into rid from toolbox_private.event_information_aliases where unit_id=p_unit_id and event_key=p_event_key;
 if not p_keep_document then update toolbox_private.event_information set packing_document=picked where unit_id=p_unit_id and id=rid;end if;
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;
revoke all on function public.get_toolbox_event_packing_documents(uuid,text),
 public.save_toolbox_event_information_with_document(uuid,text,text,integer,uuid,boolean,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_packing_documents(uuid,text),
 public.save_toolbox_event_information_with_document(uuid,text,text,integer,uuid,boolean,uuid,boolean) to authenticated;
commit;
