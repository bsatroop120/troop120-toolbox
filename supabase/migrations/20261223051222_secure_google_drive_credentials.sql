-- Encrypted, unit-scoped Google service-account credentials.
create table public.toolbox_drive_credentials (
  unit_id uuid primary key,
  credential_ciphertext text not null,
  credential_iv text not null,
  status text not null check (status in ('pending','verified')),
  service_account_email text not null,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  constraint toolbox_drive_credentials_ciphertext_size check (length(credential_ciphertext) <= 65536),
  constraint toolbox_drive_credentials_iv_size check (length(credential_iv) = 16)
);

alter table public.toolbox_drive_credentials enable row level security;
revoke all on table public.toolbox_drive_credentials from public, anon, authenticated;
grant select, insert, update, delete on table public.toolbox_drive_credentials to service_role;

comment on table public.toolbox_drive_credentials is
  'Service-role-only storage for AES-GCM encrypted Google service-account JSON. Edge functions encrypt/decrypt with RESOURCE_DRIVE_ENCRYPTION_KEY; authenticated users must use the administrator-gated resource-document-sources function.';
