-- PR #204: forward-only resource management foundation.
-- Generated with pinned Supabase CLI; candidate passed isolated authorization tests.
-- Deploy only through the reviewed manifest after all bundled release gates pass.
-- Resource records, category keys, links and section IDs remain unchanged.
-- This slice covers custom section portability, ordering, and saved-resource visibility.
-- Built-in overrides, typed cards, copy metadata and packing snapshots are separate gates.

alter table public.toolbox_resource_sections
  drop constraint toolbox_resource_sections_area_check,
  add constraint toolbox_resource_sections_area_check
    check (area in ('advancement','troop-desk','new-scouts-parents','packing-lists','plc-leadership')),
  add column sort_order integer not null default 0 check (sort_order >= 0),
  add column version integer not null default 1 check (version > 0);

with ranked as (
  select id, unit_id, row_number() over(partition by unit_id,area order by title,id)-1 as position
  from public.toolbox_resource_sections
)
update public.toolbox_resource_sections s
set sort_order=ranked.position::integer
from ranked where s.unit_id=ranked.unit_id and s.id=ranked.id;

create index toolbox_resource_sections_order_idx on public.toolbox_resource_sections(unit_id,area,sort_order,id);

-- Shared validation for both creating and renaming custom sections.
create function toolbox_private.validate_resource_section_title(p_area text,p_title text)
returns void language plpgsql immutable security invoker set search_path='' as $$
declare t text:=lower(btrim(p_title));
begin
  if p_area is null or p_area not in ('advancement','troop-desk','new-scouts-parents','packing-lists','plc-leadership')
     or p_title is null or char_length(btrim(p_title)) not between 1 and 80
     or p_title ~ '[[:cntrl:]]' or btrim(p_title) !~ '[^[:space:]]'
  then raise exception 'Invalid resource section'; end if;
  if (p_area='advancement' and t in ('playbook','rank','rank advancement','merit badges','my advancement'))
    or (p_area='troop-desk' and t in ('troop desk','troop information','planning & preparation','troop services','camping gear','trail to eagle','annual calendar','eagles nest','troop bylaws','electronic use policy','trip planner','venmo','troop certificate builder'))
    or (p_area='new-scouts-parents' and t in ('welcome','parent & scout handbook','orientation slideshow','first campout gear'))
    or (p_area='packing-lists' and t in ('backpacking','truck camping','day hikes','summer camp','uss yorktown','chuck box'))
    or (p_area='plc-leadership' and t in ('patrol leaders'' council','patrol leaders’ council','troop operations','program planning','plc agendas','plc minutes','reports','attendance','quartermaster','troop committee minutes','position of responsibility','meeting plans','themed modules'))
  then raise exception 'Built-in section name'; end if;
end;$$;
revoke all on function toolbox_private.validate_resource_section_title(text,text) from public,anon,authenticated,service_role;

