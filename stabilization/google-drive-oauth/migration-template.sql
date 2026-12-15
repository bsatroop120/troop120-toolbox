-- DRAFT TEMPLATE. Generate an official forward migration using the pinned CLI,
-- register its reviewed catalog changes and test against disposable Supabase.
-- Never apply this template directly to production.
begin;
create table toolbox_private.google_drive_connections (
 unit_id uuid primary key references public.units(id) on delete restrict,
 revision uuid not null default gen_random_uuid(),
 subject text unique,
 email text,
 secret_id uuid unique,
 check ((subject is null and email is null and secret_id is null) or
        (subject is not null and email is not null and secret_id is not null))
);
alter table toolbox_private.google_drive_connections enable row level security;
create table toolbox_private.google_drive_approvals (
 unit_id uuid not null references toolbox_private.google_drive_connections(unit_id) on delete cascade,
 button_id uuid not null,
 signature text not null check (signature ~ '^[0-9a-f]{64}
revoke all on toolbox_private.google_drive_connections from public,anon,authenticated,service_role;
-- No client policy. Vault secrets are never returned to an ordinary API caller.
create function toolbox_private.drive_connection_admin(p_unit uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from public.user_roles r
  join public.member_accounts a on a.profile_id=r.profile_id and a.unit_id=r.unit_id
  join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
  join auth.users u on u.id=r.profile_id
  where r.unit_id=p_unit and r.profile_id=p_actor
    and m.active and m.member_type='adult' and u.email_confirmed_at is not null
    and (r.role_code='admin' or (r.role_code='unit_admin' and not exists(
       select 1 from toolbox_private.unit_admin_permission_overrides o
       where o.unit_id=p_unit and o.permission_code in ('settings','resources') and not o.enabled)))
 );
$$;
revoke all on function toolbox_private.drive_connection_admin(uuid,uuid) from public,anon,authenticated,service_role;
create function toolbox_private.read_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',c.revision,'subject',c.subject,'email',c.email,'refresh_token',v.decrypted_secret)
 from toolbox_private.google_drive_connections c
 left join vault.decrypted_secrets v on v.id=c.secret_id
 where c.unit_id=p_unit;
$$;
create function toolbox_private.write_google_drive_connection(
 p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text
) returns boolean language plpgsql security definer set search_path='' as $$
declare c toolbox_private.google_drive_connections%rowtype; v_secret uuid;
begin
 -- Unit lock serializes first connection, rotation and disconnect; check
 -- the current verified adult role again inside the credential write.
 perform 1 from public.units where id=p_unit for no key update;
 if not found or not toolbox_private.drive_connection_admin(p_unit,p_actor) then
  raise exception 'Drive connection not permitted';end if;
 select * into c from toolbox_private.google_drive_connections where unit_id=p_unit for update;
 if c.revision is distinct from p_expected then return false;end if;
 if p_subject is null and p_email is null and p_refresh is null then
  delete from toolbox_private.google_drive_approvals where unit_id=p_unit;
  if c.secret_id is not null then delete from vault.secrets where id=c.secret_id;end if;
  insert into toolbox_private.google_drive_connections(unit_id) values(p_unit)
   on conflict(unit_id) do update set revision=gen_random_uuid(),subject=null,email=null,secret_id=null;
  return true;
 end if;
 if p_subject is null or p_subject !~ '^[0-9]{1,128}$' or p_email is null or length(p_email)>254
   or p_refresh is null or length(p_refresh) not between 1 and 4096
   or (c.subject is not null and c.subject<>p_subject) then
  raise exception 'Drive connection not permitted';end if;
 if exists(select 1 from toolbox_private.google_drive_connections where subject=p_subject and unit_id<>p_unit) then
  raise exception 'Drive connection not permitted';end if;
 if c.secret_id is null then
  v_secret:=vault.create_secret(p_refresh,'basecamp-unit-drive-'||p_unit::text,'Unit Google Drive OAuth refresh token');
 else
  v_secret:=c.secret_id;perform vault.update_secret(v_secret,p_refresh);
 end if;
 insert into toolbox_private.google_drive_connections(unit_id,subject,email,secret_id)
  values(p_unit,p_subject,p_email,v_secret)
  on conflict(unit_id) do update set revision=gen_random_uuid(),subject=excluded.subject,email=excluded.email,secret_id=excluded.secret_id;
 return true;
end;$$;
-- Public-schema REST wrappers are invoker functions. Only the server service
-- role can execute them or the private definer functions; never grant clients.
create function public.read_toolbox_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_google_drive_connection(p_unit);
$$;
create function public.write_toolbox_google_drive_connection(p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text)
returns boolean language sql security invoker set search_path='' as $$
 select toolbox_private.write_google_drive_connection(p_unit,p_actor,p_expected,p_subject,p_email,p_refresh);
$$;
revoke all on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) to service_role;

create function toolbox_private.read_google_drive_approvals(p_unit uuid)
returns jsonb language sql stable security definer set search_path='' as $
 select coalesce(jsonb_object_agg(button_id::text,signature),'{}'::jsonb)
 from toolbox_private.google_drive_approvals where unit_id=p_unit;
$;
create function toolbox_private.write_google_drive_approval(p_unit uuid,p_actor uuid,p_expected uuid,p_button uuid,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $
begin
 perform 1 from public.units where id=p_unit for no key update;
 if not found or not toolbox_private.drive_connection_admin(p_unit,p_actor) then raise exception 'Drive approval not permitted';end if;
 if not exists(select 1 from toolbox_private.google_drive_connections where unit_id=p_unit and revision=p_expected and subject is not null) then return false;end if;
 if p_signature is null then
  delete from toolbox_private.google_drive_approvals where unit_id=p_unit and button_id=p_button;
 else
  if p_signature !~ '^[0-9a-f]{64}),
 primary key(unit_id,button_id)
);
alter table toolbox_private.google_drive_approvals enable row level security;
revoke all on toolbox_private.google_drive_approvals from public,anon,authenticated,service_role;
revoke all on toolbox_private.google_drive_connections from public,anon,authenticated,service_role;
-- No client policy. Vault secrets are never returned to an ordinary API caller.
create function toolbox_private.drive_connection_admin(p_unit uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from public.user_roles r
  join public.member_accounts a on a.profile_id=r.profile_id and a.unit_id=r.unit_id
  join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
  join auth.users u on u.id=r.profile_id
  where r.unit_id=p_unit and r.profile_id=p_actor
    and m.active and m.member_type='adult' and u.email_confirmed_at is not null
    and (r.role_code='admin' or (r.role_code='unit_admin' and not exists(
       select 1 from toolbox_private.unit_admin_permission_overrides o
       where o.unit_id=p_unit and o.permission_code in ('settings','resources') and not o.enabled)))
 );
$$;
revoke all on function toolbox_private.drive_connection_admin(uuid,uuid) from public,anon,authenticated,service_role;
create function toolbox_private.read_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',c.revision,'subject',c.subject,'email',c.email,'refresh_token',v.decrypted_secret)
 from toolbox_private.google_drive_connections c
 left join vault.decrypted_secrets v on v.id=c.secret_id
 where c.unit_id=p_unit;
$$;
create function toolbox_private.write_google_drive_connection(
 p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text
) returns boolean language plpgsql security definer set search_path='' as $$
declare c toolbox_private.google_drive_connections%rowtype; v_secret uuid;
begin
 -- Unit lock serializes first connection, rotation and disconnect; check
 -- the current verified adult role again inside the credential write.
 perform 1 from public.units where id=p_unit for no key update;
 if not found or not toolbox_private.drive_connection_admin(p_unit,p_actor) then
  raise exception 'Drive connection not permitted';end if;
 select * into c from toolbox_private.google_drive_connections where unit_id=p_unit for update;
 if c.revision is distinct from p_expected then return false;end if;
 if p_subject is null and p_email is null and p_refresh is null then
  if c.secret_id is not null then delete from vault.secrets where id=c.secret_id;end if;
  insert into toolbox_private.google_drive_connections(unit_id) values(p_unit)
   on conflict(unit_id) do update set revision=gen_random_uuid(),subject=null,email=null,secret_id=null;
  return true;
 end if;
 if p_subject is null or p_subject !~ '^[0-9]{1,128}$' or p_email is null or length(p_email)>254
   or p_refresh is null or length(p_refresh) not between 1 and 4096
   or (c.subject is not null and c.subject<>p_subject) then
  raise exception 'Drive connection not permitted';end if;
 if exists(select 1 from toolbox_private.google_drive_connections where subject=p_subject and unit_id<>p_unit) then
  raise exception 'Drive connection not permitted';end if;
 if c.secret_id is null then
  v_secret:=vault.create_secret(p_refresh,'basecamp-unit-drive-'||p_unit::text,'Unit Google Drive OAuth refresh token');
 else
  v_secret:=c.secret_id;perform vault.update_secret(v_secret,p_refresh);
 end if;
 insert into toolbox_private.google_drive_connections(unit_id,subject,email,secret_id)
  values(p_unit,p_subject,p_email,v_secret)
  on conflict(unit_id) do update set revision=gen_random_uuid(),subject=excluded.subject,email=excluded.email,secret_id=excluded.secret_id;
 return true;
end;$$;
-- Public-schema REST wrappers are invoker functions. Only the server service
-- role can execute them or the private definer functions; never grant clients.
create function public.read_toolbox_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_google_drive_connection(p_unit);
$$;
create function public.write_toolbox_google_drive_connection(p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text)
returns boolean language sql security invoker set search_path='' as $$
 select toolbox_private.write_google_drive_connection(p_unit,p_actor,p_expected,p_subject,p_email,p_refresh);
$$;
revoke all on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) to service_role;
commit;
 then raise exception 'Invalid Drive approval';end if;
  insert into toolbox_private.google_drive_approvals(unit_id,button_id,signature) values(p_unit,p_button,p_signature)
   on conflict(unit_id,button_id) do update set signature=excluded.signature;
 end if;
 return true;
