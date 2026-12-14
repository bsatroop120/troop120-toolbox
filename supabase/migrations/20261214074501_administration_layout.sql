-- Structural layout references existing unit resource cards. Resource content,
-- uploaded files, checklists and functional permissions retain their own stores.
create table toolbox_private.admin_navigation_layout (
  unit_id uuid primary key references public.units(id) on delete cascade,
  revision integer not null check (revision > 0),
  items jsonb not null check (jsonb_typeof(items)='array')
);

alter table toolbox_private.admin_navigation_layout enable row level security;
revoke all on table toolbox_private.admin_navigation_layout from public,anon,authenticated,service_role;

create function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object' and (p_entry - p_allowed)='{}'
    and jsonb_typeof(p_entry->'label')='string'
    and char_length(p_entry->>'label') between 1 and 80
    and p_entry->>'label'=btrim(p_entry->>'label')
    and p_entry->>'label' !~ '[[:cntrl:]]'
    and jsonb_typeof(p_entry->'hidden')='boolean'
    and p_entry->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',
    false
  );
$$;

create function toolbox_private.admin_layout_roles(p_entry jsonb)
returns text[] language sql immutable security invoker set search_path='' as $$
  select case when jsonb_typeof(p_entry->'roles')='array' then
    array(select jsonb_array_elements_text(p_entry->'roles'))
  else null end;
$$;

create function toolbox_private.validate_admin_layout(p_unit_id uuid,p_items jsonb)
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

create function toolbox_private.admin_layout_resource_visible(p_unit_id uuid,p_target text)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(
    select 1 from public.toolbox_resources r where r.unit_id=p_unit_id and r.id=p_target::uuid
      and not r.hidden and toolbox_private.resource_audience_matches(r.unit_id,r.visible_roles)
      and ((r.custom_section_id is null and toolbox_private.resource_builtin_visible(r.unit_id,r.category))
        or exists(select 1 from public.toolbox_resource_sections s where s.unit_id=r.unit_id and s.id=r.custom_section_id
                    and not s.hidden and toolbox_private.resource_audience_matches(s.unit_id,s.visible_roles)))
  );
$$;

create function toolbox_private.get_admin_layout(p_unit_id uuid,p_edit boolean)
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

create function public.get_toolbox_admin_navigation_layout(p_unit_id uuid,p_edit boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select toolbox_private.get_admin_layout(p_unit_id,p_edit);
$$;

create function toolbox_private.save_admin_layout(p_unit_id uuid,p_expected_revision integer,p_items jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare existing_revision integer; next_revision integer;
begin
  if auth.uid() is null then raise insufficient_privilege using message='Navigation access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  perform toolbox_private.validate_admin_layout(p_unit_id,p_items);
  select revision into existing_revision from toolbox_private.admin_navigation_layout
    where unit_id=p_unit_id for update;
  if p_expected_revision is null or p_expected_revision<>coalesce(existing_revision,0)
  then raise serialization_failure using message='Navigation changed. Reload before saving.'; end if;

  insert into toolbox_private.admin_navigation_layout(unit_id,revision,items)
  values(p_unit_id,p_expected_revision+1,p_items)
  on conflict on constraint admin_navigation_layout_pkey do update set revision=excluded.revision,items=excluded.items
    where admin_navigation_layout.revision=p_expected_revision
  returning revision into next_revision;
  if not found then raise serialization_failure using message='Navigation changed. Reload before saving.'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'administration.navigation_layout_saved','unit',p_unit_id);
  return jsonb_build_object('revision',next_revision,'items',p_items);
end;
$$;

create function public.save_toolbox_admin_navigation_layout(p_unit_id uuid,p_expected_revision integer,p_items jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_admin_layout(p_unit_id,p_expected_revision,p_items);
$$;

revoke all on function
  toolbox_private.admin_layout_entry_valid(jsonb,text[]), toolbox_private.admin_layout_roles(jsonb),
  toolbox_private.validate_admin_layout(uuid,jsonb), toolbox_private.admin_layout_resource_visible(uuid,text),
  toolbox_private.get_admin_layout(uuid,boolean), toolbox_private.save_admin_layout(uuid,integer,jsonb),
  public.get_toolbox_admin_navigation_layout(uuid,boolean),
  public.save_toolbox_admin_navigation_layout(uuid,integer,jsonb)
from public,anon,authenticated,service_role;

grant execute on function
  toolbox_private.get_admin_layout(uuid,boolean), toolbox_private.save_admin_layout(uuid,integer,jsonb),
  public.get_toolbox_admin_navigation_layout(uuid,boolean),
  public.save_toolbox_admin_navigation_layout(uuid,integer,jsonb)
to authenticated;


-- Keep optional areas empty for new units. Existing starter records remain in place.
create or replace function toolbox_private.initialize_resource_starters(p_unit_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare inserted integer; pending integer;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug<>'troop-120') then raise exception 'Starter resources are only for new units';end if;
  if exists(select 1 from toolbox_private.resource_starter_state where unit_id=p_unit_id) then return 0;end if;
  -- Generic onboarding content, independently owned by each unit; no Troop 120 URLs,
  -- private details, document IDs, payment instructions, events or roster data.
  select count(*) into pending from (values
    ('builtin-welcome','Welcome to Scouting'),
    ('builtin-first-campout','Preparing for your first outing')
  ) v(category,title) where not exists(select 1 from public.toolbox_resources r
    where r.unit_id=p_unit_id and r.category=v.category and lower(r.title)=lower(v.title));
  if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)+pending>200 then raise exception 'Resource capacity reached';end if;
  insert into public.toolbox_resources(unit_id,category,title,body,card_type,sort_order)
  select p_unit_id,v.category,v.title,v.body,'written',toolbox_private.next_resource_order(p_unit_id,v.category) from (values
    ('builtin-welcome','Welcome to Scouting','Ask your unit leaders about meeting schedules, youth protection, communication, uniforms and how to get involved. Your unit can customize this guide.'),
    ('builtin-first-campout','Preparing for your first outing','Review the outing details and weather with your leaders. Bring appropriate clothing, water, a light and suitable sleeping equipment for overnight trips. Ask about borrowing gear.')
  ) v(category,title,body) where not exists(select 1 from public.toolbox_resources r
    where r.unit_id=p_unit_id and r.category=v.category and lower(r.title)=lower(v.title));
  get diagnostics inserted=row_count;
  insert into toolbox_private.resource_starter_state(unit_id) values(p_unit_id);
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.starters_initialized','resource',p_unit_id);
  return inserted;
end;$$;
