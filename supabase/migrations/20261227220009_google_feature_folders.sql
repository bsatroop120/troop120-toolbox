-- Unit-scoped metadata only; no historical content or credential material.
create table public.toolbox_google_feature_folders (
  unit_id uuid not null references public.units(id) on delete cascade,
  feature_code text not null check (feature_code in ('historian')),
  version integer not null check (version >= 1),
  folder_id text unique check (folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  resource_key text check (resource_key ~ '^[A-Za-z0-9_-]{1,200}$'),
  folder_name text check (length(folder_name) between 1 and 1024),
  shared_drive boolean,
  verified_at timestamptz,
  updated_by uuid not null references auth.users(id),
  primary key (unit_id, feature_code),
  constraint google_feature_folder_metadata_consistent check (
    (folder_id is null and resource_key is null and folder_name is null and shared_drive is null and verified_at is null)
    or (folder_id is not null and folder_name is not null and shared_drive is not null and verified_at is not null)
  )
);
alter table public.toolbox_google_feature_folders enable row level security;
revoke all on public.toolbox_google_feature_folders from public, anon, authenticated, service_role;
grant select, insert, update on public.toolbox_google_feature_folders to service_role;
