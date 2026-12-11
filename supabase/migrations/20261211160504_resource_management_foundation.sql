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
  end if;
  if p_destination like 'custom-%' then
    select visible_roles,hidden into destination_roles,destination_hidden
      from public.toolbox_resource_sections where unit_id=p_unit_id and 'custom-'||id::text=p_destination;
    if not found then raise exception 'Destination section unavailable';end if;
  elsif p_destination not in ('electronic-use-policy','eagle-source','leadership-resources','advancement-resources','camping-gear','new-scouts-parents','troop-services') then
    raise exception 'Destination section unavailable';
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
      and (custom_section_id is null or exists(
        select 1 from public.toolbox_resource_sections s
        where s.unit_id=toolbox_resources.unit_id and s.id=toolbox_resources.custom_section_id
      )))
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
    insert into public.toolbox_resources(unit_id,category,title,url,body)
      values(p_unit_id,p_category,v_title,v_url,v_body) returning * into v_row;
  else
    select * into v_row from public.toolbox_resources
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
    if v_row.category is distinct from p_category then
      perform toolbox_private.require_safe_resource_transfer(p_unit_id,v_row.category,p_category,v_row.visible_roles,v_row.hidden);
    end if;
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
    insert into public.toolbox_resources(unit_id,category,title,url,body,visible_roles,hidden)
      values(p_unit_id,p_destination,source.title,source.url,source.body,source.visible_roles,source.hidden)
      returning * into result;
  else
    update public.toolbox_resources set category=p_destination,version=version+1,updated_at=clock_timestamp()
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

-- Configurable built-in section visibility and typed card metadata remain
-- separate release gates; extend this transfer guard when those are added.
