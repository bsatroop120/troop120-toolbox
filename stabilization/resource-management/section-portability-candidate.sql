-- DRAFT ONLY. Not registered or applied. Do not execute against production.
-- Candidate for PR #204. Requires local Supabase CLI migration generation,
-- full reference-schema validation, authorization tests, forward manifest registration,
-- and review of later overrides before this becomes a deployable migration.
-- Resource records, category keys, links and section IDs remain unchanged.
-- This slice covers custom sections and existing resource mutation portability only.
-- Playbook overrides, visibility, typed cards and packing snapshots are separate gates.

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

create or replace function public.save_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,p_title text,p_url text,p_body text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_resources%rowtype;
  v_title text:=btrim(p_title);
  v_url text:=nullif(btrim(p_url),'');
  v_body text:=btrim(coalesce(p_body,''));
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_resource_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid resource version';end if;
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body)
      values(p_unit_id,p_category,v_title,v_url,v_body) returning * into v_row;
  else
    update public.toolbox_resources set category=p_category,title=v_title,url=v_url,body=v_body,
      version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version returning * into v_row;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_resource_id is null then 'resource.created' else 'resource.updated' end,'resource',v_row.id);
  return to_jsonb(v_row);
end;
$$;

-- Delegate: 20261128003000_resource_management.sql / resources
create or replace function public.remove_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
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
