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
