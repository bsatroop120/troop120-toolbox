-- 041: pin the explicitly designated verified troop account to its stable profile.
-- Store only the identity fingerprint in Git, never the real profile/member IDs.
-- Existing admin assignment and membership-deactivation guards remain intact.
create table toolbox_private.permanent_administrator (
    unit_id uuid primary key references public.units(id) on delete restrict,
    profile_id uuid not null,
    role_code text not null default 'admin' check(role_code='admin'),
    foreign key(profile_id,unit_id) references public.member_accounts(profile_id,unit_id) on delete restrict,
    foreign key(profile_id,unit_id,role_code) references public.user_roles(profile_id,unit_id,role_code) on delete restrict
);
alter table toolbox_private.permanent_administrator enable row level security;
revoke all on toolbox_private.permanent_administrator from public,anon,authenticated,service_role;

-- Called by the migration owner or an authorized RPC holding the lifecycle lock.
-- If the verified account is not yet eligible, fail closed on admin removal.
-- Once bound, do not re-resolve email or silently transfer protection.
create function toolbox_private.bind_permanent_administrator(p_unit_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
    v_profile uuid;
    v_member uuid;
    v_candidates uuid[];
begin
    perform 1 from public.units where id=p_unit_id and slug='troop-120' for no key update;
    if not found then return null;end if;
    select profile_id into v_profile from toolbox_private.permanent_administrator where unit_id=p_unit_id;
    if found then return v_profile;end if;

    select array_agg(u.id) into v_candidates
    from auth.users u
    join public.member_accounts ma on ma.profile_id=u.id and ma.unit_id=p_unit_id
    join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
    where m.active and m.member_type='adult' and u.email_confirmed_at is not null
      and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(u.email)),'UTF8')),'hex')
        ='a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383';
    if coalesce(cardinality(v_candidates),0)<>1 then return null;end if;
    v_profile:=v_candidates[1];
    select member_id into strict v_member from public.member_accounts where unit_id=p_unit_id and profile_id=v_profile;
    perform 1 from public.members where unit_id=p_unit_id and id=v_member and active and member_type='adult' for update;
    if not found then return null;end if;

    -- The designated account must retain Admin even if not already granted.
    insert into public.user_roles(profile_id,unit_id,role_code) values(v_profile,p_unit_id,'admin')
      on conflict(profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
          values(p_unit_id,auth.uid(),'role.granted.admin','member',v_member);
    end if;
    insert into toolbox_private.permanent_administrator(unit_id,profile_id) values(p_unit_id,v_profile);
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'role.permanent_admin_bound','member',v_member);
    return v_profile;
end;
$$;
revoke all on function toolbox_private.bind_permanent_administrator(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.permanent_administrator_ready(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select exists(
    select 1 from toolbox_private.permanent_administrator pa
    join public.member_accounts ma on ma.unit_id=pa.unit_id and ma.profile_id=pa.profile_id
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    join public.user_roles ur on ur.unit_id=pa.unit_id and ur.profile_id=pa.profile_id and ur.role_code='admin'
    join auth.users u on u.id=pa.profile_id
    where pa.unit_id=p_unit_id and m.active and m.member_type='adult'
      and u.email is not null and u.email_confirmed_at is not null
  );
$$;
revoke all on function toolbox_private.permanent_administrator_ready(uuid) from public,anon,authenticated,service_role;

do $$
declare v_unit uuid;
begin
    select id into v_unit from public.units where slug='troop-120';
    if found then perform toolbox_private.bind_permanent_administrator(v_unit);end if;
end;
$$;

-- Admin-only directory metadata. The profile ID is already in the admin directory.
-- Retry binding if the explicitly designated account was not yet active/linked.
create function public.get_toolbox_admin_role_protection(p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_profile uuid;
begin
    perform toolbox_private.lock_family_lifecycle(p_unit_id);
    if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
      raise exception 'Administrator access required';
    end if;
    v_profile:=toolbox_private.bind_permanent_administrator(p_unit_id);
    return jsonb_build_object('permanent_profile_id',v_profile,'ready',toolbox_private.permanent_administrator_ready(p_unit_id));
end;
$$;
revoke all on function public.get_toolbox_admin_role_protection(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_admin_role_protection(uuid) to authenticated;

-- Manage roles on a different account that currently holds Admin.
-- The old general grant/revoke RPCs continue to handle non-admin accounts.
create function public.manage_toolbox_administrator_role(p_unit_id uuid,p_member_id uuid,p_role_code text,p_grant boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare
    v_actor uuid:=auth.uid();
    v_profile uuid;
    v_permanent uuid;
begin
    perform toolbox_private.lock_family_lifecycle(p_unit_id);
    if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
      raise exception 'Administrator access required';
    end if;
    if p_grant is null or p_role_code is null or p_role_code not in ('admin','leader','parent')
       or (p_grant and p_role_code='admin') then raise exception 'Invalid role change';end if;

    perform 1 from public.members m where m.unit_id=p_unit_id and m.id=p_member_id
      and m.active and m.member_type='adult' for update;
    if not found then raise exception 'Select an active adult member in this unit';end if;
    select ma.profile_id into v_profile from public.member_accounts ma
      where ma.unit_id=p_unit_id and ma.member_id=p_member_id;
    if not found then raise exception 'Member has no linked account';end if;
    if v_profile=v_actor then raise exception 'Cannot change your own administrator roles';end if;
    if not exists(select 1 from public.user_roles where unit_id=p_unit_id and profile_id=v_profile and role_code='admin') then
      raise exception 'Account roles changed; refresh before editing';
    end if;

    if p_grant then
      if not exists(select 1 from auth.users where id=v_profile and email is not null and email_confirmed_at is not null) then
        raise exception 'Applicant must have a verified email';
      end if;
      if p_role_code='parent' and not exists(
        select 1 from public.family_relationships fr
        join public.members child on child.unit_id=fr.unit_id and child.id=fr.scout_member_id
        where fr.unit_id=p_unit_id and fr.adult_member_id=p_member_id and child.active
      ) then raise exception 'Verified family relationship required';end if;
      insert into public.user_roles(profile_id,unit_id,role_code) values(v_profile,p_unit_id,p_role_code)
        on conflict(profile_id,unit_id,role_code) do nothing;
      if found then
        insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
          values(p_unit_id,v_actor,'role.granted.'||p_role_code,'member',p_member_id);
      end if;
      return;
    end if;

    if p_role_code='admin' then
      v_permanent:=toolbox_private.bind_permanent_administrator(p_unit_id);
      if v_permanent=v_profile then raise exception 'Permanent administrator role is protected';end if;
      if v_permanent is null or not toolbox_private.permanent_administrator_ready(p_unit_id) then
        raise exception 'Permanent administrator is not ready; administrator removal is disabled';
      end if;
      if not exists(
        select 1 from public.user_roles ur
        join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
        join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
        where ur.unit_id=p_unit_id and ur.role_code='admin' and ur.profile_id<>v_profile
          and m.active and m.member_type='adult'
      ) then raise exception 'Cannot remove the last active administrator';end if;
    end if;
    delete from public.user_roles where unit_id=p_unit_id and profile_id=v_profile and role_code=p_role_code;
    if not found then raise exception 'Role not assigned';end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,v_actor,'role.revoked.'||p_role_code,'member',p_member_id);
end;
$$;
revoke all on function public.manage_toolbox_administrator_role(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.manage_toolbox_administrator_role(uuid,uuid,text,boolean) to authenticated;
