-- Disposable reference database only. Minimal Supabase-compatible auth stubs
-- needed to replay the application schema. Never used against the hosted DB.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
-- Supabase records verification in auth.users.email_confirmed_at.
-- Leave NULL by default to faithfully test both verified and unverified accounts.
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
grant usage on schema auth to anon,authenticated,service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;

-- Minimal session and JWT shapes required by the login-race regression.
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,created_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
grant execute on function auth.jwt() to anon,authenticated,service_role;

-- TEST ONLY: minimal Storage catalog in the disposable PostgreSQL CI database.
-- This deliberately simulates an overly permissive preexisting policy to
-- verify that the candidate's restrictive guards still prevent client access.
-- It does not emulate the real Storage HTTP API or store actual files.
create schema storage;
create table storage.buckets(id text primary key,name text not null,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,metadata jsonb,unique(bucket_id,name));
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated,service_role;
grant select,insert,update,delete on storage.buckets,storage.objects to anon,authenticated,service_role;
create policy fixture_bucket_allow on storage.buckets for all to anon,authenticated using(true) with check(true);
create policy fixture_object_allow on storage.objects for all to anon,authenticated using(true) with check(true);
insert into storage.buckets(id,name,public,file_size_limit) values('basecamp-resource-files','basecamp-resource-files',false,5000000);
