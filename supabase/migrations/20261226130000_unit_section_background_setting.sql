begin;
alter table public.toolbox_unit_theme add column section_background text not null default 'linen' constraint toolbox_unit_theme_section_background_check check(section_background in ('linen','light-blue','sage-green','light-gray','none'));

-- Settings administrators must be able to reload the unit setting they can save.
drop policy unit_theme_read_member on public.toolbox_unit_theme;
create policy unit_theme_read_member on public.toolbox_unit_theme
  for select to authenticated
  using (toolbox_private.can_read_album_archive(unit_id) or toolbox_private.can_manage_unit_permission(unit_id,'settings'));

-- Remove obsolete per-section color values without changing layout order or any other section data.
update toolbox_private.admin_navigation_layout layout
set items=(
  select coalesce(jsonb_agg(jsonb_set(item.value,'{sections}',coalesce((
    select jsonb_agg(section.value-'background' order by section.ordinality)
    from jsonb_array_elements(item.value->'sections') with ordinality as section(value,ordinality)
  ),'[]'::jsonb)) order by item.ordinality),'[]'::jsonb)
  from jsonb_array_elements(layout.items) with ordinality as item(value,ordinality)
);

-- Background is no longer valid on a section or any other navigation entry.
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
      and p_entry->>'native' in ('annual-calendar','eagles-nest','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','plc-minutes','reports','attendance','quartermaster','committee-minutes','meeting-plans','advancement-planning','themed-modules','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box')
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

create function toolbox_private.save_unit_section_background(p_unit_id uuid,p_background text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
  if not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  if p_background is null or p_background not in ('linen','light-blue','sage-green','light-gray','none')
  then raise exception 'Invalid section background color'; end if;
  insert into public.toolbox_unit_theme(unit_id,theme,section_background,updated_at)
    values(p_unit_id,'denim-linen',p_background,clock_timestamp())
    on conflict(unit_id) do update set section_background=excluded.section_background,updated_at=excluded.updated_at;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'appearance.unit_section_background_saved','unit_theme',p_unit_id);
end $$;
revoke all on function toolbox_private.save_unit_section_background(uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_unit_section_background(uuid,text) to authenticated;
create function public.save_toolbox_unit_section_background(p_unit_id uuid,p_background text)
returns void language sql security invoker set search_path='' as $$
  select toolbox_private.save_unit_section_background(p_unit_id,p_background);
$$;
revoke all on function public.save_toolbox_unit_section_background(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_unit_section_background(uuid,text) to authenticated;
commit;