end;$;
create function public.read_toolbox_google_drive_approvals(p_unit uuid)
returns jsonb language sql stable security invoker set search_path='' as $
 select toolbox_private.read_google_drive_approvals(p_unit);
$;
create function public.write_toolbox_google_drive_approval(p_unit uuid,p_actor uuid,p_expected uuid,p_button uuid,p_signature text)
returns boolean language sql security invoker set search_path='' as $
 select toolbox_private.write_google_drive_approval(p_unit,p_actor,p_expected,p_button,p_signature);
$;
revoke all on function toolbox_private.read_google_drive_approvals(uuid),toolbox_private.write_google_drive_approval(uuid,uuid,uuid,uuid,text),
 public.read_toolbox_google_drive_approvals(uuid),public.write_toolbox_google_drive_approval(uuid,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_google_drive_approvals(uuid),toolbox_private.write_google_drive_approval(uuid,uuid,uuid,uuid,text),
 public.read_toolbox_google_drive_approvals(uuid),public.write_toolbox_google_drive_approval(uuid,uuid,uuid,uuid,text) to service_role;
commit;
),
 primary key(unit_id,button_id)
);
alter table toolbox_private.google_drive_approvals enable row level security;
revoke all on toolbox_private.google_drive_approvals from public,anon,authenticated,service_role;
revoke all on toolbox_private.google_drive_connections from public,anon,authenticated,service_role;
-- No client policy. Vault secrets are never returned to an ordinary API caller.
create function toolbox_private.drive_connection_admin(p_unit uuid,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (
  select 1 from public.user_roles r
  join public.member_accounts a on a.profile_id=r.profile_id and a.unit_id=r.unit_id
  join public.members m on m.id=a.member_id and m.unit_id=a.unit_id
  join auth.users u on u.id=r.profile_id
  where r.unit_id=p_unit and r.profile_id=p_actor
    and m.active and m.member_type='adult' and u.email_confirmed_at is not null
    and (r.role_code='admin' or (r.role_code='unit_admin' and not exists(
       select 1 from toolbox_private.unit_admin_permission_overrides o
       where o.unit_id=p_unit and o.permission_code in ('settings','resources') and not o.enabled)))
 );
$$;
revoke all on function toolbox_private.drive_connection_admin(uuid,uuid) from public,anon,authenticated,service_role;
create function toolbox_private.read_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('revision',c.revision,'subject',c.subject,'email',c.email,'refresh_token',v.decrypted_secret)
 from toolbox_private.google_drive_connections c
 left join vault.decrypted_secrets v on v.id=c.secret_id
 where c.unit_id=p_unit;
$$;
create function toolbox_private.write_google_drive_connection(
 p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text
) returns boolean language plpgsql security definer set search_path='' as $$
declare c toolbox_private.google_drive_connections%rowtype; v_secret uuid;
begin
 -- Unit lock serializes first connection, rotation and disconnect; check
 -- the current verified adult role again inside the credential write.
 perform 1 from public.units where id=p_unit for no key update;
 if not found or not toolbox_private.drive_connection_admin(p_unit,p_actor) then
  raise exception 'Drive connection not permitted';end if;
 select * into c from toolbox_private.google_drive_connections where unit_id=p_unit for update;
 if c.revision is distinct from p_expected then return false;end if;
 if p_subject is null and p_email is null and p_refresh is null then
  if c.secret_id is not null then delete from vault.secrets where id=c.secret_id;end if;
  insert into toolbox_private.google_drive_connections(unit_id) values(p_unit)
   on conflict(unit_id) do update set revision=gen_random_uuid(),subject=null,email=null,secret_id=null;
  return true;
 end if;
 if p_subject is null or p_subject !~ '^[0-9]{1,128}$' or p_email is null or length(p_email)>254
   or p_refresh is null or length(p_refresh) not between 1 and 4096
   or (c.subject is not null and c.subject<>p_subject) then
  raise exception 'Drive connection not permitted';end if;
 if exists(select 1 from toolbox_private.google_drive_connections where subject=p_subject and unit_id<>p_unit) then
  raise exception 'Drive connection not permitted';end if;
 if c.secret_id is null then
  v_secret:=vault.create_secret(p_refresh,'basecamp-unit-drive-'||p_unit::text,'Unit Google Drive OAuth refresh token');
 else
  v_secret:=c.secret_id;perform vault.update_secret(v_secret,p_refresh);
 end if;
 insert into toolbox_private.google_drive_connections(unit_id,subject,email,secret_id)
  values(p_unit,p_subject,p_email,v_secret)
  on conflict(unit_id) do update set revision=gen_random_uuid(),subject=excluded.subject,email=excluded.email,secret_id=excluded.secret_id;
 return true;
end;$$;
-- Public-schema REST wrappers are invoker functions. Only the server service
-- role can execute them or the private definer functions; never grant clients.
create function public.read_toolbox_google_drive_connection(p_unit uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.read_google_drive_connection(p_unit);
$$;
create function public.write_toolbox_google_drive_connection(p_unit uuid,p_actor uuid,p_expected uuid,p_subject text,p_email text,p_refresh text)
returns boolean language sql security invoker set search_path='' as $$
 select toolbox_private.write_google_drive_connection(p_unit,p_actor,p_expected,p_subject,p_email,p_refresh);
$$;
revoke all on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.read_google_drive_connection(uuid),toolbox_private.write_google_drive_connection(uuid,uuid,uuid,text,text,text),
 public.read_toolbox_google_drive_connection(uuid),public.write_toolbox_google_drive_connection(uuid,uuid,uuid,text,text,text) to service_role;
commit;
