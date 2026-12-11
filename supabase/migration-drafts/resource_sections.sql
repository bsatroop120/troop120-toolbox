-- Migration draft: generate the actual migration with the Supabase CLI before deployment.
-- Existing resource rows and category IDs are preserved.
create table public.toolbox_resource_sections (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  area text not null check (area in ('advancement','troop-desk')),
  title text not null check (char_length(title) between 1 and 80 and title=btrim(title) and title !~ '[[:cntrl:]]'),
  unique(unit_id,id)
);
create unique index toolbox_resource_sections_title_idx on public.toolbox_resource_sections(unit_id,area,lower(title));
alter table public.toolbox_resource_sections enable row level security;
revoke all on public.toolbox_resource_sections from public,anon,authenticated;
grant select on public.toolbox_resource_sections to authenticated;
create policy resource_sections_member_read on public.toolbox_resource_sections for select to authenticated
  using (toolbox_private.can_read_album_archive(unit_id) or toolbox_private.can_manage_unit_permission(unit_id,'resources'));

alter table public.toolbox_resources drop constraint toolbox_resources_category_check,
  add constraint toolbox_resources_category_check check (
    category in ('electronic-use-policy','eagle-source','leadership-resources','advancement-resources','camping-gear','new-scouts-parents','troop-services')
    or category ~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  add column custom_section_id uuid generated always as (
    case when category ~ '^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then substring(category from 8)::uuid else null end
  ) stored,
  add constraint toolbox_resources_custom_section_fkey foreign key(unit_id,custom_section_id)
    references public.toolbox_resource_sections(unit_id,id) on delete restrict;
create index toolbox_resources_custom_section_idx on public.toolbox_resources(unit_id,custom_section_id) where custom_section_id is not null;

create function public.add_toolbox_resource_section(p_unit_id uuid,p_area text,p_title text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_resource_sections%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  if (select count(*) from public.toolbox_resource_sections where unit_id=p_unit_id)>=30 then raise exception 'Section capacity reached';end if;
  if (p_area='advancement' and lower(btrim(p_title)) in ('playbook','rank advancement','merit badges','my advancement'))
     or (p_area='troop-desk' and lower(btrim(p_title)) in ('troop desk','troop information','planning & preparation','troop services','camping gear','trail to eagle','annual calendar','eagles nest','troop bylaws','electronic use policy','trip planner','venmo','troop certificate builder'))
  then raise exception 'Built-in section name';end if;
  insert into public.toolbox_resource_sections(unit_id,area,title) values(p_unit_id,p_area,btrim(p_title)) returning * into result;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.section_created','resource',result.id);
  return to_jsonb(result);
end;$$;

create function public.remove_toolbox_resource_section(p_unit_id uuid,p_section_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  if exists(select 1 from public.toolbox_resources where unit_id=p_unit_id and custom_section_id=p_section_id) then
    raise exception 'Move or remove resources before removing this section';end if;
  delete from public.toolbox_resource_sections where unit_id=p_unit_id and id=p_section_id;
  if not found then raise exception 'Section not found';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.section_removed','resource',p_section_id);
  return true;
end;$$;
revoke all on function public.add_toolbox_resource_section(uuid,text,text),public.remove_toolbox_resource_section(uuid,uuid) from public,anon,authenticated;
grant execute on function public.add_toolbox_resource_section(uuid,text,text),public.remove_toolbox_resource_section(uuid,uuid) to authenticated;
