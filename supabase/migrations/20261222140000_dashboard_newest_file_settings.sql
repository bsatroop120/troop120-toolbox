-- Add card-local newest-file behavior to existing configurable navigation buttons.
-- Folder IDs are unit-owned Drive metadata; no new source or assignment table is introduced.
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured'] end else array[]::text[] end
      || case when 'kind'=any(p_allowed) then array['dashboardOpenBehavior','dashboardShowFilename','dashboardIncludeSubfolders','dashboardExcludedFolders'] else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and p_entry->>'display' in ('page','nav','both')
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
    and (not (p_entry ? 'dashboardShowFilename') or (
      p_entry->>'dashboardOpenBehavior'='newest-file'
      and jsonb_typeof(p_entry->'dashboardShowFilename')='boolean'
    ))
    and (not (p_entry ? 'dashboardIncludeSubfolders') or (
      p_entry->>'dashboardOpenBehavior'='newest-file'
      and jsonb_typeof(p_entry->'dashboardIncludeSubfolders')='boolean'
    ))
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
          where jsonb_typeof(excluded.value)<>'string'
             or excluded.value #>> '{}' !~ '^[A-Za-z0-9_-]{10,200}$'
        )
        and (select count(*)=count(distinct value) from jsonb_array_elements(p_entry->'dashboardExcludedFolders') as excluded(value))
      )
    ))
    and (
      p_entry->>'dashboardOpenBehavior' is distinct from 'newest-file'
      or (p_entry ? 'dashboardShowFilename' and p_entry ? 'dashboardIncludeSubfolders' and p_entry ? 'dashboardExcludedFolders')
    )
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