-- Reuse the existing database-side unit permission lock; removing the slug
-- condition does not replace or relax this check. The foreign key on
-- (unit_id,custom_section_id) continues to reject cross-unit card placement.
create or replace function public.add_toolbox_resource_section(p_unit_id uuid,p_area text,p_title text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_resource_sections%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if (select count(*) from public.toolbox_resource_sections where unit_id=p_unit_id)>=30 then raise exception 'Section capacity reached';end if;
  perform toolbox_private.validate_resource_section_title(p_area,p_title);
  if exists(select 1 from toolbox_private.resource_builtin_overrides o join toolbox_private.resource_builtin_catalog() c on c.section_key=o.section_key
    where o.unit_id=p_unit_id and c.area=p_area and lower(o.title)=lower(btrim(p_title))) then raise exception 'Built-in section name';end if;
  insert into public.toolbox_resource_sections(unit_id,area,title,sort_order)
    values(p_unit_id,p_area,btrim(p_title),coalesce((select max(sort_order)+1 from public.toolbox_resource_sections where unit_id=p_unit_id and area=p_area),0)) returning * into result;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.section_created','resource',result.id);
  return to_jsonb(result);
end;$$;

create or replace function public.remove_toolbox_resource_section(p_unit_id uuid,p_section_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if exists(select 1 from public.toolbox_resources where unit_id=p_unit_id and custom_section_id=p_section_id) then
    raise exception 'Move or remove resources before removing this section';end if;
  delete from public.toolbox_resource_sections where unit_id=p_unit_id and id=p_section_id;
  if not found then raise exception 'Section not found';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.section_removed','resource',p_section_id);
  return true;
end;$$;

-- Delegate: 20261128003000_resource_management.sql / resources
create or replace function public.remove_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  delete from public.toolbox_resources where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
  if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.removed','resource',p_resource_id);
  return true;
end;
$$;

-- New functions use a private privileged implementation with a public invoker
-- wrapper. The private schema must remain outside the exposed Data API schemas.
create function toolbox_private.rename_resource_section(p_unit_id uuid,p_section_id uuid,p_expected_version integer,p_title text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_resource_sections%rowtype; v_area text;
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  select area into v_area from public.toolbox_resource_sections
    where unit_id=p_unit_id and id=p_section_id and version=p_expected_version;
  if not found then raise exception 'Section changed or unavailable; refresh before saving'; end if;
  perform toolbox_private.validate_resource_section_title(v_area,p_title);
  if exists(select 1 from toolbox_private.resource_builtin_overrides o join toolbox_private.resource_builtin_catalog() c on c.section_key=o.section_key
    where o.unit_id=p_unit_id and c.area=v_area and lower(o.title)=lower(btrim(p_title))) then raise exception 'Built-in section name';end if;
  update public.toolbox_resource_sections set title=btrim(p_title),version=version+1
    where unit_id=p_unit_id and id=p_section_id and version=p_expected_version
    returning * into result;
  if not found then raise exception 'Section changed or unavailable; refresh before saving'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.section_renamed','resource',p_section_id);
  return to_jsonb(result);
end;$$;

create function public.rename_toolbox_resource_section(p_unit_id uuid,p_section_id uuid,p_expected_version integer,p_title text)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.rename_resource_section(p_unit_id,p_section_id,p_expected_version,p_title);
$$;
revoke all on function toolbox_private.rename_resource_section(uuid,uuid,integer,text),public.rename_toolbox_resource_section(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.rename_resource_section(uuid,uuid,integer,text),public.rename_toolbox_resource_section(uuid,uuid,integer,text) to authenticated;

-- Reorder a whole custom-section area atomically, rejecting stale, incomplete,
-- duplicated or foreign IDs and versions. No client-supplied unit authority.
create function toolbox_private.reorder_resource_sections(p_unit_id uuid,p_area text,p_order uuid[],p_versions integer[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer:=cardinality(p_order); affected integer; result jsonb;
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_area is null or p_area not in ('advancement','troop-desk','new-scouts-parents','packing-lists','plc-leadership')
     or n is null or n not between 1 and 30 or cardinality(p_versions) is distinct from n
     or array_ndims(p_order) is distinct from 1 or array_ndims(p_versions) is distinct from 1
     or (select count(distinct id) from unnest(p_order) x(id))<>n
     or (select count(*) from public.toolbox_resource_sections where unit_id=p_unit_id and area=p_area)<>n
  then raise exception 'Invalid or stale section order'; end if;
  if (select count(*) from unnest(p_order,p_versions) x(id,version)
      join public.toolbox_resource_sections s on s.unit_id=p_unit_id and s.area=p_area and s.id=x.id and s.version=x.version)<>n
  then raise exception 'Invalid or stale section order'; end if;
  update public.toolbox_resource_sections s set sort_order=(x.ord-1)::integer,version=s.version+1
    from unnest(p_order,p_versions) with ordinality x(id,version,ord)
    where s.unit_id=p_unit_id and s.area=p_area and s.id=x.id and s.version=x.version;
  get diagnostics affected=row_count;
  if affected<>n then raise exception 'Invalid or stale section order'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.sections_reordered','resource',p_order[array_lower(p_order,1)]);
  select jsonb_agg(to_jsonb(s) order by sort_order,id) into result
    from public.toolbox_resource_sections s where s.unit_id=p_unit_id and s.area=p_area;
  return result;
end;$$;

create function public.reorder_toolbox_resource_sections(p_unit_id uuid,p_area text,p_order uuid[],p_versions integer[])
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.reorder_resource_sections(p_unit_id,p_area,p_order,p_versions);
$$;
revoke all on function toolbox_private.reorder_resource_sections(uuid,text,uuid[],integer[]),public.reorder_toolbox_resource_sections(uuid,text,uuid[],integer[]) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.reorder_resource_sections(uuid,text,uuid[],integer[]),public.reorder_toolbox_resource_sections(uuid,text,uuid[],integer[]) to authenticated;

-- Required disposable-schema tests before registering this candidate:
-- 1. Existing Troop 120 section/card IDs and categories survive unchanged.
-- 2. Authorized second-unit administrator can add all five custom areas and
--    save/rename/reorder/delete own sections and cards; revoked/disabled
--    permissions, inactive members, parents, Scouts, outsiders cannot mutate.
-- 3. Cross-unit identifiers (including a forged destination section) fail.
-- 4. Protected names cannot be created or renamed; duplicates fail;
--    nonempty deletion fails; stale versions fail without partial changes.
-- 5. Reorder rejects missing, duplicate, null and mixed-unit IDs, invalid
--    versions and partial lists, and rolls back atomically.
-- 6. Verify direct table write grants remain closed, private schema exposure
--    and invoker wrapper permission, audit records, and full migration suite.
-- 7. Do not expose this functionality in production before visibility,
--    template isolation, packing lists, UI and end-to-end gates are complete.


-- Keep legacy content and visibility intact. Everyone means an eligible member,
-- never anonymous. Explicit roles are resolved from live unit assignments.
create function toolbox_private.valid_resource_audience(p_roles text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(array_ndims(p_roles)=1 and cardinality(p_roles) between 1 and 5
    and array_position(p_roles,null) is null
    and p_roles <@ array['everyone','scout','parent','leader','youth-leadership','admin']::text[]
    and ('everyone'<>all(p_roles) or p_roles=array['everyone']::text[])
    and cardinality(p_roles)=(select count(distinct r) from unnest(p_roles) r),false);
$$;
revoke all on function toolbox_private.valid_resource_audience(text[]) from public,anon,authenticated,service_role;

alter table public.toolbox_resource_sections
  add column visible_roles text[] not null default array['everyone']::text[],
  add column hidden boolean not null default false,
  add constraint toolbox_resource_sections_visible_roles_check check(toolbox_private.valid_resource_audience(visible_roles));
alter table public.toolbox_resources
  add column visible_roles text[] not null default array['everyone']::text[],
  add column hidden boolean not null default false,
  add constraint toolbox_resources_visible_roles_check check(toolbox_private.valid_resource_audience(visible_roles));

-- Typed cards and native checklist master items. Existing link/text rows are
-- left intact with NULL card_type, so legacy readers continue to work.
create function toolbox_private.valid_resource_checklist(p_items jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
declare item jsonb; seen text[]:='{}'; item_id text; label text;
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' then return false;end if;
  if jsonb_array_length(p_items)>200 then return false;end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(item)<>'object' or not (item ? 'id' and item ? 'label')
      or (item-'id'-'label')<>'{}'::jsonb
      or jsonb_typeof(item->'id')<>'string' or jsonb_typeof(item->'label')<>'string' then return false;end if;
    item_id:=item->>'id';label:=item->>'label';
    if item_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or item_id=any(seen) or char_length(label) not between 1 and 160 or label<>btrim(label)
       or label ~ '[[:cntrl:]]' or label !~ '[^[:space:]]' then return false;end if;
    seen:=array_append(seen,item_id);
  end loop;
  return true;
end;$$;
revoke all on function toolbox_private.valid_resource_checklist(jsonb) from public,anon,authenticated,service_role;

create function toolbox_private.valid_resource_card(
 p_type text,p_url text,p_body text,p_description text,p_icon text,p_items jsonb
)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_body is null or p_description is null or char_length(p_description)>500
    or p_description ~ '[[:cntrl:]]' or char_length(p_body)>30000
    or (p_icon is not null and p_icon not in ('link','book','document','video','checklist','info','pack'))
    or not toolbox_private.valid_resource_checklist(p_items) then return false;end if;
  if p_type is null then return p_description='' and p_icon is null and p_items='[]'::jsonb;end if;
  if p_type not in ('link','google-doc','written','video','checklist') then return false;end if;
  if p_type='checklist' then return p_url is null and jsonb_array_length(p_items)>0;end if;
  if p_items<>'[]'::jsonb then return false;end if;
  if p_type='written' then return p_url is null and p_body ~ '[^[:space:]]';end if;
  if p_type='google-doc' then
    return coalesce(p_url ~ '^https://docs[.]google[.]com/document/(u/[0-9]+/)?d/[A-Za-z0-9_-]{10,200}(/(edit|view|preview))?/?([?#][^[:space:]]*)?$',false);
  end if;
  return p_url is not null;
end;$$;
revoke all on function toolbox_private.valid_resource_card(text,text,text,text,text,jsonb) from public,anon,authenticated,service_role;

alter table public.toolbox_resources
  add column card_type text,
  add column description text not null default '',
  add column card_icon text,
  add column checklist_items jsonb not null default '[]'::jsonb,
  add column sort_order integer not null default 0 check(sort_order>=0),
  add constraint toolbox_resources_typed_card_check check(
    toolbox_private.valid_resource_card(card_type,url,body,description,card_icon,checklist_items)
  );
with ranked as (
  select id,unit_id,row_number() over(partition by unit_id,category order by title,id)-1 as position
  from public.toolbox_resources
)
update public.toolbox_resources r set sort_order=ranked.position::integer
from ranked where r.unit_id=ranked.unit_id and r.id=ranked.id;
create index toolbox_resources_order_idx on public.toolbox_resources(unit_id,category,sort_order,id);

create function toolbox_private.next_resource_order(p_unit_id uuid,p_category text)
returns integer language sql stable security invoker set search_path='' as $$
  select coalesce(max(sort_order)+1,0) from public.toolbox_resources where unit_id=p_unit_id and category=p_category;
$$;
revoke all on function toolbox_private.next_resource_order(uuid,text) from public,anon,authenticated,service_role;

-- Stable section identifiers are independent of presentation labels. Fixed
-- advancement tools cannot be overridden; Playbook is rename-only.
create function toolbox_private.resource_builtin_catalog()
returns table(section_key text,area text,title text,sort_order integer,mode text)
language sql immutable security invoker set search_path='' as $$
  values
    ('rank','advancement','Rank',0,'fixed'),
    ('merit-badges','advancement','Merit Badges',1,'fixed'),
    ('playbook','advancement','Playbook',2,'rename'),
    ('troop-information','troop-desk','Troop Information',0,'configurable'),
    ('planning-preparation','troop-desk','Planning & Preparation',1,'configurable'),
    ('troop-services','troop-desk','Troop Services',2,'configurable'),
    ('welcome','new-scouts-parents','Welcome',0,'configurable'),
    ('handbook','new-scouts-parents','Parent & Scout Handbook',1,'configurable'),
    ('orientation','new-scouts-parents','Orientation Slideshow',2,'configurable'),
    ('first-campout','new-scouts-parents','First Campout Gear',3,'configurable'),
    ('backpacking','packing-lists','Backpacking',0,'configurable'),
    ('truck-camping','packing-lists','Truck Camping',1,'configurable'),
    ('day-hikes','packing-lists','Day Hikes',2,'configurable'),
    ('summer-camp','packing-lists','Summer Camp',3,'configurable'),
    ('uss-yorktown','packing-lists','USS Yorktown',4,'configurable'),
    ('chuck-box','packing-lists','Chuck Box',5,'configurable'),
    ('plc','plc-leadership','Patrol Leaders’ Council',0,'configurable'),
    ('troop-operations','plc-leadership','Troop Operations',1,'configurable'),
    ('program-planning','plc-leadership','Program Planning',2,'configurable');
$$;
revoke all on function toolbox_private.resource_builtin_catalog() from public,anon,authenticated,service_role;

create function toolbox_private.resource_builtin_key(p_category text)
returns text language sql immutable security invoker set search_path='' as $$
  select k.section_key from (values
    ('electronic-use-policy','troop-information'),
    ('eagle-source','planning-preparation'),
    ('leadership-resources','troop-operations'),
    ('advancement-resources','playbook'),
    ('camping-gear','planning-preparation'),
    ('new-scouts-parents','handbook'),
    ('troop-services','troop-services'),
    ('builtin-welcome','welcome'),
    ('builtin-orientation','orientation'),
    ('builtin-first-campout','first-campout'),
    ('builtin-backpacking','backpacking'),
    ('builtin-truck-camping','truck-camping'),
    ('builtin-day-hikes','day-hikes'),
    ('builtin-summer-camp','summer-camp'),
    ('builtin-uss-yorktown','uss-yorktown'),
    ('builtin-chuck-box','chuck-box'),
    ('builtin-plc','plc'),
    ('builtin-program-planning','program-planning')
  ) k(category,section_key) where k.category=p_category;
$$;
revoke all on function toolbox_private.resource_builtin_key(text) from public,anon,authenticated,service_role;

create table toolbox_private.resource_builtin_overrides(
  unit_id uuid not null references public.units(id) on delete restrict,
  section_key text not null check(section_key in ('playbook','troop-information','planning-preparation','troop-services','welcome','handbook','orientation','first-campout','backpacking','truck-camping','day-hikes','summer-camp','uss-yorktown','chuck-box','plc','troop-operations','program-planning')),
  title text not null check(char_length(title) between 1 and 80 and title=btrim(title) and title !~ '[[:cntrl:]]' and title ~ '[^[:space:]]'),
  visible_roles text[] not null default array['everyone']::text[] check(toolbox_private.valid_resource_audience(visible_roles)),
  hidden boolean not null default false,
  version integer not null default 1 check(version>0),
  primary key(unit_id,section_key),
  constraint resource_builtin_playbook_protected check(section_key<>'playbook' or (not hidden and visible_roles=array['everyone']::text[]))
);
alter table toolbox_private.resource_builtin_overrides enable row level security;
revoke all on toolbox_private.resource_builtin_overrides from public,anon,authenticated,service_role;

-- Keep original categories intact. New non-protected sections accept their
-- own supplemental card category; no category can target Rank/Merit Badges.
alter table public.toolbox_resources drop constraint toolbox_resources_category_check,
  add constraint toolbox_resources_category_check check(
    category in ('electronic-use-policy','eagle-source','leadership-resources','advancement-resources','camping-gear','new-scouts-parents','troop-services','builtin-welcome','builtin-orientation','builtin-first-campout','builtin-backpacking','builtin-truck-camping','builtin-day-hikes','builtin-summer-camp','builtin-uss-yorktown','builtin-chuck-box','builtin-plc','builtin-program-planning')
    or category ~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  );

create table toolbox_private.resource_starter_state(
  unit_id uuid primary key references public.units(id) on delete restrict,
  initialized_at timestamptz not null default clock_timestamp()
);
alter table toolbox_private.resource_starter_state enable row level security;
revoke all on toolbox_private.resource_starter_state from public,anon,authenticated,service_role;

-- A transfer may narrow, but must never widen the original effective audience.
-- Require an unchanged restrictive card OR a destination at least as restrictive
-- as the source section. Do not infer disjointness of roles for multi-role accounts.
create function toolbox_private.require_safe_resource_transfer(
  p_unit_id uuid,p_source text,p_destination text,p_roles text[],p_hidden boolean
)
returns void language plpgsql stable security invoker set search_path='' as $$
declare source_roles text[]:=array['everyone']; destination_roles text[]:=array['everyone'];
  source_hidden boolean:=false; destination_hidden boolean:=false;
begin
  if p_source is null or p_destination is null or p_source=p_destination
    or not toolbox_private.valid_resource_audience(p_roles) or p_hidden is null
  then raise exception 'Invalid resource transfer';end if;
  if p_source like 'custom-%' then
    select visible_roles,hidden into source_roles,source_hidden
      from public.toolbox_resource_sections where unit_id=p_unit_id and 'custom-'||id::text=p_source;
    if not found then raise exception 'Source section unavailable';end if;
  else
    if toolbox_private.resource_builtin_key(p_source) is null then raise exception 'Source section unavailable';end if;
    select coalesce(o.visible_roles,array['everyone']::text[]),coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120'))
      into source_roles,source_hidden
      from toolbox_private.resource_builtin_catalog() c left join toolbox_private.resource_builtin_overrides o
        on o.unit_id=p_unit_id and o.section_key=c.section_key
      where c.section_key=toolbox_private.resource_builtin_key(p_source);
  end if;
  if p_destination like 'custom-%' then
    select visible_roles,hidden into destination_roles,destination_hidden
      from public.toolbox_resource_sections where unit_id=p_unit_id and 'custom-'||id::text=p_destination;
    if not found then raise exception 'Destination section unavailable';end if;
  else
    if toolbox_private.resource_builtin_key(p_destination) is null then raise exception 'Destination section unavailable';end if;
    select coalesce(o.visible_roles,array['everyone']::text[]),coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120'))
      into destination_roles,destination_hidden
      from toolbox_private.resource_builtin_catalog() c left join toolbox_private.resource_builtin_overrides o
        on o.unit_id=p_unit_id and o.section_key=c.section_key
      where c.section_key=toolbox_private.resource_builtin_key(p_destination);
  end if;
  if p_hidden or destination_hidden then return;end if;
  if source_hidden or (
    not ('everyone'=any(source_roles))
    and not (p_roles <@ source_roles)
    and not (destination_roles <@ source_roles)
  ) then raise exception 'Transfer would broaden resource visibility';end if;
end;$$;
revoke all on function toolbox_private.require_safe_resource_transfer(uuid,text,text,text[],boolean) from public,anon,authenticated,service_role;

create function toolbox_private.resource_audience_matches(p_unit_id uuid,p_roles text[])
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(auth.uid() is not null and toolbox_private.valid_resource_audience(p_roles) and (
    ('everyone'=any(p_roles) and (
      toolbox_private.can_read_album_archive(p_unit_id) or toolbox_private.has_unit_admin_access(p_unit_id)
    ))
    or ('admin'=any(p_roles) and toolbox_private.has_unit_admin_access(p_unit_id))
    or exists (
      select 1 from public.member_accounts ma
      join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
      join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
      join auth.users a on a.id=ma.profile_id and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null
      where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
        and not toolbox_private.is_system_profile(p_unit_id,ma.profile_id)
        and (
          (m.member_type='adult' and (
            (ur.role_code='parent' and 'parent'=any(p_roles))
            or (ur.role_code='leader' and 'leader'=any(p_roles))
          ))
          or (m.member_type='youth' and ur.role_code='scout'
            and toolbox_private.scout_account_consent_valid(p_unit_id,m.id)
            and ('scout'=any(p_roles)
              or ('youth-leadership'=any(p_roles) and exists(
                select 1 from toolbox_private.lp_scout_positions(p_unit_id,m.id) sp
                where sp.position_code<>'troop-member'
              ))
            )
          )
        )
    )
  ),false);
$$;
revoke all on function toolbox_private.resource_audience_matches(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.resource_audience_matches(uuid,text[]) to authenticated;

-- Configuration read never confers access to an underlying functional route.
-- Saved-card RLS evaluates the configured section on the server.
create function toolbox_private.resource_builtin_visible(p_unit_id uuid,p_category text)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(auth.uid() is not null and exists(
    select 1 from toolbox_private.resource_builtin_catalog() c
    left join toolbox_private.resource_builtin_overrides o
      on o.unit_id=p_unit_id and o.section_key=c.section_key
    where c.section_key=toolbox_private.resource_builtin_key(p_category)
      and not coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120'))
      and toolbox_private.resource_audience_matches(p_unit_id,coalesce(o.visible_roles,array['everyone']::text[]))
  ),false);
$$;
revoke all on function toolbox_private.resource_builtin_visible(uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.resource_builtin_visible(uuid,text) to authenticated;

create function toolbox_private.get_resource_builtin_sections(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean; legacy boolean; initialized boolean; result jsonb;
begin
  if auth.uid() is null then raise exception 'Resource access required';end if;
  manager:=toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
  if not manager and not toolbox_private.resource_audience_matches(p_unit_id,array['everyone']) then raise exception 'Resource access required';end if;
  select slug='troop-120' into legacy from public.units where id=p_unit_id;
  if not found then raise exception 'Resource access required';end if;
  initialized:=exists(select 1 from toolbox_private.resource_starter_state where unit_id=p_unit_id);
  select jsonb_agg(
    jsonb_build_object('key',c.section_key,'area',c.area,'sort_order',c.sort_order,'mode',c.mode,
      'allowed',not coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')) and toolbox_private.resource_audience_matches(p_unit_id,coalesce(o.visible_roles,array['everyone']::text[])))
    || case when manager or (not coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')) and toolbox_private.resource_audience_matches(p_unit_id,coalesce(o.visible_roles,array['everyone']::text[])))
      then jsonb_build_object('title',coalesce(o.title,c.title)) else '{}'::jsonb end
    || case when manager then jsonb_build_object('visible_roles',coalesce(o.visible_roles,array['everyone']::text[]),'hidden',coalesce(o.hidden,c.section_key='uss-yorktown' and not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')),'version',coalesce(o.version,0)) else '{}'::jsonb end
    order by c.area,c.sort_order) into result
  from toolbox_private.resource_builtin_catalog() c left join toolbox_private.resource_builtin_overrides o
    on o.unit_id=p_unit_id and o.section_key=c.section_key;
  return jsonb_build_object('sections',result,'legacy_unit',legacy,'can_initialize',manager and not legacy and not initialized);
end;$$;
create function public.get_toolbox_resource_builtin_sections(p_unit_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select toolbox_private.get_resource_builtin_sections(p_unit_id);
$$;
revoke all on function toolbox_private.get_resource_builtin_sections(uuid),public.get_toolbox_resource_builtin_sections(uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_resource_builtin_sections(uuid),public.get_toolbox_resource_builtin_sections(uuid) to authenticated;

create function toolbox_private.save_resource_builtin_section(
  p_unit_id uuid,p_section_key text,p_expected_version integer,p_title text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare spec record; result toolbox_private.resource_builtin_overrides%rowtype; original integer;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  select * into spec from toolbox_private.resource_builtin_catalog() c where c.section_key=p_section_key;
  if not found or spec.mode='fixed' then raise exception 'Protected or unknown built-in section';end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 80 or p_title ~ '[[:cntrl:]]'
    or btrim(p_title) !~ '[^[:space:]]' or not toolbox_private.valid_resource_audience(p_visible_roles) or p_hidden is null
  then raise exception 'Invalid built-in section configuration';end if;
  if spec.mode='rename' and (p_hidden or p_visible_roles<>array['everyone']::text[]) then raise exception 'Playbook is rename-only';end if;
  if exists(select 1 from toolbox_private.resource_builtin_catalog() c
    left join toolbox_private.resource_builtin_overrides o on o.unit_id=p_unit_id and o.section_key=c.section_key
    where c.area=spec.area and c.section_key<>p_section_key
      and (lower(c.title)=lower(btrim(p_title)) or lower(o.title)=lower(btrim(p_title))))
    or exists(select 1 from public.toolbox_resource_sections s where s.unit_id=p_unit_id and s.area=spec.area and lower(s.title)=lower(btrim(p_title)))
  then raise exception 'Section title already in use';end if;
  select version into original from toolbox_private.resource_builtin_overrides where unit_id=p_unit_id and section_key=p_section_key;
  if coalesce(original,0) is distinct from p_expected_version then raise exception 'Built-in section changed; refresh before saving';end if;
  insert into toolbox_private.resource_builtin_overrides(unit_id,section_key,title,visible_roles,hidden)
    values(p_unit_id,p_section_key,btrim(p_title),p_visible_roles,p_hidden)
  on conflict(unit_id,section_key) do update set title=excluded.title,visible_roles=excluded.visible_roles,hidden=excluded.hidden,
    version=toolbox_private.resource_builtin_overrides.version+1
  returning * into result;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.builtin_configured','resource',p_unit_id);
  return jsonb_build_object('key',result.section_key,'area',spec.area,'title',result.title,'sort_order',spec.sort_order,'mode',spec.mode,
    'visible_roles',result.visible_roles,'hidden',result.hidden,'version',result.version,'allowed',not result.hidden and toolbox_private.resource_audience_matches(p_unit_id,result.visible_roles));
end;$$;
create function public.save_toolbox_resource_builtin_section(
  p_unit_id uuid,p_section_key text,p_expected_version integer,p_title text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_resource_builtin_section(p_unit_id,p_section_key,p_expected_version,p_title,p_visible_roles,p_hidden);
$$;
revoke all on function toolbox_private.save_resource_builtin_section(uuid,text,integer,text,text[],boolean),public.save_toolbox_resource_builtin_section(uuid,text,integer,text,text[],boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_resource_builtin_section(uuid,text,integer,text,text[],boolean),public.save_toolbox_resource_builtin_section(uuid,text,integer,text,text[],boolean) to authenticated;

-- Starter content is created once by the administrator of the receiving unit.
-- No copying from any unit or source snapshot; removal/editing is permanent.
create function toolbox_private.initialize_resource_starters(p_unit_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare inserted integer; pending integer;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug<>'troop-120') then raise exception 'Starter resources are only for new units';end if;
  if exists(select 1 from toolbox_private.resource_starter_state where unit_id=p_unit_id) then return 0;end if;
  -- Static generic content, independently owned by each unit; no Troop 120 URLs,
  -- private details, document IDs, payment instructions, events or roster data.
  select count(*) into pending from (values
    ('advancement-resources','Plan your advancement'),
    ('builtin-welcome','Welcome to Scouting'),
    ('builtin-first-campout','Preparing for your first outing'),
    ('builtin-plc','Prepare for the PLC'),
    ('builtin-program-planning','Plan your next meeting')
  ) v(category,title) where not exists(select 1 from public.toolbox_resources r
    where r.unit_id=p_unit_id and r.category=v.category and lower(r.title)=lower(v.title));
  if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)+pending>200 then raise exception 'Resource capacity reached';end if;
  insert into public.toolbox_resources(unit_id,category,title,body,card_type,sort_order)
  select p_unit_id,v.category,v.title,v.body,'written',toolbox_private.next_resource_order(p_unit_id,v.category) from (values
    ('advancement-resources','Plan your advancement','Review the current official rank or merit badge requirements with your leader or counselor. Set a goal and plan your next steps.'),
    ('builtin-welcome','Welcome to Scouting','Ask your unit leaders about meeting schedules, youth protection, communication, uniforms and how to get involved. Your unit can customize this guide.'),
    ('builtin-first-campout','Preparing for your first outing','Review the outing details and weather with your leaders. Bring appropriate clothing, water, a light and suitable sleeping equipment for overnight trips. Ask about borrowing gear.'),
    ('builtin-plc','Prepare for the PLC','Review upcoming activities and patrol feedback. Bring questions and ideas, agree on decisions and assign responsibilities.'),
    ('builtin-program-planning','Plan your next meeting','Choose a goal, gather materials, plan an opening, skill activity and closing, and assign youth leaders to each part.')
  ) v(category,title,body) where not exists(select 1 from public.toolbox_resources r
    where r.unit_id=p_unit_id and r.category=v.category and lower(r.title)=lower(v.title));
  get diagnostics inserted=row_count;
  insert into toolbox_private.resource_starter_state(unit_id) values(p_unit_id);
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.starters_initialized','resource',p_unit_id);
  return inserted;
end;$$;
create function public.initialize_toolbox_resource_starters(p_unit_id uuid)
returns integer language sql security invoker set search_path='' as $$
  select toolbox_private.initialize_resource_starters(p_unit_id);
$$;
revoke all on function toolbox_private.initialize_resource_starters(uuid),public.initialize_toolbox_resource_starters(uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.initialize_resource_starters(uuid),public.initialize_toolbox_resource_starters(uuid) to authenticated;

-- Managers may read restricted metadata for administration. For other readers
-- both the card AND its custom section must be visible. Protected built-in
-- routes and other source integrations retain their existing authorization.
alter policy resource_sections_member_read on public.toolbox_resource_sections
  using (
    toolbox_private.can_manage_unit_permission(unit_id,'resources')
    or (not hidden and toolbox_private.resource_audience_matches(unit_id,visible_roles))
  );
alter policy resources_read_member on public.toolbox_resources
  using (
    toolbox_private.can_manage_unit_permission(unit_id,'resources')
    or (not hidden and toolbox_private.resource_audience_matches(unit_id,visible_roles)
      and ((custom_section_id is null and toolbox_private.resource_builtin_visible(unit_id,category))
        or (custom_section_id is not null and exists(
        select 1 from public.toolbox_resource_sections s
        where s.unit_id=toolbox_resources.unit_id and s.id=toolbox_resources.custom_section_id
      ))))
  );

create or replace function public.save_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,p_title text,p_url text,p_body text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_resources%rowtype;
  v_title text:=btrim(p_title);
  v_url text:=nullif(btrim(p_url),'');
  v_body text:=btrim(coalesce(p_body,''));
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_resource_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid resource version';end if;
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body,sort_order)
      values(p_unit_id,p_category,v_title,v_url,v_body,toolbox_private.next_resource_order(p_unit_id,p_category)) returning * into v_row;
  else
    select * into v_row from public.toolbox_resources
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
    if v_row.card_type is not null then raise exception 'Use the typed resource editor';end if;
    if v_row.category is distinct from p_category then
      perform toolbox_private.require_safe_resource_transfer(p_unit_id,v_row.category,p_category,v_row.visible_roles,v_row.hidden);
    end if;
    update public.toolbox_resources set category=p_category,title=v_title,url=v_url,body=v_body,
      sort_order=case when v_row.category is distinct from p_category then toolbox_private.next_resource_order(p_unit_id,p_category) else v_row.sort_order end,
      version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version returning * into v_row;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_resource_id is null then 'resource.created' else 'resource.updated' end,'resource',v_row.id);
  return to_jsonb(v_row);
end;
$$;

-- Atomic create/edit with visibility. A newly restricted record is never
-- committed in an intermediate Everyone state. Legacy edits keep the audience.
create function toolbox_private.save_resource_audience(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,
  p_title text,p_url text,p_body text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; result public.toolbox_resources%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not toolbox_private.valid_resource_audience(p_visible_roles) or p_hidden is null then
    raise exception 'Invalid resource visibility';end if;
  if p_resource_id is not null and exists(
    select 1 from public.toolbox_resources where unit_id=p_unit_id and id=p_resource_id
      and version=p_expected_version and category is distinct from p_category
  ) then raise exception 'Transfer and visibility edits must be separate operations';end if;
  saved:=public.save_toolbox_resource(p_unit_id,p_resource_id,p_expected_version,p_category,p_title,p_url,p_body);
  update public.toolbox_resources set visible_roles=p_visible_roles,hidden=p_hidden
    where unit_id=p_unit_id and id=(saved->>'id')::uuid and version=(saved->>'version')::integer
    returning * into result;
  if not found then raise exception 'Resource changed or unavailable';end if;
  return to_jsonb(result);
end;$$;
create function public.save_toolbox_resource_with_visibility(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,
  p_title text,p_url text,p_body text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_resource_audience(p_unit_id,p_resource_id,p_expected_version,p_category,p_title,p_url,p_body,p_visible_roles,p_hidden);
$$;
revoke all on function toolbox_private.save_resource_audience(uuid,uuid,integer,text,text,text,text,text[],boolean),public.save_toolbox_resource_with_visibility(uuid,uuid,integer,text,text,text,text,text[],boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_resource_audience(uuid,uuid,integer,text,text,text,text,text[],boolean),public.save_toolbox_resource_with_visibility(uuid,uuid,integer,text,text,text,text,text[],boolean) to authenticated;

create function toolbox_private.save_resource_section_audience(
  p_unit_id uuid,p_section_id uuid,p_expected_version integer,p_area text,
  p_title text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved jsonb; result public.toolbox_resource_sections%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not toolbox_private.valid_resource_audience(p_visible_roles) or p_hidden is null then
    raise exception 'Invalid section visibility';end if;
  if p_section_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid section version';end if;
    saved:=public.add_toolbox_resource_section(p_unit_id,p_area,p_title);
  else
    if not exists(select 1 from public.toolbox_resource_sections
       where unit_id=p_unit_id and id=p_section_id and area=p_area and version=p_expected_version) then
      raise exception 'Section changed or unavailable';end if;
    saved:=toolbox_private.rename_resource_section(p_unit_id,p_section_id,p_expected_version,p_title);
  end if;
  update public.toolbox_resource_sections set visible_roles=p_visible_roles,hidden=p_hidden
    where unit_id=p_unit_id and id=(saved->>'id')::uuid and version=(saved->>'version')::integer
    returning * into result;
  if not found then raise exception 'Section changed or unavailable';end if;
  return to_jsonb(result);
end;$$;
create function public.save_toolbox_resource_section_with_visibility(
  p_unit_id uuid,p_section_id uuid,p_expected_version integer,p_area text,
  p_title text,p_visible_roles text[],p_hidden boolean
)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_resource_section_audience(p_unit_id,p_section_id,p_expected_version,p_area,p_title,p_visible_roles,p_hidden);
$$;
revoke all on function toolbox_private.save_resource_section_audience(uuid,uuid,integer,text,text,text[],boolean),public.save_toolbox_resource_section_with_visibility(uuid,uuid,integer,text,text,text[],boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_resource_section_audience(uuid,uuid,integer,text,text,text[],boolean),public.save_toolbox_resource_section_with_visibility(uuid,uuid,integer,text,text,text[],boolean) to authenticated;

-- Transfer reads source content from the database, never from caller-supplied
-- fields. Unit lock serializes writes with section visibility changes.
create function toolbox_private.transfer_resource(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_destination text,p_copy boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare source public.toolbox_resources%rowtype; result public.toolbox_resources%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_copy is null then raise exception 'Invalid resource transfer';end if;
  select * into source from public.toolbox_resources
    where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
  if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  perform toolbox_private.require_safe_resource_transfer(p_unit_id,source.category,p_destination,source.visible_roles,source.hidden);
  if p_copy then
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body,visible_roles,hidden,card_type,description,card_icon,checklist_items,sort_order)
      values(p_unit_id,p_destination,source.title,source.url,source.body,source.visible_roles,source.hidden,source.card_type,source.description,source.card_icon,source.checklist_items,toolbox_private.next_resource_order(p_unit_id,p_destination))
      returning * into result;
  else
    update public.toolbox_resources set category=p_destination,sort_order=toolbox_private.next_resource_order(p_unit_id,p_destination),version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version returning * into result;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_copy then 'resource.copied' else 'resource.moved' end,'resource',result.id);
  return to_jsonb(result);
end;$$;
create function public.transfer_toolbox_resource(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_destination text,p_copy boolean
)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.transfer_resource(p_unit_id,p_resource_id,p_expected_version,p_destination,p_copy);
$$;
revoke all on function toolbox_private.transfer_resource(uuid,uuid,integer,text,boolean),public.transfer_toolbox_resource(uuid,uuid,integer,text,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.transfer_resource(uuid,uuid,integer,text,boolean),public.transfer_toolbox_resource(uuid,uuid,integer,text,boolean) to authenticated;


-- Explicit card save: all content, audience and metadata change atomically.
-- Type changes are permitted, but moves must use the safe transfer RPC.
create function toolbox_private.save_resource_card(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,
  p_title text,p_url text,p_body text,p_visible_roles text[],p_hidden boolean,
  p_card_type text,p_description text,p_card_icon text,p_checklist_items jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_resources%rowtype; v_title text:=btrim(p_title);
  v_url text:=nullif(btrim(p_url),''); v_body text:=btrim(coalesce(p_body,''));
  v_description text:=btrim(coalesce(p_description,'')); v_icon text:=nullif(btrim(p_card_icon),'');
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_card_type is null or not toolbox_private.valid_resource_audience(p_visible_roles) or p_hidden is null
    or not toolbox_private.valid_resource_card(p_card_type,v_url,v_body,v_description,v_icon,p_checklist_items)
  then raise exception 'Invalid resource card';end if;
  if p_card_type='checklist' then
    -- Keep old readers useful without letting them overwrite stable checklist items.
    select string_agg('- '||(item->>'label'),chr(10) order by ord) into v_body
      from jsonb_array_elements(p_checklist_items) with ordinality x(item,ord);
    if char_length(v_body)>30000 then v_body:='Interactive checklist. Open the current resource editor to view all items.';end if;
  end if;
  if p_resource_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid resource version';end if;
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body,visible_roles,hidden,card_type,description,card_icon,checklist_items,sort_order)
      values(p_unit_id,p_category,v_title,v_url,v_body,p_visible_roles,p_hidden,p_card_type,v_description,v_icon,p_checklist_items,toolbox_private.next_resource_order(p_unit_id,p_category))
      returning * into result;
  else
    update public.toolbox_resources set title=v_title,url=v_url,body=v_body,visible_roles=p_visible_roles,hidden=p_hidden,
      card_type=p_card_type,description=v_description,card_icon=v_icon,checklist_items=p_checklist_items,version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and category=p_category and version=p_expected_version returning * into result;
    if not found then raise exception 'Resource changed or unavailable; use Move or refresh';end if;
  end if;
  -- Discard removed checklist items rather than retaining old progress.
  delete from toolbox_private.resource_master_checks c where c.card_id=result.id
    and not exists(select 1 from jsonb_array_elements(result.checklist_items) item where item->>'id'=c.item_id::text);
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_resource_id is null then 'resource.created' else 'resource.updated' end,'resource',result.id);
  return to_jsonb(result);
end;$$;
create function public.save_toolbox_resource_card(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,
  p_title text,p_url text,p_body text,p_visible_roles text[],p_hidden boolean,
  p_card_type text,p_description text,p_card_icon text,p_checklist_items jsonb
)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_resource_card(p_unit_id,p_resource_id,p_expected_version,p_category,p_title,p_url,p_body,p_visible_roles,p_hidden,p_card_type,p_description,p_card_icon,p_checklist_items);
$$;
revoke all on function toolbox_private.save_resource_card(uuid,uuid,integer,text,text,text,text,text[],boolean,text,text,text,jsonb),public.save_toolbox_resource_card(uuid,uuid,integer,text,text,text,text,text[],boolean,text,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_resource_card(uuid,uuid,integer,text,text,text,text,text[],boolean,text,text,text,jsonb),public.save_toolbox_resource_card(uuid,uuid,integer,text,text,text,text,text[],boolean,text,text,text,jsonb) to authenticated;

create function toolbox_private.reorder_resource_cards(p_unit_id uuid,p_category text,p_order uuid[],p_versions integer[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer:=cardinality(p_order); affected integer; result jsonb;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_category is null or n is null or n not between 1 and 200
    or cardinality(p_versions) is distinct from n
    or array_ndims(p_order) is distinct from 1 or array_ndims(p_versions) is distinct from 1
    or (select count(distinct id) from unnest(p_order) x(id))<>n
    or (select count(*) from public.toolbox_resources where unit_id=p_unit_id and category=p_category)<>n
    or (select count(*) from unnest(p_order,p_versions) x(id,version)
      join public.toolbox_resources r on r.unit_id=p_unit_id and r.category=p_category and r.id=x.id and r.version=x.version)<>n
  then raise exception 'Invalid or stale resource order';end if;
  update public.toolbox_resources r set sort_order=(x.ord-1)::integer,version=r.version+1,updated_at=clock_timestamp()
    from unnest(p_order,p_versions) with ordinality x(id,version,ord)
    where r.unit_id=p_unit_id and r.category=p_category and r.id=x.id and r.version=x.version;
  get diagnostics affected=row_count;
  if affected<>n then raise exception 'Invalid or stale resource order';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.cards_reordered','resource',p_order[array_lower(p_order,1)]);
  select jsonb_agg(to_jsonb(r) order by sort_order,id) into result
    from public.toolbox_resources r where r.unit_id=p_unit_id and r.category=p_category;
  return result;
end;$$;
create function public.reorder_toolbox_resource_cards(p_unit_id uuid,p_category text,p_order uuid[],p_versions integer[])
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.reorder_resource_cards(p_unit_id,p_category,p_order,p_versions);
$$;
revoke all on function toolbox_private.reorder_resource_cards(uuid,text,uuid[],integer[]),public.reorder_toolbox_resource_cards(uuid,text,uuid[],integer[]) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.reorder_resource_cards(uuid,text,uuid[],integer[]),public.reorder_toolbox_resource_cards(uuid,text,uuid[],integer[]) to authenticated;


-- Native master progress is private per verified account. A manager can
-- administer templates but cannot read another member's personal checks.
create table toolbox_private.resource_master_checks(
  card_id uuid not null references public.toolbox_resources(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  item_id uuid not null,
  primary key(card_id,profile_id,item_id)
);
alter table toolbox_private.resource_master_checks enable row level security;
revoke all on toolbox_private.resource_master_checks from public,anon,authenticated,service_role;

create function toolbox_private.resource_verified_reader(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(auth.uid() is not null and exists(
    select 1 from public.member_accounts ma
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
    join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
    join auth.users a on a.id=ma.profile_id and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null
    where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
      and not toolbox_private.is_system_profile(p_unit_id,ma.profile_id)
      and ((m.member_type='adult' and ur.role_code in ('admin','unit_admin','leader','parent'))
        or (m.member_type='youth' and ur.role_code='scout' and toolbox_private.scout_account_consent_valid(p_unit_id,m.id)))
  ),false);
$$;
revoke all on function toolbox_private.resource_verified_reader(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.require_resource_checklist(p_unit_id uuid,p_card_id uuid)
returns public.toolbox_resources language plpgsql stable security definer set search_path='' as $$
declare r public.toolbox_resources%rowtype;
begin
  if not toolbox_private.resource_verified_reader(p_unit_id) then raise exception 'Verified membership required';end if;
  select * into r from public.toolbox_resources where unit_id=p_unit_id and id=p_card_id and card_type='checklist';
  if not found or r.hidden or not toolbox_private.resource_audience_matches(p_unit_id,r.visible_roles)
    or (r.custom_section_id is null and not toolbox_private.resource_builtin_visible(p_unit_id,r.category))
    or (r.custom_section_id is not null and not exists(
      select 1 from public.toolbox_resource_sections s where s.unit_id=p_unit_id and s.id=r.custom_section_id
        and not s.hidden and toolbox_private.resource_audience_matches(p_unit_id,s.visible_roles)))
  then raise exception 'Checklist unavailable';end if;
  return r;
end;$$;
revoke all on function toolbox_private.require_resource_checklist(uuid,uuid) from public,anon,authenticated,service_role;

create function toolbox_private.get_resource_master_checks(p_unit_id uuid,p_card_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.toolbox_resources%rowtype; result jsonb;
begin
  r:=toolbox_private.require_resource_checklist(p_unit_id,p_card_id);
  select coalesce(jsonb_agg(c.item_id order by c.item_id),'[]'::jsonb) into result
    from toolbox_private.resource_master_checks c where c.card_id=r.id and c.profile_id=auth.uid()
      and exists(select 1 from jsonb_array_elements(r.checklist_items) item where item->>'id'=c.item_id::text);
  return result;
end;$$;
create function public.get_toolbox_resource_master_checks(p_unit_id uuid,p_card_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select toolbox_private.get_resource_master_checks(p_unit_id,p_card_id);
$$;
revoke all on function toolbox_private.get_resource_master_checks(uuid,uuid),public.get_toolbox_resource_master_checks(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_resource_master_checks(uuid,uuid),public.get_toolbox_resource_master_checks(uuid,uuid) to authenticated;

create function toolbox_private.set_resource_master_check(p_unit_id uuid,p_card_id uuid,p_item_id uuid,p_checked boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_resources%rowtype;
begin
  if not toolbox_private.resource_verified_reader(p_unit_id) then raise exception 'Verified membership required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  r:=toolbox_private.require_resource_checklist(p_unit_id,p_card_id);
  if p_checked is null or (p_item_id is null and p_checked) or (p_item_id is not null and not exists(
    select 1 from jsonb_array_elements(r.checklist_items) item where item->>'id'=p_item_id::text
  )) then raise exception 'Checklist item unavailable';end if;
  delete from toolbox_private.resource_master_checks c where c.card_id=r.id and c.profile_id=auth.uid()
    and not exists(select 1 from jsonb_array_elements(r.checklist_items) item where item->>'id'=c.item_id::text);
  if p_item_id is null then
    delete from toolbox_private.resource_master_checks where card_id=r.id and profile_id=auth.uid();
  elsif p_checked then
    insert into toolbox_private.resource_master_checks(card_id,profile_id,item_id) values(r.id,auth.uid(),p_item_id) on conflict do nothing;
  else
    delete from toolbox_private.resource_master_checks where card_id=r.id and profile_id=auth.uid() and item_id=p_item_id;
  end if;
  return toolbox_private.get_resource_master_checks(p_unit_id,p_card_id);
end;$$;
create function public.set_toolbox_resource_master_check(p_unit_id uuid,p_card_id uuid,p_item_id uuid,p_checked boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.set_resource_master_check(p_unit_id,p_card_id,p_item_id,p_checked);
$$;
revoke all on function toolbox_private.set_resource_master_check(uuid,uuid,uuid,boolean),public.set_toolbox_resource_master_check(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.set_resource_master_check(uuid,uuid,uuid,boolean),public.set_toolbox_resource_master_check(uuid,uuid,uuid,boolean) to authenticated;

-- Event snapshots and shared Scout/family progress use separate authorization and expiry.


-- Event packing snapshots are independent of the resource master and of the
-- legacy single Google packing-list association. No progress archive exists.
create table toolbox_private.resource_event_packing_sessions(
  unit_id uuid not null,
  information_id uuid primary key,
  expires_at timestamptz not null,
  unique(unit_id,information_id),
  foreign key(unit_id,information_id) references toolbox_private.event_information(unit_id,id) on delete cascade
);
create table toolbox_private.resource_event_packing_lists(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null,
  information_id uuid not null,
  source_card_id uuid not null,
  title text not null check(char_length(btrim(title)) between 1 and 160 and title=btrim(title) and title !~ '[[:cntrl:]]'),
  description text not null default '' check(char_length(description)<=500 and description !~ '[[:cntrl:]]'),
  checklist_items jsonb not null check(toolbox_private.valid_resource_checklist(checklist_items) and jsonb_array_length(checklist_items)>0),
  visible_roles text[] not null check(toolbox_private.valid_resource_audience(visible_roles)),
  section_roles text[] not null check(toolbox_private.valid_resource_audience(section_roles)),
  sort_order integer not null default 0 check(sort_order>=0),
  version integer not null default 1 check(version>0),
  unique(information_id,source_card_id),
  foreign key(unit_id,information_id) references toolbox_private.resource_event_packing_sessions(unit_id,information_id) on delete cascade
);
create table toolbox_private.resource_event_packing_checks(
  list_id uuid not null references toolbox_private.resource_event_packing_lists(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  item_id uuid not null,
  primary key(list_id,member_id,item_id)
);
create index resource_event_packing_sessions_expiry_idx on toolbox_private.resource_event_packing_sessions(expires_at);
alter table toolbox_private.resource_event_packing_sessions enable row level security;
alter table toolbox_private.resource_event_packing_lists enable row level security;
alter table toolbox_private.resource_event_packing_checks enable row level security;
revoke all on toolbox_private.resource_event_packing_sessions,toolbox_private.resource_event_packing_lists,toolbox_private.resource_event_packing_checks from public,anon,authenticated,service_role;

-- Calendar parsers use Eastern wall time for date-only events. ICS DTEND is
-- exclusive for all-day events, but a timed event's end date is inclusive.
create function toolbox_private.resource_event_packing_cutoff(p_start timestamptz,p_end timestamptz,p_all_day boolean)
returns timestamptz language sql immutable strict security invoker set search_path='' as $$
  select (((case when p_all_day and p_end>p_start then p_end-interval '1 microsecond' else p_end end)
    at time zone 'America/New_York')::date+1)::timestamp at time zone 'America/New_York';
$$;
revoke all on function toolbox_private.resource_event_packing_cutoff(timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;

-- Authorization and identity are derived from the existing event model.
-- This helper is only callable from private server routines. Every public
-- mutation serializes on the unit row, and never accepts a caller-supplied
-- cutoff, role list, unit identity, event alias list, or copied master body.
create function toolbox_private.resource_event_packing_context(p_unit_id uuid,p_event_key text,p_create boolean)
returns table(information_id uuid,expires_at timestamptz,can_manage boolean)
language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; rid uuid; cutoff timestamptz; staff boolean; all_day boolean;
begin
  if not toolbox_private.resource_verified_reader(p_unit_id)
    or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false)
    or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false)
  then raise exception 'Event packing unavailable';end if;
  staff:=toolbox_private.has_staff_access(p_unit_id,false);
  if p_create then
    if not staff then raise exception 'Adult leadership access required';end if;
    perform 1 from public.units where id=p_unit_id for no key update;
    if not found or not toolbox_private.resource_verified_reader(p_unit_id)
      or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false)
      or not toolbox_private.has_staff_access(p_unit_id,false)
      or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false)
    then raise exception 'Adult leadership access required';end if;
  end if;
  select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
  if not found then raise exception 'Calendar event unavailable';end if;
  select (c.signature->>3)::boolean into strict all_day
    from toolbox_private.rsvp_catalog(p_unit_id) c where c.event_key=p_event_key;
  cutoff:=toolbox_private.resource_event_packing_cutoff(g.starts_at,g.ends_at,all_day);
  if cutoff is null or clock_timestamp()>=cutoff then raise exception 'Event packing has ended';end if;
  select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a
    where a.unit_id=p_unit_id and a.event_key=any(g.keys);
  if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
  rid:=ids[1];
  if p_create then
    if rid is null then
      insert into toolbox_private.event_information(unit_id,updated_by) values(p_unit_id,auth.uid()) returning id into rid;
    end if;
    insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
      select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
    if exists(select 1 from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys) and a.information_id<>rid)
    then raise exception 'Conflicting event information records';end if;
    -- A prior expired session may have been retained as event information,
    -- but its checks must never be resurrected by rescheduling.
    perform 1 from toolbox_private.resource_event_packing_sessions s where s.unit_id=p_unit_id and s.information_id=rid for update;
    delete from toolbox_private.resource_event_packing_checks c using toolbox_private.resource_event_packing_lists l,toolbox_private.resource_event_packing_sessions s
      where c.list_id=l.id and l.information_id=s.information_id and s.unit_id=p_unit_id and s.information_id=rid and s.expires_at<=clock_timestamp();
    insert into toolbox_private.resource_event_packing_sessions(unit_id,information_id,expires_at)
      values(p_unit_id,rid,cutoff) on conflict on constraint resource_event_packing_sessions_pkey
      do update set expires_at=excluded.expires_at;
  end if;
  return query select rid,cutoff,staff;
end;$$;
revoke all on function toolbox_private.resource_event_packing_context(uuid,text,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.resource_event_packing_list_visible(p_unit_id uuid,p_roles text[],p_section_roles text[])
returns boolean language sql stable security definer set search_path='' as $$
  select toolbox_private.resource_audience_matches(p_unit_id,p_roles)
     and toolbox_private.resource_audience_matches(p_unit_id,p_section_roles);
$$;
revoke all on function toolbox_private.resource_event_packing_list_visible(uuid,text[],text[]) from public,anon,authenticated,service_role;

-- Only the linked verified actor or their actual parent/guardian relationship
-- can access progress for a member. A leadership role alone never qualifies.
create function toolbox_private.resource_event_packing_subject_allowed(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select toolbox_private.resource_verified_reader(p_unit_id)
     and coalesce(toolbox_private.rsvp_personal(p_unit_id,p_member_id),false);
$$;
revoke all on function toolbox_private.resource_event_packing_subject_allowed(uuid,uuid) from public,anon,authenticated,service_role;

create function toolbox_private.get_event_resource_packing(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; lists jsonb; subjects jsonb; masters jsonb:='[]'::jsonb;
begin
  select * into strict ctx from toolbox_private.resource_event_packing_context(p_unit_id,p_event_key,false);
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'title',l.title,'description',l.description,'checklist_items',l.checklist_items,'version',l.version) order by l.sort_order,l.id),'[]'::jsonb)
    into lists from toolbox_private.resource_event_packing_lists l
    where l.unit_id=p_unit_id and l.information_id=ctx.information_id
      and toolbox_private.resource_event_packing_list_visible(p_unit_id,l.visible_roles,l.section_roles);
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'member_type',m.member_type,
      'self',exists(select 1 from public.member_accounts ma where ma.unit_id=p_unit_id and ma.profile_id=auth.uid() and ma.member_id=m.id))
      order by m.member_type desc,m.display_name,m.id),'[]'::jsonb)
    into subjects from public.members m where m.unit_id=p_unit_id and m.active
      and toolbox_private.resource_event_packing_subject_allowed(p_unit_id,m.id);
  if ctx.can_manage then
    select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'version',r.version) order by r.title,r.id),'[]'::jsonb)
      into masters from public.toolbox_resources r
      left join public.toolbox_resource_sections s on s.unit_id=r.unit_id and s.id=r.custom_section_id
      left join toolbox_private.resource_builtin_catalog() b on b.section_key=toolbox_private.resource_builtin_key(r.category)
      where r.unit_id=p_unit_id and r.card_type='checklist' and not r.hidden
        and toolbox_private.resource_audience_matches(p_unit_id,r.visible_roles)
        and ((s.area='packing-lists' and not s.hidden and toolbox_private.resource_audience_matches(p_unit_id,s.visible_roles))
          or (r.custom_section_id is null and b.area='packing-lists' and toolbox_private.resource_builtin_visible(p_unit_id,r.category)))
        and not exists(select 1 from toolbox_private.resource_event_packing_lists l where l.information_id=ctx.information_id and l.source_card_id=r.id);
  end if;
  return jsonb_build_object('lists',lists,'subjects',subjects,'masters',masters,'can_manage',ctx.can_manage,'expires_at',ctx.expires_at);
end;$$;
create function public.get_toolbox_event_resource_packing(p_unit_id uuid,p_event_key text)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.get_event_resource_packing(p_unit_id,p_event_key);
$$;
revoke all on function toolbox_private.get_event_resource_packing(uuid,text),public.get_toolbox_event_resource_packing(uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_event_resource_packing(uuid,text),public.get_toolbox_event_resource_packing(uuid,text) to authenticated;

create function toolbox_private.attach_event_resource_packing(p_unit_id uuid,p_event_key text,p_card_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; r public.toolbox_resources%rowtype; roles text[]; n integer;
begin
  select * into strict ctx from toolbox_private.resource_event_packing_context(p_unit_id,p_event_key,true);
  r:=toolbox_private.require_resource_checklist(p_unit_id,p_card_id);
  if r.version is distinct from p_expected_version then raise exception 'Packing master changed; refresh before attaching';end if;
  if r.custom_section_id is not null then
    select s.visible_roles into roles from public.toolbox_resource_sections s where s.unit_id=p_unit_id and s.id=r.custom_section_id and s.area='packing-lists';
  else
    select coalesce(o.visible_roles,array['everyone']::text[]) into roles
      from toolbox_private.resource_builtin_catalog() b left join toolbox_private.resource_builtin_overrides o on o.unit_id=p_unit_id and o.section_key=b.section_key
      where b.area='packing-lists' and b.section_key=toolbox_private.resource_builtin_key(r.category);
  end if;
  if roles is null then raise exception 'Choose a Packing Lists master';end if;
  select count(*) into n from toolbox_private.resource_event_packing_lists l where l.information_id=ctx.information_id;
  if n>=12 then raise exception 'Event packing list limit reached';end if;
  if exists(select 1 from toolbox_private.resource_event_packing_lists l where l.information_id=ctx.information_id and l.source_card_id=r.id)
  then raise exception 'Packing list already attached';end if;
  insert into toolbox_private.resource_event_packing_lists(unit_id,information_id,source_card_id,title,description,checklist_items,visible_roles,section_roles,sort_order)
    values(p_unit_id,ctx.information_id,r.id,r.title,r.description,r.checklist_items,r.visible_roles,roles,
      coalesce((select max(l.sort_order)+1 from toolbox_private.resource_event_packing_lists l where l.information_id=ctx.information_id),0));
  return toolbox_private.get_event_resource_packing(p_unit_id,p_event_key);
end;$$;
create function public.attach_toolbox_event_resource_packing(p_unit_id uuid,p_event_key text,p_card_id uuid,p_expected_version integer)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.attach_event_resource_packing(p_unit_id,p_event_key,p_card_id,p_expected_version);
$$;
revoke all on function toolbox_private.attach_event_resource_packing(uuid,text,uuid,integer),public.attach_toolbox_event_resource_packing(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.attach_event_resource_packing(uuid,text,uuid,integer),public.attach_toolbox_event_resource_packing(uuid,text,uuid,integer) to authenticated;

create function toolbox_private.require_event_resource_packing_list(p_unit_id uuid,p_information_id uuid,p_list_id uuid)
returns toolbox_private.resource_event_packing_lists language plpgsql stable security definer set search_path='' as $$
declare l toolbox_private.resource_event_packing_lists%rowtype;
begin
  select * into l from toolbox_private.resource_event_packing_lists x where x.unit_id=p_unit_id and x.information_id=p_information_id and x.id=p_list_id;
  if not found or not toolbox_private.resource_event_packing_list_visible(p_unit_id,l.visible_roles,l.section_roles) then raise exception 'Event packing list unavailable';end if;
  return l;
end;$$;
revoke all on function toolbox_private.require_event_resource_packing_list(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function toolbox_private.save_event_resource_packing_copy(p_unit_id uuid,p_event_key text,p_list_id uuid,p_expected_version integer,p_title text,p_description text,p_items jsonb,p_remove boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; l toolbox_private.resource_event_packing_lists%rowtype;
begin
  select * into strict ctx from toolbox_private.resource_event_packing_context(p_unit_id,p_event_key,true);
  l:=toolbox_private.require_event_resource_packing_list(p_unit_id,ctx.information_id,p_list_id);
  if l.version is distinct from p_expected_version or p_remove is null then raise exception 'Event packing list changed; refresh';end if;
  if p_remove then
    delete from toolbox_private.resource_event_packing_lists x where x.id=l.id;
  else
    if p_title is null or p_description is null or char_length(btrim(p_title)) not between 1 and 160 or p_title ~ '[[:cntrl:]]'
      or char_length(p_description)>500 or p_description ~ '[[:cntrl:]]'
      or not toolbox_private.valid_resource_checklist(p_items) or jsonb_array_length(p_items)=0
    then raise exception 'Invalid event packing list';end if;
    update toolbox_private.resource_event_packing_lists x set title=btrim(p_title),description=p_description,checklist_items=p_items,version=x.version+1 where x.id=l.id;
    delete from toolbox_private.resource_event_packing_checks c where c.list_id=l.id
      and not exists(select 1 from jsonb_array_elements(p_items) i where i->>'id'=c.item_id::text);
  end if;
  return toolbox_private.get_event_resource_packing(p_unit_id,p_event_key);
end;$$;
create function public.save_toolbox_event_resource_packing_copy(p_unit_id uuid,p_event_key text,p_list_id uuid,p_expected_version integer,p_title text,p_description text,p_items jsonb,p_remove boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_event_resource_packing_copy(p_unit_id,p_event_key,p_list_id,p_expected_version,p_title,p_description,p_items,p_remove);
$$;
revoke all on function toolbox_private.save_event_resource_packing_copy(uuid,text,uuid,integer,text,text,jsonb,boolean),public.save_toolbox_event_resource_packing_copy(uuid,text,uuid,integer,text,text,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_event_resource_packing_copy(uuid,text,uuid,integer,text,text,jsonb,boolean),public.save_toolbox_event_resource_packing_copy(uuid,text,uuid,integer,text,text,jsonb,boolean) to authenticated;

create function toolbox_private.get_event_resource_packing_checks(p_unit_id uuid,p_event_key text,p_list_id uuid,p_member_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; l toolbox_private.resource_event_packing_lists%rowtype; result jsonb;
begin
  if not toolbox_private.resource_event_packing_subject_allowed(p_unit_id,p_member_id) then raise exception 'Member packing progress unavailable';end if;
  select * into strict ctx from toolbox_private.resource_event_packing_context(p_unit_id,p_event_key,false);
  l:=toolbox_private.require_event_resource_packing_list(p_unit_id,ctx.information_id,p_list_id);
  -- Even if cleanup has not run, no expired check is returned.
  select coalesce(jsonb_agg(c.item_id order by c.item_id),'[]'::jsonb) into result
    from toolbox_private.resource_event_packing_checks c join toolbox_private.resource_event_packing_sessions s on s.information_id=l.information_id
    where c.list_id=l.id and c.member_id=p_member_id and s.expires_at>clock_timestamp() and ctx.expires_at>clock_timestamp()
      and exists(select 1 from jsonb_array_elements(l.checklist_items) i where i->>'id'=c.item_id::text);
  return result;
end;$$;
create function public.get_toolbox_event_resource_packing_checks(p_unit_id uuid,p_event_key text,p_list_id uuid,p_member_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.get_event_resource_packing_checks(p_unit_id,p_event_key,p_list_id,p_member_id);
$$;
revoke all on function toolbox_private.get_event_resource_packing_checks(uuid,text,uuid,uuid),public.get_toolbox_event_resource_packing_checks(uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_event_resource_packing_checks(uuid,text,uuid,uuid),public.get_toolbox_event_resource_packing_checks(uuid,text,uuid,uuid) to authenticated;

create function toolbox_private.set_event_resource_packing_check(p_unit_id uuid,p_event_key text,p_list_id uuid,p_member_id uuid,p_expected_version integer,p_item_id uuid,p_checked boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ctx record; l toolbox_private.resource_event_packing_lists%rowtype;
begin
  if not toolbox_private.resource_event_packing_subject_allowed(p_unit_id,p_member_id) then raise exception 'Member packing progress unavailable';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found or not toolbox_private.resource_event_packing_subject_allowed(p_unit_id,p_member_id) then raise exception 'Member packing progress unavailable';end if;
  select * into strict ctx from toolbox_private.resource_event_packing_context(p_unit_id,p_event_key,false);
  l:=toolbox_private.require_event_resource_packing_list(p_unit_id,ctx.information_id,p_list_id);
  if l.version is distinct from p_expected_version then raise exception 'Event packing list changed; refresh';end if;
  if p_checked is null or (p_item_id is null and p_checked) or (p_item_id is not null and not exists(
    select 1 from jsonb_array_elements(l.checklist_items) i where i->>'id'=p_item_id::text))
  then raise exception 'Checklist item unavailable';end if;
  if clock_timestamp()>=ctx.expires_at then raise exception 'Event packing has ended';end if;
  -- Serialize with cleanup on the same session row. A rescheduled event can
  -- start fresh; previously expired progress is removed before any new check.
  perform 1 from toolbox_private.resource_event_packing_sessions s where s.information_id=ctx.information_id for update;
  delete from toolbox_private.resource_event_packing_checks c using toolbox_private.resource_event_packing_lists x,toolbox_private.resource_event_packing_sessions s
    where c.list_id=x.id and x.information_id=s.information_id and s.information_id=ctx.information_id and s.expires_at<=clock_timestamp();
  update toolbox_private.resource_event_packing_sessions s set expires_at=ctx.expires_at where s.information_id=ctx.information_id;
  if clock_timestamp()>=ctx.expires_at then raise exception 'Event packing has ended';end if;
  if p_item_id is null then
    delete from toolbox_private.resource_event_packing_checks where list_id=l.id and member_id=p_member_id;
  elsif p_checked then
    insert into toolbox_private.resource_event_packing_checks(list_id,member_id,item_id) values(l.id,p_member_id,p_item_id) on conflict do nothing;
  else
    delete from toolbox_private.resource_event_packing_checks where list_id=l.id and member_id=p_member_id and item_id=p_item_id;
  end if;
  return toolbox_private.get_event_resource_packing_checks(p_unit_id,p_event_key,p_list_id,p_member_id);
end;$$;
create function public.set_toolbox_event_resource_packing_check(p_unit_id uuid,p_event_key text,p_list_id uuid,p_member_id uuid,p_expected_version integer,p_item_id uuid,p_checked boolean)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.set_event_resource_packing_check(p_unit_id,p_event_key,p_list_id,p_member_id,p_expected_version,p_item_id,p_checked);
$$;
revoke all on function toolbox_private.set_event_resource_packing_check(uuid,text,uuid,uuid,integer,uuid,boolean),public.set_toolbox_event_resource_packing_check(uuid,text,uuid,uuid,integer,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.set_event_resource_packing_check(uuid,text,uuid,uuid,integer,uuid,boolean),public.set_toolbox_event_resource_packing_check(uuid,text,uuid,uuid,integer,uuid,boolean) to authenticated;

-- Owner-only maintenance; never exposed as an authenticated/anonymous RPC.
-- The scheduler must be installed and verified before the bundled release.
create function toolbox_private.purge_expired_resource_event_packing()
returns integer language plpgsql security invoker set search_path='' as $$
declare session_id uuid; removed integer; total integer:=0; u uuid; changed record;
begin
  -- The source feeds may change a future outing's end. Reconcile any
  -- unambiguous live alias before its previous cutoff. Never extend an
  -- already expired session, and do not trust a caller-supplied date.
  for u in select distinct s.unit_id from toolbox_private.resource_event_packing_sessions s
    where s.expires_at>clock_timestamp()
      and exists(select 1 from toolbox_private.resource_event_packing_lists l join toolbox_private.resource_event_packing_checks c on c.list_id=l.id where l.information_id=s.information_id)
  loop
    for changed in
      with matches as (
        select a.information_id,min(toolbox_private.resource_event_packing_cutoff(c.starts_at,c.ends_at,(c.signature->>3)::boolean)) as cutoff
        from toolbox_private.event_information_aliases a
        join toolbox_private.rsvp_catalog(u) c on c.event_key=a.event_key
        where a.unit_id=u group by a.information_id having count(distinct c.signature)=1
      )
      select s.information_id,m.cutoff from toolbox_private.resource_event_packing_sessions s
      join matches m on m.information_id=s.information_id
      where s.unit_id=u and s.expires_at>clock_timestamp() and m.cutoff is distinct from s.expires_at
        and exists(select 1 from toolbox_private.resource_event_packing_lists l join toolbox_private.resource_event_packing_checks c on c.list_id=l.id where l.information_id=s.information_id)
      order by s.information_id for update of s skip locked
    loop
      update toolbox_private.resource_event_packing_sessions s set expires_at=changed.cutoff
        where s.information_id=changed.information_id and s.expires_at>clock_timestamp();
    end loop;
  end loop;
  for session_id in select s.information_id from toolbox_private.resource_event_packing_sessions s
    where s.expires_at<=clock_timestamp() and exists(select 1 from toolbox_private.resource_event_packing_lists l join toolbox_private.resource_event_packing_checks c on c.list_id=l.id where l.information_id=s.information_id)
    order by s.information_id for update skip locked
  loop
    delete from toolbox_private.resource_event_packing_checks c using toolbox_private.resource_event_packing_lists l
      where c.list_id=l.id and l.information_id=session_id;
    get diagnostics removed=row_count;
    total:=total+removed;
  end loop;
  return total;
end;$$;
revoke all on function toolbox_private.purge_expired_resource_event_packing() from public,anon,authenticated,service_role;

-- Supabase preloads pg_cron on the current project. The ordinary reference
-- schema replay can run on plain PostgreSQL; a separate real scheduler test
-- installs pg_cron, starts its worker, and checks deletion after a cron tick.
-- Hosted deployment must fail its preflight if the extension is unavailable.
create function toolbox_private.install_resource_event_packing_cron()
returns bigint language plpgsql security invoker set search_path='' as $$
declare job_id bigint; job_command text:=$command$select toolbox_private.purge_expired_resource_event_packing(); delete from cron.job_run_details where jobid=(select jobid from cron.job where jobname='basecamp-event-packing-expiry') and end_time<now()-interval '7 days';$command$;
begin
  if current_user<>'postgres' then raise exception 'Packing scheduler requires database owner';end if;
  if not exists(select 1 from pg_available_extensions where name='pg_cron')
    or current_setting('cron.database_name',true) is distinct from current_database()
  then raise exception 'Packing scheduler is unavailable';end if;
  execute 'create extension if not exists pg_cron with schema pg_catalog';
  execute 'grant usage on schema cron to postgres';
  execute 'grant all privileges on all tables in schema cron to postgres';
  if exists(select 1 from cron.job where jobname='basecamp-event-packing-expiry' and (username<>current_user or command<>job_command))
  then raise exception 'Conflicting event packing scheduler';end if;
  select cron.schedule('basecamp-event-packing-expiry','* * * * *',job_command) into job_id;
  if not exists(select 1 from cron.job where jobid=job_id and active and database=current_database() and username=current_user and schedule='* * * * *' and command=job_command)
  then raise exception 'Unable to verify event packing scheduler';end if;
  return job_id;
end;$$;
revoke all on function toolbox_private.install_resource_event_packing_cron() from public,anon,authenticated,service_role;

do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    perform toolbox_private.install_resource_event_packing_cron();
  end if;
end;$$;
