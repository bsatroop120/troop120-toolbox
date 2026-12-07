-- Unit-scoped administrator role; retain the existing admin code and site-only gates.
begin;
update public.roles set name='Site Admin' where code='admin';
insert into public.roles(code,name) values('unit_admin','Unit Admin');

-- Deliberately not a replacement for has_staff_access. These helpers must be
-- adopted individually by reviewed endpoints before enabling Unit Admin in UI.
create function toolbox_private.has_site_admin_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.user_roles ur
  join public.member_accounts ma on ma.profile_id=ur.profile_id and ma.unit_id=ur.unit_id
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join auth.users u on u.id=ur.profile_id
  where ur.profile_id=auth.uid() and ur.unit_id=p_unit_id and ur.role_code='admin'
    and m.active and m.member_type='adult' and nullif(btrim(u.email),'') is not null
    and u.email_confirmed_at is not null
 );
$$;
create function toolbox_private.has_unit_admin_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
  select 1 from public.user_roles ur
  join public.member_accounts ma on ma.profile_id=ur.profile_id and ma.unit_id=ur.unit_id
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join auth.users u on u.id=ur.profile_id
  where ur.profile_id=auth.uid() and ur.unit_id=p_unit_id and ur.role_code in ('admin','unit_admin')
    and m.active and m.member_type='adult' and nullif(btrim(u.email),'') is not null
    and u.email_confirmed_at is not null
 );
$$;
revoke all on function toolbox_private.has_site_admin_access(uuid),toolbox_private.has_unit_admin_access(uuid)
 from public,anon,authenticated,service_role;

-- Site Admin alone may assign or remove this new role. Existing Site Admins
-- remain unchanged; no automatic promotion, downgrade or youth account change.
create function public.set_toolbox_unit_admin_role(p_unit_id uuid,p_member_id uuid,p_grant boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_target uuid;
 v_changed boolean;
begin
 if p_grant is null or not toolbox_private.has_site_admin_access(p_unit_id) then
  raise exception 'Site Admin access required';
 end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then
  raise exception 'Site Admin access required';
 end if;
 perform 1 from public.members m where m.unit_id=p_unit_id and m.id=p_member_id
   and m.member_type='adult' for update;
 if not found then raise exception 'Select an adult member in this unit';end if;
 select ma.profile_id into v_target from public.member_accounts ma
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id;
 if not found or v_target=v_actor then raise exception 'Select another linked adult account';end if;
 if p_grant and exists(select 1 from public.user_roles ur
    where ur.unit_id=p_unit_id and ur.profile_id=v_target and ur.role_code='admin') then
  raise exception 'Site Admin account is protected';
 end if;
 if p_grant then
  if not exists(select 1 from public.members m where m.unit_id=p_unit_id and m.id=p_member_id and m.active)
   or not exists(select 1 from auth.users u where u.id=v_target
      and nullif(btrim(u.email),'') is not null and u.email_confirmed_at is not null) then
   raise exception 'Select an active verified adult account';
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(v_target,p_unit_id,'leader') on conflict do nothing;
  if found then
   insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,v_actor,'role.granted.leader','member',p_member_id);
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(v_target,p_unit_id,'unit_admin') on conflict do nothing;
  v_changed:=found;
 else
  delete from public.user_roles where profile_id=v_target and unit_id=p_unit_id and role_code='unit_admin';
  v_changed:=found;
 end if;
 if v_changed then
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(p_unit_id,v_actor,case when p_grant then 'role.granted.unit_admin' else 'role.revoked.unit_admin' end,'member',p_member_id);
 end if;
end;
$$;
revoke all on function public.set_toolbox_unit_admin_role(uuid,uuid,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.set_toolbox_unit_admin_role(uuid,uuid,boolean) to authenticated;

-- Explicit delegation, not a global expansion of the legacy admin predicate.
create table toolbox_private.unit_admin_permission_overrides(
 unit_id uuid not null references public.units(id) on delete restrict,
 permission_code text not null check(permission_code in ('members','patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement')),
 enabled boolean not null,
 primary key(unit_id,permission_code)
);
alter table toolbox_private.unit_admin_permission_overrides enable row level security;
revoke all on toolbox_private.unit_admin_permission_overrides from public,anon,authenticated,service_role;

create function toolbox_private.can_manage_unit_permission(p_unit_id uuid,p_permission text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_permission in ('members','patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement')
  and (toolbox_private.has_staff_access(p_unit_id,true) or
   (toolbox_private.has_unit_admin_access(p_unit_id)
    and coalesce((select o.enabled from toolbox_private.unit_admin_permission_overrides o
       where o.unit_id=p_unit_id and o.permission_code=p_permission),true)));
$$;
revoke all on function toolbox_private.can_manage_unit_permission(uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.can_manage_unit_permission(uuid,text) to authenticated;

create function toolbox_private.lock_unit_permission(p_unit_id uuid,p_permission text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,p_permission),false) then
  raise exception 'Unit administration permission required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,p_permission),false) then
  raise exception 'Unit administration permission required';end if;
end;$$;
revoke all on function toolbox_private.lock_unit_permission(uuid,text) from public,anon,authenticated,service_role;

create function public.get_toolbox_unit_admin_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; site boolean;
begin
 site:=toolbox_private.has_staff_access(p_unit_id,true);
 if not site and not toolbox_private.has_unit_admin_access(p_unit_id) then
  raise exception 'Administrator access required';end if;
 select jsonb_object_agg(code,coalesce(o.enabled,true)) into result
 from unnest(array['members','patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement']) code
 left join toolbox_private.unit_admin_permission_overrides o on o.unit_id=p_unit_id and o.permission_code=code;
 return jsonb_build_object('site_admin',site,'can_edit',toolbox_private.has_site_admin_access(p_unit_id),
   'permissions',result,'history',case when site then coalesce((
     select jsonb_agg(to_jsonb(h) order by h.occurred_at desc) from (
      select l.occurred_at,l.action,coalesce(p.display_name,'Account') as actor_name,
       coalesce(m.display_name,'') as member_name,coalesce(l.details,'{}'::jsonb) as details
      from public.audit_logs l left join public.profiles p on p.id=l.actor_profile_id
      left join public.members m on m.id=l.entity_id and m.unit_id=l.unit_id
      where l.unit_id=p_unit_id and l.action in ('role.granted.unit_admin','role.revoked.unit_admin','permission.unit_admin.updated')
      order by l.occurred_at desc limit 50
     ) h),'[]'::jsonb) else '[]'::jsonb end);
end;$$;
revoke all on function public.get_toolbox_unit_admin_permissions(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_unit_admin_permissions(uuid) to authenticated;

create function public.set_toolbox_unit_admin_permission(p_unit_id uuid,p_permission text,p_expected_enabled boolean,p_enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare previous boolean;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_permission not in ('patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement') or p_permission is null or p_enabled is null or p_expected_enabled is null then
  raise exception 'Invalid or protected permission';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select coalesce((select enabled from toolbox_private.unit_admin_permission_overrides where unit_id=p_unit_id and permission_code=p_permission),true) into previous;
 if previous is distinct from p_expected_enabled then raise exception 'Permission changed; refresh before editing';end if;
 if previous=p_enabled then return;end if;
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled)
  values(p_unit_id,p_permission,p_enabled) on conflict(unit_id,permission_code) do update set enabled=excluded.enabled;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'permission.unit_admin.updated','unit',p_unit_id,
   jsonb_build_object('permission',p_permission,'enabled',p_enabled));
end;$$;
revoke all on function public.set_toolbox_unit_admin_permission(uuid,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_toolbox_unit_admin_permission(uuid,text,boolean,boolean) to authenticated;

-- Delegated administrators cannot modify privileged accounts, even through
-- member lifecycle, family or position RPCs. Check OLD and NEW.
create function toolbox_private.guard_unit_admin_target()
returns trigger language plpgsql security definer set search_path='' as $$
declare rec jsonb; u uuid; actor uuid:=auth.uid(); target uuid; member_target uuid; member_key text;
begin
 for rec in select value from jsonb_array_elements(jsonb_build_array(
   case when tg_op='INSERT' then null else to_jsonb(old) end,
   case when tg_op='DELETE' then null else to_jsonb(new) end))
 loop
  if rec is null or rec='null'::jsonb then continue;end if;
  u:=(rec->>'unit_id')::uuid;
  if actor is null or toolbox_private.has_staff_access(u,true) or not exists(
   select 1 from public.user_roles r where r.unit_id=u and r.profile_id=actor and r.role_code='unit_admin') then continue;end if;
  target:=null;
  if tg_table_name in ('user_roles','member_accounts','access_requests') then
   target:=(rec->>'profile_id')::uuid;
  else
   member_key:=case tg_table_name when 'members' then 'id' when 'family_relationships' then 'adult_member_id' else 'member_id' end;
   member_target:=(rec->>member_key)::uuid;
   select ma.profile_id into target from public.member_accounts ma where ma.unit_id=u and ma.member_id=member_target;
  end if;
  if (tg_table_name='user_roles' and rec->>'role_code' in ('admin','unit_admin'))
    or target=actor or exists(select 1 from public.user_roles r where r.unit_id=u and r.profile_id=target and r.role_code in ('admin','unit_admin')) then
   raise exception 'Privileged account is protected; contact a Site Admin';
  end if;
 end loop;
 if tg_op='DELETE' then return old;end if;
 return new;
end;$$;
revoke all on function toolbox_private.guard_unit_admin_target() from public,anon,authenticated,service_role;
create trigger unit_admin_target_guard before insert or update or delete on public.members
 for each row execute function toolbox_private.guard_unit_admin_target();
create trigger unit_admin_target_guard before insert or update or delete on public.member_accounts
 for each row execute function toolbox_private.guard_unit_admin_target();
create trigger unit_admin_target_guard before insert or update or delete on public.user_roles
 for each row execute function toolbox_private.guard_unit_admin_target();
create trigger unit_admin_target_guard before insert or update or delete on public.access_requests
 for each row execute function toolbox_private.guard_unit_admin_target();
create trigger unit_admin_target_guard before insert or update or delete on public.family_relationships
 for each row execute function toolbox_private.guard_unit_admin_target();
create trigger unit_admin_target_guard before insert or update or delete on public.toolbox_adult_positions
 for each row execute function toolbox_private.guard_unit_admin_target();

alter policy member_accounts_read_admin on public.member_accounts
 using (toolbox_private.can_manage_unit_permission(unit_id,'members'));
alter policy family_relationships_read_admin on public.family_relationships
 using (toolbox_private.can_manage_unit_permission(unit_id,'members'));
alter policy user_roles_read_admin on public.user_roles
 using (toolbox_private.can_manage_unit_permission(unit_id,'members'));
alter policy access_requests_read_admin on public.access_requests
 using (toolbox_private.can_manage_unit_permission(unit_id,'members'));
alter policy profiles_read_admin on public.profiles using (
 exists(select 1 from public.user_roles ur where ur.profile_id=profiles.id and toolbox_private.can_manage_unit_permission(ur.unit_id,'members'))
 or exists(select 1 from public.access_requests ar where ar.profile_id=profiles.id and toolbox_private.can_manage_unit_permission(ar.unit_id,'members')));

-- Delegate: 20261127001100_admin_member_management.sql / members
create or replace function public.create_toolbox_member(
    p_unit_id uuid, p_display_name text, p_member_type text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member_id uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');

    if p_display_name is null or length(btrim(p_display_name)) not between 1 and 100 then
        raise exception 'Enter a valid member name';
    end if;
    if p_member_type is null or p_member_type not in ('adult', 'youth') then
        raise exception 'Invalid member type';
    end if;

    insert into public.members (unit_id, display_name, member_type)
    values (p_unit_id, btrim(p_display_name), p_member_type)
    returning id into v_member_id;

    insert into public.audit_logs (
        unit_id, actor_profile_id, action, entity_type, entity_id
    )
    values (p_unit_id, v_actor, 'member.created', 'member', v_member_id);

    return v_member_id;
end;
$$;

-- Delegate: 20261127001300_admin_selected_roles.sql / members
create or replace function public.list_toolbox_access_requests(p_unit_id uuid)
returns table (
    request_id uuid, applicant_name text, applicant_email text,
    email_verified boolean, requested_role text, request_status text,
    requested_at timestamptz, linked_member_id uuid
)
language plpgsql stable security definer set search_path = ''
as $$
begin
    if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    return query
    select ar.id, pr.display_name, u.email::text,
           (u.email_confirmed_at is not null and u.email is not null),
           ar.assigned_role, ar.status, ar.requested_at, ma.member_id
    from public.access_requests ar
    join public.profiles pr on pr.id = ar.profile_id
    join auth.users u on u.id = ar.profile_id
    left join public.member_accounts ma on ma.profile_id = ar.profile_id and ma.unit_id = ar.unit_id
    where ar.unit_id = p_unit_id
    order by (ar.status = 'pending') desc, ar.requested_at desc, ar.id
    limit 100;
end;
$$;

-- Delegate: 20261127001200_member_lifecycle.sql / members
create or replace function public.update_toolbox_member_name(
    p_unit_id uuid, p_member_id uuid, p_display_name text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');

    if p_display_name is null or length(btrim(p_display_name)) not between 1 and 100 then
        raise exception 'Enter a valid member name';
    end if;

    update public.members
    set display_name = btrim(p_display_name)
    where unit_id = p_unit_id and id = p_member_id;
    if not found then
        raise exception 'Member unavailable';
    end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id)
    values (p_unit_id, v_actor, 'member.name_updated', 'member', p_member_id);
end;
$$;

-- Delegate: 20261127001200_member_lifecycle.sql / members
create or replace function public.revoke_toolbox_member_role(
    p_unit_id uuid, p_member_id uuid, p_role_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if p_role_code is null or p_role_code not in ('leader','parent','scout') then
        raise exception 'Role cannot be revoked through this function';
    end if;

    -- Same member lock used by account approval and membership status changes.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_member_id
    for update;
    if not found then
        raise exception 'Member unavailable';
    end if;

    select ma.profile_id into v_profile
    from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;
    if not found then
        raise exception 'Member has no linked account';
    end if;

    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.unit_id = p_unit_id and ur.profile_id = v_profile
          and ur.role_code = 'admin'
    ) then
        raise exception 'Administrator account is protected';
    end if;

    delete from public.user_roles
    where unit_id = p_unit_id and profile_id = v_profile
      and role_code = p_role_code;
    if not found then
        raise exception 'Role not assigned';
    end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id)
    values (p_unit_id, v_actor, 'role.revoked.' || p_role_code, 'member', p_member_id);
end;
$$;

-- Delegate: 20261127001410_parent_lifecycle_safeguards.sql / members
create or replace function public.set_toolbox_member_active(
    p_unit_id uuid, p_member_id uuid, p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member public.members%rowtype;
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if p_active is null then
        raise exception 'Invalid membership status';
    end if;

    select m.* into v_member
    from public.members m
    where m.unit_id = p_unit_id and m.id = p_member_id
    for update;
    if not found then
        raise exception 'Member unavailable';
    end if;

    select ma.profile_id into v_profile
    from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;

    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.unit_id = p_unit_id and ur.profile_id = v_profile
          and ur.role_code = 'admin'
    ) then
        raise exception 'Administrator membership is protected';
    end if;

    if v_member.active = p_active and p_active then
        return;
    end if;

    -- Also clear stale roles before reactivation. Reapproval is required.
    delete from public.user_roles
    where unit_id = p_unit_id and profile_id = v_profile;

    update public.members set active = p_active
    where unit_id = p_unit_id and id = p_member_id;

    -- Keep the family links for history, but never keep a parent role
    -- when the last linked active Scout has become inactive.
    if not p_active and v_member.member_type = 'youth' then
        with revoked as (
            delete from public.user_roles ur
            using public.member_accounts ma, public.family_relationships fr
            where fr.unit_id = p_unit_id
              and fr.scout_member_id = p_member_id
              and ma.unit_id = fr.unit_id
              and ma.member_id = fr.adult_member_id
              and ur.unit_id = ma.unit_id
              and ur.profile_id = ma.profile_id
              and ur.role_code = 'parent'
              and not exists (
                  select 1 from public.family_relationships remaining
                  join public.members child
                    on child.unit_id = remaining.unit_id
                   and child.id = remaining.scout_member_id
                  where remaining.unit_id = fr.unit_id
                    and remaining.adult_member_id = fr.adult_member_id
                    and child.active
              )
            returning ma.member_id
        )
        insert into public.audit_logs
            (unit_id, actor_profile_id, action, entity_type, entity_id, details)
        select p_unit_id, v_actor, 'role.revoked.parent', 'member', member_id,
            jsonb_build_object('reason','no_active_linked_scout',
                               'scout_member_id',p_member_id)
        from revoked;
    end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id)
    values (p_unit_id, v_actor,
        case when p_active then 'member.reactivated' else 'member.deactivated' end,
        'member', p_member_id);
end;
$$;

-- Delegate: 20261127001410_parent_lifecycle_safeguards.sql / members
create or replace function public.set_toolbox_family_relationship(
    p_unit_id uuid,
    p_adult_member_id uuid,
    p_scout_member_id uuid,
    p_relationship_type text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_old_type text;
begin
    if v_actor is null
       or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');

    if p_relationship_type is null
       or p_relationship_type not in ('parent','guardian') then
        raise exception 'Invalid relationship type';
    end if;

    -- Use the same adult-member lock as role grant and approval.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_adult_member_id
      and member_type = 'adult' and active
    for update;
    if not found then
        raise exception 'Select an active adult in this unit';
    end if;

    perform 1 from public.members
    where unit_id = p_unit_id and id = p_scout_member_id
      and member_type = 'youth' and active
    for update;
    if not found then
        raise exception 'Select an active Scout in this unit';
    end if;

    select relationship_type into v_old_type
    from public.family_relationships
    where unit_id = p_unit_id
      and adult_member_id = p_adult_member_id
      and scout_member_id = p_scout_member_id;

    if v_old_type = p_relationship_type then return; end if;

    insert into public.family_relationships
        (unit_id, adult_member_id, scout_member_id, relationship_type)
    values (p_unit_id, p_adult_member_id, p_scout_member_id, p_relationship_type)
    on conflict (unit_id, adult_member_id, scout_member_id)
    do update set relationship_type = excluded.relationship_type;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id, details)
    values (
        p_unit_id, v_actor,
        case when v_old_type is null then 'family.linked' else 'family.updated' end,
        'member', p_adult_member_id,
        jsonb_build_object('scout_member_id', p_scout_member_id,
                           'previous_relationship_type', v_old_type,
                           'relationship_type', p_relationship_type)
    );
end;
$$;

-- Delegate: 20261127001410_parent_lifecycle_safeguards.sql / members
create or replace function public.remove_toolbox_family_relationship(
    p_unit_id uuid,
    p_adult_member_id uuid,
    p_scout_member_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_old_type text;
    v_profile uuid;
begin
    if v_actor is null
       or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');

    -- Permit removing historical links even when a member is inactive.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_adult_member_id
      and member_type = 'adult'
    for update;
    if not found then raise exception 'Adult member unavailable'; end if;

    delete from public.family_relationships
    where unit_id = p_unit_id
      and adult_member_id = p_adult_member_id
      and scout_member_id = p_scout_member_id
    returning relationship_type into v_old_type;

    if not found then raise exception 'Family relationship unavailable'; end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id, details)
    values (p_unit_id, v_actor, 'family.unlinked', 'member', p_adult_member_id,
        jsonb_build_object('scout_member_id', p_scout_member_id,
                           'previous_relationship_type', v_old_type));

    -- If no active linked Scout remains, remove only the parent role.
    -- Preserve any independently assigned leader or administrator role.
    if not exists (
        select 1 from public.family_relationships fr
        join public.members child on child.unit_id = fr.unit_id
          and child.id = fr.scout_member_id
        where fr.unit_id = p_unit_id
          and fr.adult_member_id = p_adult_member_id and child.active
    ) then
        select profile_id into v_profile from public.member_accounts
        where unit_id = p_unit_id and member_id = p_adult_member_id;

        delete from public.user_roles
        where unit_id = p_unit_id and profile_id = v_profile and role_code = 'parent';

        if found then
            insert into public.audit_logs
                (unit_id, actor_profile_id, action, entity_type, entity_id, details)
            values (p_unit_id, v_actor, 'role.revoked.parent', 'member',
                    p_adult_member_id,
                    jsonb_build_object('reason','no_active_linked_scout'));
        end if;
    end if;
end;
$$;

-- Delegate: 20261127001410_parent_lifecycle_safeguards.sql / members
create or replace function public.review_toolbox_access(
    p_request_id uuid,
    p_approve boolean,
    p_member_id uuid,
    p_assigned_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_request public.access_requests%rowtype;
    v_member public.members%rowtype;
    v_unit uuid;
begin
    if v_actor is null or p_approve is null then
        raise exception 'Invalid review';
    end if;

    select ar.unit_id into v_unit
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members');
    if not found then
        raise exception 'Request unavailable or access denied';
    end if;
    perform toolbox_private.lock_unit_permission(v_unit,'members');

    select ar.* into v_request
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members')
    for update;

    if not found then
        raise exception 'Request unavailable or access denied';
    end if;

    if v_request.profile_id = v_actor
        or v_request.status <> 'pending'
    then
        raise exception 'Request cannot be reviewed';
    end if;

    if not p_approve and p_assigned_role is not null then
        raise exception 'Denied requests cannot assign a role';
    end if;

    if p_approve then
        if p_assigned_role = 'scout' then
            raise exception 'Scout account assignment is not enabled pending consent safeguards';
        end if;
        if p_assigned_role is null or p_assigned_role not in ('leader','parent','scout') then
            raise exception 'Administrator must select a valid role';
        end if;
        -- Serialize approvals for the same account.
        perform 1 from public.profiles
        where id = v_request.profile_id
        for update;

        if not exists (
            select 1 from auth.users u
            where u.id = v_request.profile_id
              and u.email is not null
              and u.email_confirmed_at is not null
        ) then
            raise exception 'Applicant must have a verified email';
        end if;

        select m.* into v_member
        from public.members m
        where m.id = p_member_id
          and m.unit_id = v_request.unit_id
          and m.active
        for update;

        if not found then
            raise exception 'Select an active member in this unit';
        end if;

        if not (
            (p_assigned_role = 'scout'
                and v_member.member_type = 'youth')
            or
            (p_assigned_role in ('parent', 'leader')
                and v_member.member_type = 'adult')
        ) then
            raise exception 'Member type does not match role';
        end if;

        if p_assigned_role = 'parent'
            and not exists (
                select 1
                from public.family_relationships fr
                join public.members child
                  on child.unit_id = fr.unit_id
                 and child.id = fr.scout_member_id
                where fr.unit_id = v_request.unit_id
                  and fr.adult_member_id = v_member.id
                  and child.active
            )
        then
            raise exception 'Verified family relationship required';
        end if;

        insert into public.member_accounts (
            profile_id, unit_id, member_id
        )
        values (
            v_request.profile_id, v_request.unit_id, v_member.id
        )
        on conflict (profile_id, unit_id) do nothing;

        if not exists (
            select 1 from public.member_accounts ma
            where ma.profile_id = v_request.profile_id
              and ma.unit_id = v_request.unit_id
              and ma.member_id = v_member.id
        ) then
            raise exception 'Account is linked to a different member';
        end if;

        insert into public.user_roles (
            profile_id, unit_id, role_code
        )
        values (
            v_request.profile_id, v_request.unit_id,
            p_assigned_role
        )
        on conflict (profile_id, unit_id, role_code) do nothing;
    end if;

    if p_approve then
        insert into public.audit_logs (unit_id, actor_profile_id, action, entity_type, entity_id)
        values (v_request.unit_id, v_actor, 'role.granted.' || p_assigned_role, 'member', p_member_id);
    end if;

    update public.access_requests
    set status = case when p_approve then 'approved' else 'denied' end,
        assigned_role = case when p_approve then p_assigned_role else null end,
        reviewed_at = clock_timestamp(),
        reviewed_by = v_actor
    where id = v_request.id;

    insert into public.audit_logs (
        unit_id, actor_profile_id, action, entity_type, entity_id
    )
    values (
        v_request.unit_id, v_actor,
        case when p_approve then 'access.approved' else 'access.denied' end,
        'access_request', v_request.id
    );
end;
$$;

-- Delegate: 20261129004900_scout_account_pilot.sql / members
create or replace function public.record_toolbox_scout_consent(
    p_unit_id uuid, p_scout_member_id uuid, p_adult_member_id uuid,
    p_confirmed boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_event uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');

    if p_confirmed is null then raise exception 'Consent decision required'; end if;

    if not exists (
        select 1 from public.members
        where unit_id=p_unit_id and id=p_scout_member_id and member_type='youth'
          and (active or not p_confirmed)
    ) then raise exception 'Select an eligible Scout in this unit'; end if;

    if not exists (
        select 1 from public.members
        where unit_id=p_unit_id and id=p_adult_member_id and member_type='adult'
          and (active or not p_confirmed)
    ) then raise exception 'Select an eligible adult in this unit'; end if;

    if p_confirmed and not exists (
        select 1 from public.family_relationships
        where unit_id=p_unit_id and scout_member_id=p_scout_member_id
          and adult_member_id=p_adult_member_id
    ) then raise exception 'Verified family relationship required'; end if;

    -- Withdrawal can be recorded for a previously confirmed pair even if
    -- the relationship has since been removed or either member deactivated.
    if not p_confirmed and not exists (
        select 1 from toolbox_private.scout_account_consent_events
        where unit_id=p_unit_id and scout_member_id=p_scout_member_id
          and adult_member_id=p_adult_member_id and decision='confirmed'
    ) then raise exception 'No prior account consent for this relationship'; end if;

    insert into toolbox_private.scout_account_consent_events
        (unit_id,scout_member_id,adult_member_id,decision,notice_version,recorded_by)
    values (p_unit_id,p_scout_member_id,p_adult_member_id,
        case when p_confirmed then 'confirmed' else 'withdrawn' end,
        'scout-account-pilot-v1',v_actor)
    returning id into v_event;

    insert into public.audit_logs
        (unit_id,actor_profile_id,action,entity_type,entity_id,details)
    values (p_unit_id,v_actor,
        case when p_confirmed then 'consent.account_confirmed' else 'consent.account_withdrawn' end,
        'member',p_scout_member_id,
        jsonb_build_object('consent_event_id',v_event,'adult_member_id',p_adult_member_id,
                           'notice_version','scout-account-pilot-v1'));

    -- No access is granted here. Defensive removal on withdrawal.
    if not p_confirmed then
        delete from public.user_roles ur using public.member_accounts ma
        where ma.unit_id=p_unit_id and ma.member_id=p_scout_member_id
          and ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
          and ur.role_code='scout';
        if found then
            insert into public.audit_logs
                (unit_id,actor_profile_id,action,entity_type,entity_id,details)
            values (p_unit_id,v_actor,'role.revoked.scout','member',p_scout_member_id,
                jsonb_build_object('reason','guardian_consent_withdrawn'));
        end if;
    end if;
    return v_event;
end;
$$;

-- Delegate: 20261129004900_scout_account_pilot.sql / members
create or replace function public.list_toolbox_scout_consent(
    p_unit_id uuid,
    p_scout_member_id uuid,
    p_offset integer default 0
)
returns table (
    event_id uuid,
    adult_member_id uuid,
    adult_name text,
    decision text,
    notice_version text,
    recorded_at timestamptz,
    recorded_by uuid,
    currently_linked boolean,
    adult_active boolean,
    scout_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null
       or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    if p_offset is null or p_offset < 0 then
        raise exception 'Invalid history offset';
    end if;
    if not exists (
        select 1 from public.members m
        where m.unit_id=p_unit_id and m.id=p_scout_member_id
          and m.member_type='youth'
    ) then
        raise exception 'Scout unavailable in this unit';
    end if;

    -- Historical events remain visible to admins after unlink/deactivation.
    -- Return only one Scout's history, never the full private consent table.
    -- A page contains at most 100 records; request subsequent pages as needed.
    return query
    select e.id, e.adult_member_id, a.display_name, e.decision,
           e.notice_version, e.recorded_at, e.recorded_by,
           exists (
               select 1 from public.family_relationships fr
               where fr.unit_id=e.unit_id
                 and fr.adult_member_id=e.adult_member_id
                 and fr.scout_member_id=e.scout_member_id
           ),
           a.active, s.active
    from toolbox_private.scout_account_consent_events e
    join public.members a
      on a.unit_id=e.unit_id and a.id=e.adult_member_id
    join public.members s
      on s.unit_id=e.unit_id and s.id=e.scout_member_id
    where e.unit_id=p_unit_id and e.scout_member_id=p_scout_member_id
    order by e.recorded_at desc,e.id desc
    limit 100 offset p_offset;
end;
$$;

-- Delegate: 20261129004900_scout_account_pilot.sql / members
create or replace function public.grant_toolbox_scout_role(
    p_unit_id uuid, p_member_id uuid, p_role_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member public.members%rowtype;
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if p_role_code is distinct from 'scout' then
        raise exception 'Invalid role';
    end if;
    select m.* into v_member from public.members m
    where m.unit_id = p_unit_id and m.id = p_member_id and m.active
    for update;
    if not found then raise exception 'Select an active member in this unit'; end if;
    select ma.profile_id into v_profile from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;
    if not found then raise exception 'Member has no linked account'; end if;
    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.profile_id = v_profile and ur.unit_id = p_unit_id and ur.role_code = 'admin'
    ) then raise exception 'Administrator account is protected'; end if;
    if not exists (
        select 1 from auth.users u
        where u.id = v_profile and u.email is not null and u.email_confirmed_at is not null
    ) then raise exception 'Applicant must have a verified email'; end if;
    if not ((p_role_code = 'scout' and v_member.member_type = 'youth')
        or (p_role_code in ('parent','leader') and v_member.member_type = 'adult')) then
        raise exception 'Member type does not match role';
    end if;
    if p_role_code = 'parent' and not exists (
        select 1 from public.family_relationships fr
        join public.members child on child.unit_id = fr.unit_id and child.id = fr.scout_member_id
        where fr.unit_id = p_unit_id and fr.adult_member_id = p_member_id and child.active
    ) then raise exception 'Verified family relationship required'; end if;

    if p_role_code = 'scout' and not toolbox_private.scout_account_consent_valid(p_unit_id,p_member_id) then
        raise exception 'Verified parent or guardian permission required';
    end if;
    insert into public.user_roles (profile_id,unit_id,role_code)
    values (v_profile,p_unit_id,p_role_code)
    on conflict (profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs (unit_id,actor_profile_id,action,entity_type,entity_id)
        values (p_unit_id,v_actor,'role.granted.' || p_role_code,'member',p_member_id);
    end if;
end;
$$;

-- Delegate: 20261129004900_scout_account_pilot.sql / members
create or replace function public.review_toolbox_scout_access(
    p_request_id uuid,
    p_approve boolean,
    p_member_id uuid,
    p_assigned_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_request public.access_requests%rowtype;
    v_member public.members%rowtype;
    v_unit uuid;
begin
    if v_actor is null or p_approve is null then
        raise exception 'Invalid review';
    end if;

    select ar.unit_id into v_unit
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members');
    if not found then
        raise exception 'Request unavailable or access denied';
    end if;
    perform toolbox_private.lock_unit_permission(v_unit,'members');

    select ar.* into v_request
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members')
    for update;

    if not found then
        raise exception 'Request unavailable or access denied';
    end if;

    if v_request.profile_id = v_actor
        or v_request.status <> 'pending'
    then
        raise exception 'Request cannot be reviewed';
    end if;

    if not p_approve and p_assigned_role is not null then
        raise exception 'Denied requests cannot assign a role';
    end if;

    if p_approve is distinct from true then raise exception 'Scout approval requires confirmation'; end if;
    if p_approve then
        if p_assigned_role is distinct from 'scout' then
            raise exception 'Administrator must select a valid role';
        end if;
        -- Serialize approvals for the same account.
        perform 1 from public.profiles
        where id = v_request.profile_id
        for update;

        if not exists (
            select 1 from auth.users u
            where u.id = v_request.profile_id
              and u.email is not null
              and u.email_confirmed_at is not null
        ) then
            raise exception 'Applicant must have a verified email';
        end if;

        select m.* into v_member
        from public.members m
        where m.id = p_member_id
          and m.unit_id = v_request.unit_id
          and m.active
        for update;

        if not found then
            raise exception 'Select an active member in this unit';
        end if;

        if not (
            (p_assigned_role = 'scout'
                and v_member.member_type = 'youth')
            or
            (p_assigned_role in ('parent', 'leader')
                and v_member.member_type = 'adult')
        ) then
            raise exception 'Member type does not match role';
        end if;

        if p_assigned_role = 'parent'
            and not exists (
                select 1
                from public.family_relationships fr
                join public.members child
                  on child.unit_id = fr.unit_id
                 and child.id = fr.scout_member_id
                where fr.unit_id = v_request.unit_id
                  and fr.adult_member_id = v_member.id
                  and child.active
            )
        then
            raise exception 'Verified family relationship required';
        end if;

        if p_assigned_role = 'scout' and not toolbox_private.scout_account_consent_valid(v_request.unit_id,v_member.id) then
            raise exception 'Verified parent or guardian permission required';
        end if;
        insert into public.member_accounts (
            profile_id, unit_id, member_id
        )
        values (
            v_request.profile_id, v_request.unit_id, v_member.id
        )
        on conflict (profile_id, unit_id) do nothing;

        if not exists (
            select 1 from public.member_accounts ma
            where ma.profile_id = v_request.profile_id
              and ma.unit_id = v_request.unit_id
              and ma.member_id = v_member.id
        ) then
            raise exception 'Account is linked to a different member';
        end if;

        insert into public.user_roles (
            profile_id, unit_id, role_code
        )
        values (
            v_request.profile_id, v_request.unit_id,
            p_assigned_role
        )
        on conflict (profile_id, unit_id, role_code) do nothing;
    end if;

    if p_approve then
        insert into public.audit_logs (unit_id, actor_profile_id, action, entity_type, entity_id)
        values (v_request.unit_id, v_actor, 'role.granted.' || p_assigned_role, 'member', p_member_id);
    end if;

    update public.access_requests
    set status = case when p_approve then 'approved' else 'denied' end,
        assigned_role = case when p_approve then p_assigned_role else null end,
        reviewed_at = clock_timestamp(),
        reviewed_by = v_actor
    where id = v_request.id;

    insert into public.audit_logs (
        unit_id, actor_profile_id, action, entity_type, entity_id
    )
    values (
        v_request.unit_id, v_actor,
        case when p_approve then 'access.approved' else 'access.denied' end,
        'access_request', v_request.id
    );
end;
$$;

-- Delegate: 20261201009400_parent_before_scout.sql / members
create or replace function public.grant_toolbox_member_role(
    p_unit_id uuid, p_member_id uuid, p_role_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member public.members%rowtype;
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if p_role_code = 'scout' then
        raise exception 'Scout account assignment is not enabled pending consent safeguards';
    end if;
    if p_role_code is null or p_role_code not in ('leader','parent','scout') then
        raise exception 'Invalid role';
    end if;
    select m.* into v_member from public.members m
    where m.unit_id = p_unit_id and m.id = p_member_id and m.active
    for update;
    if not found then raise exception 'Select an active member in this unit'; end if;
    select ma.profile_id into v_profile from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;
    if not found then raise exception 'Member has no linked account'; end if;
    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.profile_id = v_profile and ur.unit_id = p_unit_id and ur.role_code = 'admin'
    ) then raise exception 'Administrator account is protected'; end if;
    if not exists (
        select 1 from auth.users u
        where u.id = v_profile and u.email is not null and u.email_confirmed_at is not null
    ) then raise exception 'Applicant must have a verified email'; end if;
    if not ((p_role_code = 'scout' and v_member.member_type = 'youth')
        or (p_role_code in ('parent','leader') and v_member.member_type = 'adult')) then
        raise exception 'Member type does not match role';
    end if;
    -- Parent role may precede the verified family link. Scout-specific access
    -- remains controlled by the active family relationship in each data policy.

    insert into public.user_roles (profile_id,unit_id,role_code)
    values (v_profile,p_unit_id,p_role_code)
    on conflict (profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs (unit_id,actor_profile_id,action,entity_type,entity_id)
        values (p_unit_id,v_actor,'role.granted.' || p_role_code,'member',p_member_id);
    end if;
end;
$$;

-- Delegate: 20261201009400_parent_before_scout.sql / members
create or replace function public.approve_toolbox_member_request(
 p_request_id uuid,p_role text,p_member_id uuid,p_member_name text,
 p_related_member_id uuid,p_related_name text,p_relationship_type text,
 p_guardian_confirmed boolean,p_identity_verified boolean
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_unit uuid;
 v_request public.access_requests%rowtype;
 v_member public.members%rowtype;
 v_related public.members%rowtype;
 v_type text;
 v_related_type text;
 v_adult uuid;
 v_scout uuid;
 v_name text;
 v_existing uuid;
begin
 if v_actor is null or p_identity_verified is distinct from true or p_role is null
 or p_role not in ('leader','parent','scout') then raise exception 'Verify identity and select a valid role';end if;
 select ar.unit_id into v_unit from public.access_requests ar
 join public.units u on u.id=ar.unit_id and u.slug='troop-120'
 where ar.id=p_request_id and toolbox_private.can_manage_unit_permission(ar.unit_id,'members');
 if not found then raise exception 'Request unavailable or access denied';end if;
 perform toolbox_private.lock_unit_permission(v_unit,'members');
 select * into v_request from public.access_requests ar where ar.id=p_request_id and ar.unit_id=v_unit
 and toolbox_private.can_manage_unit_permission(v_unit,'members') for update;
 if not found or v_request.profile_id=v_actor or v_request.status<>'pending' then raise exception 'Request cannot be reviewed';end if;
 perform 1 from public.profiles where id=v_request.profile_id for update;
 if not found then raise exception 'Applicant profile unavailable';end if;
 if not exists(select 1 from auth.users u where u.id=v_request.profile_id and u.email is not null and u.email_confirmed_at is not null)
 then raise exception 'Applicant must have a verified email';end if;
 v_type:=case when p_role='scout' then 'youth' else 'adult' end;
 select ma.member_id into v_existing from public.member_accounts ma where ma.unit_id=v_unit and ma.profile_id=v_request.profile_id;
 if v_existing is not null and p_member_id is distinct from v_existing then raise exception 'Account is already linked to a member';end if;
 if p_member_id is not null then
  select * into v_member from public.members m where m.id=p_member_id and m.unit_id=v_unit and m.active and m.member_type=v_type for update;
  if not found then raise exception 'Select an active member matching the role';end if;
  if exists(select 1 from public.member_accounts ma where ma.unit_id=v_unit and ma.member_id=v_member.id and ma.profile_id<>v_request.profile_id)
  then raise exception 'Member is already linked to a different account';end if;
 else
  v_name:=btrim(coalesce(p_member_name,''));
  if char_length(v_name) not between 1 and 100 then raise exception 'Enter a verified member name';end if;
  insert into public.members(unit_id,display_name,member_type,active) values(v_unit,v_name,v_type,true) returning * into v_member;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(v_unit,v_actor,'member.created.onboarding','member',v_member.id);
 end if;
 if p_role='leader' then
  if p_related_member_id is not null or nullif(btrim(coalesce(p_related_name,'')),'') is not null or p_guardian_confirmed is true then
   raise exception 'Family details are not needed for adult leader approval';end if;
 else
  v_related_type:=case when p_role='scout' then 'adult' else 'youth' end;
  if p_related_member_id is not null or nullif(btrim(coalesce(p_related_name,'')),'') is not null then
   if p_relationship_type is null or p_relationship_type not in ('parent','guardian') then raise exception 'Select the verified family relationship';end if;
   if p_role='scout' and p_guardian_confirmed is distinct from true then raise exception 'Verified parent or guardian permission required';end if;
   if p_related_member_id is not null then
    select * into v_related from public.members m where m.id=p_related_member_id and m.unit_id=v_unit and m.active and m.member_type=v_related_type for update;
    if not found then raise exception 'Select an active related member';end if;
   else
    v_name:=btrim(coalesce(p_related_name,''));
    if char_length(v_name) not between 1 and 100 then raise exception 'Enter a verified related member name';end if;
    insert into public.members(unit_id,display_name,member_type,active) values(v_unit,v_name,v_related_type,true) returning * into v_related;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
     values(v_unit,v_actor,'member.created.onboarding','member',v_related.id);
   end if;
   v_adult:=case when p_role='scout' then v_related.id else v_member.id end;
   v_scout:=case when p_role='scout' then v_member.id else v_related.id end;
   if exists(select 1 from public.family_relationships fr where fr.unit_id=v_unit and fr.adult_member_id=v_adult and fr.scout_member_id=v_scout and fr.relationship_type<>p_relationship_type)
    then raise exception 'Existing family relationship differs; verify it in Accounts and Members';end if;
   if not exists(select 1 from public.family_relationships fr where fr.unit_id=v_unit and fr.adult_member_id=v_adult and fr.scout_member_id=v_scout) then
    insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(v_unit,v_adult,v_scout,p_relationship_type);
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
     values(v_unit,v_actor,'family.linked.onboarding','member',v_scout,jsonb_build_object('adult_member_id',v_adult,'relationship_type',p_relationship_type));
   end if;
   if p_role='scout' then perform public.record_toolbox_scout_consent(v_unit,v_scout,v_adult,true);end if;
  end if;
  -- An adult may be approved as a Parent before their Scout is registered.
  -- When related details are supplied, all existing verification remains required.
  if p_role='scout' and not toolbox_private.scout_account_consent_valid(v_unit,v_member.id) then raise exception 'Verified parent or guardian permission required';end if;
 end if;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(v_request.profile_id,v_unit,v_member.id)
 on conflict(profile_id,unit_id) do nothing;
 if not exists(select 1 from public.member_accounts ma where ma.profile_id=v_request.profile_id and ma.unit_id=v_unit and ma.member_id=v_member.id)
  then raise exception 'Account is already linked to a member';end if;
 insert into public.user_roles(profile_id,unit_id,role_code) values(v_request.profile_id,v_unit,p_role)
 on conflict(profile_id,unit_id,role_code) do nothing;
 update public.access_requests set status='approved',assigned_role=p_role,reviewed_at=clock_timestamp(),reviewed_by=v_actor where id=p_request_id;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(v_unit,v_actor,'role.granted.'||p_role,'member',v_member.id),
       (v_unit,v_actor,'access.approved','access_request',p_request_id);
 return v_member.id;
end;$$;

-- Delegate: 20261128002400_patrol_meal_planning.sql / patrols
create or replace function public.save_toolbox_patrol(p_unit_id uuid,p_patrol_id uuid,p_name text,p_active boolean)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_name text:=btrim(p_name);
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'patrols');
  if v_name is null or char_length(v_name) not between 1 and 100 or v_name ~ '[[:cntrl:]]' or p_active is null
  then raise exception 'Invalid patrol'; end if;
  if p_patrol_id is null then
    insert into public.patrols(unit_id,name,active) values(p_unit_id,v_name,p_active) returning id into v_id;
  else
    update public.patrols set name=v_name,active=p_active where unit_id=p_unit_id and id=p_patrol_id returning id into v_id;
    if not found then raise exception 'Patrol unavailable'; end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_patrol_id is null then 'patrol.created' else 'patrol.updated' end,'patrol',v_id);
  return v_id;
end $$;

-- Delegate: 20261128002400_patrol_meal_planning.sql / patrols
create or replace function public.assign_toolbox_patrol(p_unit_id uuid,p_member_id uuid,p_patrol_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'patrols');
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
  then raise exception 'Active Scout required'; end if;
  if p_patrol_id is null then
    delete from public.patrol_members where unit_id=p_unit_id and member_id=p_member_id;
  else
    if not exists(select 1 from public.patrols where unit_id=p_unit_id and id=p_patrol_id and active)
    then raise exception 'Active patrol required'; end if;
    insert into public.patrol_members(unit_id,member_id,patrol_id)
    values(p_unit_id,p_member_id,p_patrol_id)
    on conflict(unit_id,member_id) do update set patrol_id=excluded.patrol_id,assigned_at=clock_timestamp();
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'patrol.assignment_updated','member',p_member_id);
end $$;

-- Delegate: 20261128002500_meal_plan_patrol_access.sql / patrols
create or replace function toolbox_private.can_edit_meal_patrol(p_unit_id uuid,p_patrol_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
  select auth.uid() is not null
    and exists(select 1 from public.patrols p where p.unit_id=p_unit_id and p.id=p_patrol_id)
    and (
      toolbox_private.can_manage_unit_permission(p_unit_id,'patrols')
      or exists (
        select 1 from public.patrol_members pm
        join public.members child on child.unit_id=pm.unit_id and child.id=pm.member_id
        where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id
          and child.member_type='youth' and child.active
          and toolbox_private.can_read_member(pm.unit_id,pm.member_id)
      )
    );
$$;

-- Delegate: 20261128002700_patrol_roster.sql / patrols
create or replace function public.get_toolbox_patrol_roster(p_unit_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare p public.patrols%rowtype; result jsonb; manage boolean;
begin
  if not toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) then raise exception 'Patrol roster access required'; end if;
  select * into p from public.patrols where unit_id=p_unit_id and id=p_patrol_id;
  if not found then raise exception 'Patrol roster access required'; end if;
  manage:=p.active and toolbox_private.can_manage_unit_permission(p_unit_id,'patrols');
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',case when manage then m.id else null end,
    'display_name',m.display_name,
    'position',pm.patrol_position
  ) order by case pm.patrol_position when 'patrol-leader' then 0 when 'assistant-patrol-leader' then 1 else 2 end,lower(m.display_name),m.id),'[]'::jsonb)
  into result
  from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth';
  return jsonb_build_object('patrol_id',p.id,'name',p.name,'active',p.active,'can_manage',manage,'members',result);
end;
$$;

-- Delegate: 20261128002700_patrol_roster.sql / patrols
create or replace function public.save_toolbox_patrol_leadership(p_unit_id uuid,p_patrol_id uuid,p_pl uuid,p_apl uuid,p_expected_pl uuid,p_expected_apl uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_pl uuid; v_apl uuid;
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'patrols');
  if not exists(select 1 from public.patrols where unit_id=p_unit_id and id=p_patrol_id and active) then raise exception 'Active patrol required';end if;
  if p_pl is not null and p_pl=p_apl then raise exception 'Choose different patrol leaders';end if;
  if exists(
    select 1 from unnest(array[p_pl,p_apl]) as choice(id)
    where choice.id is not null and not exists (
      select 1 from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
      where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.id=choice.id and m.active and m.member_type='youth'
    )
  ) then raise exception 'Select an active Scout assigned to this patrol';end if;
  select member_id into v_pl from public.patrol_members where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position='patrol-leader';
  select member_id into v_apl from public.patrol_members where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position='assistant-patrol-leader';
  if v_pl is distinct from p_expected_pl or v_apl is distinct from p_expected_apl then raise exception 'Patrol leadership changed; refresh before saving';end if;
  update public.patrol_members set patrol_position=null where unit_id=p_unit_id and patrol_id=p_patrol_id and patrol_position is not null;
  update public.patrol_members set patrol_position='patrol-leader' where unit_id=p_unit_id and patrol_id=p_patrol_id and member_id=p_pl;
  update public.patrol_members set patrol_position='assistant-patrol-leader' where unit_id=p_unit_id and patrol_id=p_patrol_id and member_id=p_apl;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'patrol.leadership_updated','patrol',p_patrol_id);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / patrols
create or replace function public.get_toolbox_scout_responsibility(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
  v_admin:=toolbox_private.can_manage_unit_permission(p_unit_id,'patrols');
  select * into v_member from public.members
  where unit_id=p_unit_id and id=p_member_id and member_type='youth';
  if auth.uid() is null or not found or not (
    v_admin or (v_member.active and (toolbox_private.has_staff_access(p_unit_id,false)
       or toolbox_private.can_read_member(p_unit_id,p_member_id)))
  ) then raise exception 'Scout profile access required';end if;
  select jsonb_build_object('troop_position',case when v_member.active then sr.position_code else null end,
    'troop_positions',case when v_member.active then array_remove(array_prepend(sr.position_code,coalesce(sr.extra_position_codes,array[]::text[])),null) else array[]::text[] end,
    'version',coalesce(sr.version,0),'patrol_id',pm.patrol_id,'patrol_name',p.name,
    'patrol_active',coalesce(p.active,false),
    'patrol_position',case when v_member.active and p.active then pm.patrol_position else null end,
    'can_manage',v_admin and v_member.active)
  into v_result
  from public.members m
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
  left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
  where m.unit_id=p_unit_id and m.id=p_member_id;
  return v_result;
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / patrols
create or replace function public.save_toolbox_scout_responsibility(
  p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_troop_position text,
  p_expected_patrol_id uuid,p_expected_patrol_position text,p_patrol_position text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_version integer; v_old_position text; v_patrol uuid; v_patrol_active boolean; v_old_patrol_position text;
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'patrols');
  if exists(select 1 from public.toolbox_scout_responsibilities where unit_id=p_unit_id and member_id=p_member_id and cardinality(extra_position_codes)>0)
    then raise exception 'Multiple positions assigned; refresh Basecamp before saving';end if;
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
    then raise exception 'Active Scout required';end if;
  if p_troop_position is not null and p_troop_position not in ('senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster')
    then raise exception 'Invalid troop position';end if;
  if p_patrol_position is not null and p_patrol_position not in ('patrol-leader','assistant-patrol-leader')
    then raise exception 'Invalid patrol position';end if;
  select version,position_code into v_version,v_old_position from public.toolbox_scout_responsibilities
    where unit_id=p_unit_id and member_id=p_member_id;
  select pm.patrol_id,p.active,case when p.active then pm.patrol_position else null end
    into v_patrol,v_patrol_active,v_old_patrol_position
    from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
    where pm.unit_id=p_unit_id and pm.member_id=p_member_id;
  if coalesce(v_version,0) is distinct from p_expected_version
    or v_patrol is distinct from p_expected_patrol_id
    or v_old_patrol_position is distinct from p_expected_patrol_position
    then raise exception 'Scout responsibility changed; refresh before saving';end if;
  if p_patrol_position is not null and not coalesce(v_patrol_active,false)
    then raise exception 'Assign an active patrol first';end if;
  if p_patrol_position is not null and exists(
    select 1 from public.patrol_members where unit_id=p_unit_id and patrol_id=v_patrol
      and member_id<>p_member_id and patrol_position=p_patrol_position)
    then raise exception 'Patrol position already assigned; use Patrol Roster to change leadership';end if;
  if v_old_position is distinct from p_troop_position or v_old_patrol_position is distinct from p_patrol_position then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
      values(p_unit_id,p_member_id,p_troop_position)
      on conflict(unit_id,member_id) do update
      set position_code=excluded.position_code,version=public.toolbox_scout_responsibilities.version+1,updated_at=clock_timestamp();
    if v_old_patrol_position is distinct from p_patrol_position then
      update public.patrol_members set patrol_position=p_patrol_position
      where unit_id=p_unit_id and member_id=p_member_id and patrol_id=v_patrol;
    end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'scout.responsibility_updated','member',p_member_id);
  end if;
  return public.get_toolbox_scout_responsibility(p_unit_id,p_member_id);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / patrols
create or replace function public.save_toolbox_scout_positions(
  p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_troop_positions text[],
  p_expected_patrol_id uuid,p_expected_patrol_position text,p_patrol_position text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_version integer; v_old_position text; v_old_extra text[]; v_new_position text; v_new_extra text[]; v_codes text[]; v_patrol uuid; v_patrol_active boolean; v_old_patrol_position text;
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'patrols');
  if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='youth' and active)
    then raise exception 'Active Scout required';end if;
  if p_troop_positions is null or cardinality(p_troop_positions)>15 or coalesce(array_ndims(p_troop_positions),1)<>1
    or not(p_troop_positions <@ array['senior-patrol-leader','assistant-senior-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','chaplain-aide','instructor','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','junior-assistant-scoutmaster']::text[])
    then raise exception 'Invalid troop positions';end if;
  select coalesce(array_agg(code order by case code when 'senior-patrol-leader' then 0 when 'assistant-senior-patrol-leader' then 1 else 2 end,code),array[]::text[])
    into v_codes from (select distinct code from unnest(p_troop_positions) as x(code)) canonical;
  if cardinality(v_codes)<>cardinality(p_troop_positions) or array_position(v_codes,null) is not null
    then raise exception 'Invalid troop positions';end if;
  v_new_position:=v_codes[1];
  v_new_extra:=coalesce(v_codes[2:cardinality(v_codes)],array[]::text[]);
  if p_patrol_position is not null and p_patrol_position not in ('patrol-leader','assistant-patrol-leader')
    then raise exception 'Invalid patrol position';end if;
  select version,position_code,extra_position_codes into v_version,v_old_position,v_old_extra from public.toolbox_scout_responsibilities
    where unit_id=p_unit_id and member_id=p_member_id;
  select pm.patrol_id,p.active,case when p.active then pm.patrol_position else null end
    into v_patrol,v_patrol_active,v_old_patrol_position
    from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
    where pm.unit_id=p_unit_id and pm.member_id=p_member_id;
  if coalesce(v_version,0) is distinct from p_expected_version
    or v_patrol is distinct from p_expected_patrol_id
    or v_old_patrol_position is distinct from p_expected_patrol_position
    then raise exception 'Scout responsibility changed; refresh before saving';end if;
  if p_patrol_position is not null and not coalesce(v_patrol_active,false)
    then raise exception 'Assign an active patrol first';end if;
  if p_patrol_position is not null and exists(
    select 1 from public.patrol_members where unit_id=p_unit_id and patrol_id=v_patrol
      and member_id<>p_member_id and patrol_position=p_patrol_position)
    then raise exception 'Patrol position already assigned; use Patrol Roster to change leadership';end if;
  if v_old_position is distinct from v_new_position or coalesce(v_old_extra,array[]::text[]) is distinct from v_new_extra or v_old_patrol_position is distinct from p_patrol_position then
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
      values(p_unit_id,p_member_id,v_new_position,v_new_extra)
      on conflict(unit_id,member_id) do update
      set position_code=excluded.position_code,extra_position_codes=excluded.extra_position_codes,version=public.toolbox_scout_responsibilities.version+1,updated_at=clock_timestamp();
    if v_old_patrol_position is distinct from p_patrol_position then
      update public.patrol_members set patrol_position=p_patrol_position
      where unit_id=p_unit_id and member_id=p_member_id and patrol_id=v_patrol;
    end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'scout.responsibility_updated','member',p_member_id);
  end if;
  return public.get_toolbox_scout_responsibility(p_unit_id,p_member_id);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / patrols
create or replace function public.get_toolbox_patrol_roster_positions(p_unit_id uuid,p_patrol_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare p public.patrols%rowtype; result jsonb; manage boolean;
begin
  if not toolbox_private.can_read_meal_patrol(p_unit_id,p_patrol_id) then raise exception 'Patrol roster access required'; end if;
  select * into p from public.patrols where unit_id=p_unit_id and id=p_patrol_id;
  if not found then raise exception 'Patrol roster access required'; end if;
  manage:=p.active and toolbox_private.can_manage_unit_permission(p_unit_id,'patrols');
  select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',case when manage then m.id else null end,
    'display_name',m.display_name,
    'position',pm.patrol_position,
    'troop_position',sr.position_code,
    'troop_positions',array_remove(array_prepend(sr.position_code,coalesce(sr.extra_position_codes,array[]::text[])),null)
  ) order by case pm.patrol_position when 'patrol-leader' then 0 when 'assistant-patrol-leader' then 1 else 2 end,lower(m.display_name),m.id),'[]'::jsonb)
  into result
  from public.patrol_members pm join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id
  left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
  where pm.unit_id=p_unit_id and pm.patrol_id=p_patrol_id and m.active and m.member_type='youth';
  return jsonb_build_object('patrol_id',p.id,'name',p.name,'active',p.active,'can_manage',manage,'members',result);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / members
create or replace function public.get_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
 v_admin:=toolbox_private.can_manage_unit_permission(p_unit_id,'members');
 select * into v_member from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult';
 if auth.uid() is null or not found or not (v_admin or (v_member.active and exists(
  select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id and ma.profile_id=auth.uid() and ur.role_code in ('admin','leader','parent')
 ))) then raise exception 'Adult profile access required';end if;
 select jsonb_build_object('unit_position',case when v_member.active then ap.unit_position else null end,
  'unit_positions',case when v_member.active then array_remove(array_prepend(ap.unit_position,coalesce(ap.extra_unit_positions,array[]::text[])),null) else array[]::text[] end,
  'committee_positions',case when v_member.active then coalesce(ap.committee_positions,array[]::text[]) else array[]::text[] end,
  'version',coalesce(ap.version,0),'can_manage',v_admin and v_member.active)
 into v_result from public.members m
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 return v_result;
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / members
create or replace function public.save_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_position text,p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[];
begin
 perform toolbox_private.lock_unit_permission(p_unit_id,'members');
 if exists(select 1 from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id and cardinality(extra_unit_positions)>0)
 then raise exception 'Multiple positions assigned; refresh Basecamp before saving';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_position is not null and p_unit_position not in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve')
 then raise exception 'Invalid adult troop position';end if;
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from p_unit_position or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
  values(p_unit_id,p_member_id,p_unit_position,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / members
create or replace function public.save_toolbox_adult_position_list(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_positions text[],p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[]; v_unit_codes text[]; v_new_position text; v_new_extra text[];
begin
 perform toolbox_private.lock_unit_permission(p_unit_id,'members');
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_positions is null or cardinality(p_unit_positions)>11 or coalesce(array_ndims(p_unit_positions),1)<>1
 or not(p_unit_positions <@ array['scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve']::text[])
 then raise exception 'Invalid adult troop positions';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_unit_codes
 from (select distinct code from unnest(p_unit_positions) as x(code)) canonical;
 if cardinality(v_unit_codes)<>cardinality(p_unit_positions) or array_position(v_unit_codes,null) is not null
 then raise exception 'Invalid adult troop positions';end if;
 v_new_position:=v_unit_codes[1];
 v_new_extra:=coalesce(v_unit_codes[2:cardinality(v_unit_codes)],array[]::text[]);
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from v_new_position or coalesce(v_old.extra_unit_positions,array[]::text[]) is distinct from v_new_extra or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,extra_unit_positions,committee_positions)
  values(p_unit_id,p_member_id,v_new_position,v_new_extra,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,extra_unit_positions=excluded.extra_unit_positions,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

-- Delegate: 20261203011200_multiple_member_positions.sql / announcements
create or replace function public.can_manage_toolbox_announcements(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select auth.uid() is not null
   and exists(select 1 from public.units u where u.id=p_unit_id and u.slug='troop-120')
   and (
     coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'announcements'),false)
     or exists(
       select 1
       from public.member_accounts ma
       join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
         and m.active and m.member_type='youth'
       join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
       where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
         and array_prepend(sr.position_code,sr.extra_position_codes) && array['senior-patrol-leader','assistant-senior-patrol-leader']::text[]
         and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id
           and ur.unit_id=ma.unit_id and ur.role_code='scout')
     )
   );
$$;

-- Delegate: 20261202010900_chat_room_safeguards.sql / communications
create or replace function toolbox_private.chat_admin(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.can_manage_unit_permission(p_unit_id,'communications') and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid() and a.staff);
$$;


-- Delegate: 20261127002000_announcements.sql / announcements
create or replace function public.remove_toolbox_announcement(p_unit_id uuid,p_announcement_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null
    or not toolbox_private.can_manage_unit_permission(p_unit_id,'announcements')
    or not exists (select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'announcements');
  delete from public.toolbox_announcements
    where unit_id=p_unit_id and id=p_announcement_id;
  if not found then raise exception 'Announcement not found'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'announcement.removed','announcement',p_announcement_id);
  return true;
end;
$$;

-- Delegate: 20261130008000_approval_notifications.sql / members
create or replace function public.get_toolbox_approval_mail_status(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'members'),false) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_object_agg(q.request_id::text,q.state) from
  (select request_id,state from toolbox_private.approval_mail_queue where unit_id=p_unit_id order by queued_at desc limit 500) q),'{}'::jsonb);
end;$$;

-- Delegate: 20261127001600_album_management.sql / photos
create or replace function public.can_manage_toolbox_albums(p_unit_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and toolbox_private.can_manage_unit_permission(p_unit_id,'photos');
$$;

-- Delegate: 20261127001600_album_management.sql / photos
create or replace function public.add_toolbox_album(
  p_unit_id uuid, p_album_url text, p_title text, p_event_month text,
  p_category text, p_cover_url text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'photos') then
    raise exception 'Administrator access required';
  end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  insert into public.toolbox_albums(unit_id,album_url,title,event_month,category,cover_url)
  values(p_unit_id,btrim(p_album_url),btrim(p_title),nullif(btrim(p_event_month),''),
    p_category,nullif(btrim(p_cover_url),''))
  returning id into v_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album.created','album',v_id);
  return v_id;
end;
$$;

-- Delegate: 20261127001610_album_edit_remove.sql / photos
create or replace function public.update_toolbox_album(
  p_unit_id uuid,p_album_id uuid,p_expected_updated_at timestamptz,
  p_album_url text,p_title text,p_event_month text,p_category text,p_cover_url text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'photos') then
    raise exception 'Administrator access required';
  end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  update public.toolbox_albums
  set album_url=btrim(p_album_url), title=btrim(p_title),
      event_month=nullif(btrim(p_event_month),''), category=p_category,
      cover_url=nullif(btrim(p_cover_url),''), updated_at=clock_timestamp()
  where id=p_album_id and unit_id=p_unit_id and updated_at=p_expected_updated_at;
  if not found then raise exception 'Album changed or unavailable; refresh and try again'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album.updated','album',p_album_id);
end;
$$;

-- Delegate: 20261127001610_album_edit_remove.sql / photos
create or replace function public.remove_toolbox_album(
  p_unit_id uuid,p_album_id uuid,p_expected_updated_at timestamptz
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'photos') then
    raise exception 'Administrator access required';
  end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  delete from public.toolbox_albums
  where id=p_album_id and unit_id=p_unit_id and updated_at=p_expected_updated_at;
  if not found then raise exception 'Album changed or unavailable; refresh and try again'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album.removed','album',p_album_id);
end;
$$;

-- Delegate: 20261127001620_album_multiple_categories.sql / photos
create or replace function public.add_toolbox_album_categories(
  p_unit_id uuid,p_album_url text,p_title text,p_event_month text,
  p_categories text[],p_cover_url text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'photos') then
    raise exception 'Administrator access required';
  end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  if not toolbox_private.valid_album_categories(p_categories) then
    raise exception 'Select one or more valid, unique album categories';
  end if;
  insert into public.toolbox_albums(unit_id,album_url,title,event_month,category,categories,cover_url)
  values(p_unit_id,btrim(p_album_url),btrim(p_title),nullif(btrim(p_event_month),''),
    p_categories[1],p_categories,nullif(btrim(p_cover_url),''))
  returning id into v_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album.created','album',v_id);
  return v_id;
end;
$$;

-- Delegate: 20261127001620_album_multiple_categories.sql / photos
create or replace function public.update_toolbox_album_categories(
  p_unit_id uuid,p_album_id uuid,p_expected_updated_at timestamptz,
  p_album_url text,p_title text,p_event_month text,p_categories text[],p_cover_url text
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'photos') then
    raise exception 'Administrator access required';
  end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  if not toolbox_private.valid_album_categories(p_categories) then
    raise exception 'Select one or more valid, unique album categories';
  end if;
  update public.toolbox_albums
  set album_url=btrim(p_album_url),title=btrim(p_title),
    event_month=nullif(btrim(p_event_month),''),category=p_categories[1],
    categories=p_categories,cover_url=nullif(btrim(p_cover_url),''),updated_at=clock_timestamp()
  where id=p_album_id and unit_id=p_unit_id and updated_at=p_expected_updated_at;
  if not found then raise exception 'Album changed or unavailable; refresh and try again'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album.updated','album',p_album_id);
end;
$$;

-- Delegate: 20261127001630_album_category_catalog.sql / photos
create or replace function public.create_toolbox_album_category(p_unit_id uuid,p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text:=btrim(p_name);
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  if v_name is null or length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Enter a category name of 1 to 60 characters';
  end if;
  if (select count(*) from public.toolbox_album_categories where unit_id=p_unit_id)>=100 then
    raise exception 'Maximum of 100 categories per unit';
  end if;
  insert into public.toolbox_album_categories(unit_id,name) values(p_unit_id,v_name)
  returning id into v_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album_category.created','album_category',v_id);
  return v_id;
end;
$$;

-- Delegate: 20261127001630_album_category_catalog.sql / photos
create or replace function public.rename_toolbox_album_category(
  p_unit_id uuid,p_category_id uuid,p_expected_name text,p_name text
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text; v_name text:=btrim(p_name);
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'photos');
  if v_name is null or length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Enter a category name of 1 to 60 characters';
  end if;
  select name into v_old from public.toolbox_album_categories
  where unit_id=p_unit_id and id=p_category_id for update;
  if not found or v_old is distinct from p_expected_name then
    raise exception 'Category changed or unavailable; refresh and try again';
  end if;
  if v_name=v_old then return; end if;
  update public.toolbox_album_categories set name=v_name
  where unit_id=p_unit_id and id=p_category_id;
  update public.toolbox_albums
  set categories=array_replace(categories,v_old,v_name),
      category=case when category=v_old then v_name else category end,
      updated_at=clock_timestamp()
  where unit_id=p_unit_id and v_old=any(categories);
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'album_category.renamed','album_category',p_category_id);
end;
$$;

-- Delegate: 20261130007700_attendance_activity_types.sql / attendance
create or replace function public.save_toolbox_attendance_type(p_unit_id uuid,p_code text,p_name text,p_active boolean,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance_types%rowtype;
begin
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false) or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false)
 then raise exception 'Administrator access required';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 80 or p_name ~ '[[:cntrl:]]'
 or p_active is null or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid activity type';end if;
 if p_code is null then
  if p_expected_version<>0 or not p_active then raise exception 'Invalid activity type';end if;
  if (select count(*) from public.toolbox_attendance_types where unit_id=p_unit_id)>=100 then raise exception 'Activity type limit reached';end if;
  insert into public.toolbox_attendance_types(unit_id,code,name)
  values(p_unit_id,gen_random_uuid()::text,btrim(p_name)) returning * into r;
 else
  if not p_active and not exists(select 1 from public.toolbox_attendance_types where unit_id=p_unit_id and active and code<>p_code)
  then raise exception 'Keep at least one active activity type';end if;
  update public.toolbox_attendance_types set name=btrim(p_name),active=p_active,version=version+1
  where unit_id=p_unit_id and code=p_code and version=p_expected_version returning * into r;
  if not found then raise exception 'Activity type changed; refresh before saving';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_code is null then 'attendance_type.created' else 'attendance_type.updated' end,'attendance_type',r.id);
 return to_jsonb(r);
end;$$;

-- Delegate: 20261130007800_attendance_delete.sql / attendance
create or replace function public.delete_toolbox_attendance(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_deleted uuid;
begin
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false)
 or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 -- Serialize with attendance edits and membership/role lifecycle changes.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false)
 then raise exception 'Administrator access required';end if;
 if p_id is null or p_expected_version is null or p_expected_version<1
 then raise exception 'Invalid attendance record';end if;
 delete from public.toolbox_attendance
 where unit_id=p_unit_id and id=p_id and version=p_expected_version
 returning id into v_deleted;
 if not found then raise exception 'Attendance changed or no longer exists; refresh before deleting';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'attendance.deleted','attendance',v_deleted);
 return true;
end;$$;

-- Delegate: 20261128002110_eagle_honor_management.sql / resources
create or replace function public.save_toolbox_eagle_honor(
  p_unit_id uuid,
  p_eagle_id uuid,
  p_display_name text,
  p_earned_on date,
  p_expected_updated_at timestamptz
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(p_display_name);
  v_id uuid;
  v_order integer;
  v_action text;
begin
  if auth.uid() is null
    or not toolbox_private.can_manage_unit_permission(p_unit_id,'resources')
    or not exists (select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required'; end if;

  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');

  if v_name is null or char_length(v_name) not between 1 and 160
    or v_name !~ '[^[:space:]]' or v_name ~ '[[:cntrl:]]'
  then raise exception 'Enter a valid Eagle Scout name'; end if;
  if p_earned_on is null or p_earned_on < date '1912-01-01'
    or p_earned_on > (clock_timestamp() at time zone 'America/New_York')::date
  then raise exception 'Enter a valid past or current advancement date'; end if;
  if exists (
    select 1 from public.toolbox_eagle_honor_roll
    where unit_id=p_unit_id and lower(display_name)=lower(v_name)
      and earned_on=p_earned_on and id is distinct from p_eagle_id
  ) then raise exception 'This name and date already exist'; end if;

  if p_eagle_id is null then
    if p_expected_updated_at is not null then raise exception 'Invalid new record'; end if;
    select coalesce(max(display_order),0)+1 into v_order
      from public.toolbox_eagle_honor_roll where unit_id=p_unit_id;
    if v_order>10000 then raise exception 'Honor roll capacity reached'; end if;
    insert into public.toolbox_eagle_honor_roll
      (unit_id,display_name,earned_on,eagle_year,display_order,updated_at)
      values(p_unit_id,v_name,p_earned_on,extract(year from p_earned_on)::integer,v_order,clock_timestamp())
      returning id into v_id;
    v_action:='eagle_honor.added';
  else
    if p_expected_updated_at is null then raise exception 'Reload the record before editing'; end if;
    update public.toolbox_eagle_honor_roll
      set display_name=v_name,earned_on=p_earned_on,
        eagle_year=extract(year from p_earned_on)::integer,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_eagle_id and updated_at=p_expected_updated_at
      returning id into v_id;
    if not found then raise exception 'Record changed or unavailable; reload before editing'; end if;
    v_action:='eagle_honor.updated';
  end if;

  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),v_action,'eagle_honor',v_id);
  return v_id;
end;
$$;

-- Delegate: 20261128003000_resource_management.sql / resources
create or replace function public.save_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_category text,p_title text,p_url text,p_body text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_resources%rowtype;
  v_title text:=btrim(p_title);
  v_url text:=nullif(btrim(p_url),'');
  v_body text:=btrim(coalesce(p_body,''));
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  if p_resource_id is null then
    if p_expected_version is distinct from 0 then raise exception 'Invalid resource version';end if;
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body)
      values(p_unit_id,p_category,v_title,v_url,v_body) returning * into v_row;
  else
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

-- Delegate: 20261128003000_resource_management.sql / resources
create or replace function public.remove_toolbox_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  delete from public.toolbox_resources where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
  if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.removed','resource',p_resource_id);
  return true;
end;
$$;

-- Delegate: 20261206015050_quartermaster_hybrid_inventory.sql / equipment
create or replace function toolbox_private.qm_access(p_unit_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select coalesce((
  select case when m.member_type='adult' and toolbox_private.can_manage_unit_permission(p_unit_id,'equipment') then 'admin'
   when m.member_type='adult' and ur.role_code='leader' and exists(
    select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and 'equipment'=any(ap.committee_positions)
   ) then 'manager'
   when m.member_type='youth' and ur.role_code='scout' and exists(
    select 1 from public.toolbox_scout_responsibilities sr where sr.unit_id=m.unit_id and sr.member_id=m.id
     and 'quartermaster'=any(array_prepend(sr.position_code,sr.extra_position_codes))
   ) then 'manager'
   when m.member_type='adult' and ur.role_code='leader' then 'reader'
   else 'none' end as access
  from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
  join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
  order by case when m.member_type='adult' and toolbox_private.can_manage_unit_permission(p_unit_id,'equipment') then 1
    when m.member_type='adult' and ur.role_code='leader' and exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and 'equipment'=any(ap.committee_positions)) then 2
    when m.member_type='youth' and ur.role_code='scout' then 3 when m.member_type='adult' and ur.role_code='leader' then 4 else 5 end
  limit 1
 ),'none');
$$;


-- Delegate: 20261130007100_scoutbook_report_upload.sql / advancement
create or replace function toolbox_private.require_scoutbook_report_admin(p_unit_id uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'advancement'),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
end;
$$;

-- Delegate: 20261130007100_scoutbook_report_upload.sql / advancement
create or replace function public.save_toolbox_scoutbook_report(p_unit_id uuid,p_filename text,p_csv text,p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare dims integer[]; current_id uuid; new_id uuid:=gen_random_uuid();
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_filename is null or char_length(p_filename) not between 5 and 180 or lower(right(p_filename,4))<>'.csv'
  or p_filename<>btrim(p_filename) or p_filename ~ '[[:cntrl:]]' or strpos(p_filename,'/')>0 or strpos(p_filename,chr(92))>0
 then raise exception 'Select a CSV file';end if;
 dims:=toolbox_private.validate_scoutbook_csv(p_csv);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select id into current_id from public.toolbox_scoutbook_reports where unit_id=p_unit_id;
 if current_id is distinct from p_expected_id then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.toolbox_scoutbook_reports(unit_id,id,filename,csv_text,row_count,column_count,uploaded_at,uploaded_by)
 values(p_unit_id,new_id,p_filename,p_csv,dims[1],dims[2],clock_timestamp(),auth.uid())
 on conflict(unit_id) do update set id=excluded.id,filename=excluded.filename,csv_text=excluded.csv_text,row_count=excluded.row_count,column_count=excluded.column_count,uploaded_at=excluded.uploaded_at,uploaded_by=excluded.uploaded_by;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when current_id is null then 'scoutbook.report_uploaded' else 'scoutbook.report_replaced' end,'scoutbook_report',new_id);
 return public.get_toolbox_scoutbook_report(p_unit_id);
end;
$$;

-- Delegate: 20261130007100_scoutbook_report_upload.sql / advancement
create or replace function public.remove_toolbox_scoutbook_report(p_unit_id uuid,p_report_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 delete from public.toolbox_scoutbook_reports where unit_id=p_unit_id and id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.report_removed','scoutbook_report',p_report_id);
end;
$$;

-- Delegate: 20261130007300_scoutbook_advancement_overlay.sql / advancement
create or replace function public.publish_toolbox_scoutbook_advancement(p_unit_id uuid,p_report_id uuid,p_matches jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare report public.toolbox_scoutbook_reports%rowtype; count_in integer; count_saved integer;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_matches is null or jsonb_typeof(p_matches)<>'array' then raise exception 'Select at least one verified Scout match';end if;
 if jsonb_array_length(p_matches) not between 1 and 500 or octet_length(p_matches::text)>100000 then raise exception 'Select at least one verified Scout match';end if;
 count_in:=jsonb_array_length(p_matches);
 if exists(select 1 from jsonb_array_elements(p_matches) x where jsonb_typeof(x)<>'object' or coalesce(x->>'bsa_id','') !~ '^[0-9]{5,15}$' or coalesce(x->>'scout_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 or (select count(distinct x->>'bsa_id') from jsonb_array_elements(p_matches) x)<>count_in
 or (select count(distinct x->>'scout_id') from jsonb_array_elements(p_matches) x)<>count_in
 then raise exception 'Invalid or duplicate Scout matches';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into report from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id and r.id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 delete from public.toolbox_scoutbook_advancement where unit_id=p_unit_id;
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 select p_unit_id,m.id,p.bsa_id,report.id,report.uploaded_at,p.snapshot
 from toolbox_private.parse_scoutbook_advancement(report.csv_text) p
 join jsonb_array_elements(p_matches) x on x->>'bsa_id'=p.bsa_id
 join public.members m on m.id=(x->>'scout_id')::uuid and m.unit_id=p_unit_id and m.active and m.member_type='youth';
 get diagnostics count_saved=row_count;
 if count_saved<>count_in then raise exception 'Invalid or unavailable Scout match';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.advancement_published','scoutbook_report',report.id);
 return count_saved;
end;
$$;

-- Delegate: 20261130007300_scoutbook_advancement_overlay.sql / advancement
create or replace function public.clear_toolbox_scoutbook_advancement(p_unit_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare removed integer;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 delete from public.toolbox_scoutbook_advancement where unit_id=p_unit_id;
 get diagnostics removed=row_count;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.advancement_cleared','unit',p_unit_id);
 return removed;
end;
$$;

-- Delegate: 20261130008100_scoutbook_mb_report_upload.sql / advancement
create or replace function public.save_toolbox_scoutbook_mb_report(p_unit_id uuid,p_filename text,p_csv text,p_expected_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare dims integer[]; current_id uuid; new_id uuid:=gen_random_uuid();
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_filename is null or char_length(p_filename) not between 5 and 180 or lower(right(p_filename,4))<>'.csv'
  or p_filename<>btrim(p_filename) or p_filename ~ '[[:cntrl:]]' or strpos(p_filename,'/')>0 or strpos(p_filename,chr(92))>0
 then raise exception 'Select a CSV file';end if;
 dims:=toolbox_private.validate_scoutbook_mb_csv(p_csv);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select id into current_id from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if current_id is distinct from p_expected_id then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.toolbox_scoutbook_mb_reports(unit_id,id,filename,csv_text,row_count,column_count,uploaded_at,uploaded_by)
 values(p_unit_id,new_id,p_filename,p_csv,dims[1],dims[2],clock_timestamp(),auth.uid())
 on conflict(unit_id) do update set id=excluded.id,filename=excluded.filename,csv_text=excluded.csv_text,row_count=excluded.row_count,column_count=excluded.column_count,uploaded_at=excluded.uploaded_at,uploaded_by=excluded.uploaded_by;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when current_id is null then 'scoutbook.mb_report_uploaded' else 'scoutbook.mb_report_replaced' end,'scoutbook_mb_report',new_id);
 return public.get_toolbox_scoutbook_mb_report(p_unit_id);
end;
$$;

-- Delegate: 20261130008100_scoutbook_mb_report_upload.sql / advancement
create or replace function public.remove_toolbox_scoutbook_mb_report(p_unit_id uuid,p_report_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 delete from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id and id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.mb_report_removed','scoutbook_mb_report',p_report_id);
end;
$$;

-- Delegate: 20261201008400_scoutbook_automatic_publication.sql / advancement
create or replace function toolbox_private.sync_verified_scoutbook_reports(p_unit_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ar public.toolbox_scoutbook_reports%rowtype; mb public.toolbox_scoutbook_mb_reports%rowtype;
 v_adv jsonb:='[]'::jsonb; v_mb jsonb:='[]'::jsonb;
 adv_invalid boolean:=false; mb_invalid boolean:=false;
 v_count integer:=0; v_mb_count integer:=0;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into ar from public.toolbox_scoutbook_reports where unit_id=p_unit_id;
 select * into mb from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 -- Older stored files might have been accepted by the format-neutral staging RPC.
 -- An invalid counterpart does not prevent the other valid report from updating.
 if ar.id is not null then
  begin
   select coalesce(jsonb_agg(jsonb_build_object('bsa_id',p.bsa_id,'snapshot',p.snapshot)),'[]'::jsonb)
   into v_adv from toolbox_private.parse_scoutbook_advancement(ar.csv_text) p;
  exception when raise_exception then adv_invalid:=true;
  end;
 end if;
 if mb.id is not null then
  begin
   select coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) into v_mb from toolbox_private.parse_scoutbook_mb_progress(mb.csv_text) p;
  exception when raise_exception then mb_invalid:=true;
  end;
 end if;
 if ar.id is not null and not adv_invalid then
  -- Update only known, active, unit-scoped identities in this export.
  -- Do not erase omitted Scouts' snapshots or reassign conflicting identities.
  insert into public.toolbox_scoutbook_advancement as a(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
  select p_unit_id,v.scout_id,p.bsa_id,ar.id,ar.uploaded_at,p.snapshot
  from jsonb_to_recordset(v_adv) p(bsa_id text,snapshot jsonb)
  join toolbox_private.scoutbook_verified_matches v on v.unit_id=p_unit_id and v.bsa_id=p.bsa_id
  join public.members m on m.id=v.scout_id and m.unit_id=p_unit_id and m.active and m.member_type='youth'
  where not exists(select 1 from public.toolbox_scoutbook_advancement old
   where old.unit_id=p_unit_id and ((old.scout_id=v.scout_id and old.bsa_id<>p.bsa_id)
    or (old.bsa_id=p.bsa_id and old.scout_id<>v.scout_id)))
  on conflict(unit_id,scout_id) do update set report_id=excluded.report_id,source_uploaded_at=excluded.source_uploaded_at,
   published_at=clock_timestamp(),
   snapshot=excluded.snapshot||case when a.snapshot?'mb_report_id' then
    jsonb_build_object('mb_report_id',a.snapshot->'mb_report_id','mb_source_uploaded_at',a.snapshot->'mb_source_uploaded_at',
     'mb_progress',coalesce(a.snapshot->'mb_progress','[]'::jsonb)) else '{}'::jsonb end
  where a.bsa_id=excluded.bsa_id;
  get diagnostics v_count=row_count;
 end if;
 if mb.id is not null and not mb_invalid then
  -- Both export guides require ALL Scouts. Empty lists are meaningful only for
  -- verified Scouts present in the current BIAR. A Scout omitted from BIAR is
  -- updated only if the MB report explicitly contains their verified BSA ID.
  update public.toolbox_scoutbook_advancement a
  set snapshot=a.snapshot||jsonb_build_object('mb_report_id',mb.id,'mb_source_uploaded_at',mb.uploaded_at,
    'mb_progress',coalesce((select jsonb_agg(x-'bsa_id' order by x->>'badge_name',x->>'edition_year')
     from jsonb_array_elements(v_mb) x where x->>'bsa_id'=a.bsa_id),'[]'::jsonb)),
    published_at=clock_timestamp()
  where a.unit_id=p_unit_id
   and exists(select 1 from toolbox_private.scoutbook_verified_matches v
    join public.members m on m.id=v.scout_id and m.unit_id=v.unit_id and m.active and m.member_type='youth'
    where v.unit_id=a.unit_id and v.scout_id=a.scout_id and v.bsa_id=a.bsa_id)
   and ((ar.id is not null and not adv_invalid and a.report_id=ar.id)
    or exists(select 1 from jsonb_array_elements(v_mb) x where x->>'bsa_id'=a.bsa_id));
  select count(*) into v_mb_count from jsonb_array_elements(v_mb) x
  join public.toolbox_scoutbook_advancement a on a.unit_id=p_unit_id and a.bsa_id=x->>'bsa_id' and a.snapshot->>'mb_report_id'=mb.id::text
  join toolbox_private.scoutbook_verified_matches v on v.unit_id=a.unit_id and v.bsa_id=a.bsa_id and v.scout_id=a.scout_id
  join public.members m on m.id=v.scout_id and m.unit_id=v.unit_id and m.active and m.member_type='youth';
 end if;
 return jsonb_build_object('scout_count',v_count,'unmatched_scout_count',jsonb_array_length(v_adv)-v_count,
  'mb_count',v_mb_count,'mb_unmatched_count',jsonb_array_length(v_mb)-v_mb_count,
  'advancement_invalid',adv_invalid,'merit_badge_invalid',mb_invalid,
  'has_advancement_report',ar.id is not null,'has_mb_report',mb.id is not null);
end;
$$;

-- Delegate: 20261201008400_scoutbook_automatic_publication.sql / advancement
create or replace function public.publish_toolbox_scoutbook_reports(p_unit_id uuid,p_report_id uuid,p_mb_report_id uuid,p_matches jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ar public.toolbox_scoutbook_reports%rowtype; mbid uuid; ids text[]; v_result jsonb;
begin
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 if p_matches is null or jsonb_typeof(p_matches)<>'array' then raise exception 'Select at least one verified Scout match';end if;
 if jsonb_array_length(p_matches) not between 1 and 500 or octet_length(p_matches::text)>100000 then raise exception 'Select at least one verified Scout match';end if;
 if exists(select 1 from jsonb_array_elements(p_matches) x where jsonb_typeof(x)<>'object'
  or coalesce(x->>'bsa_id','') !~ '^[0-9]{5,15}$'
  or coalesce(x->>'scout_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  or (select count(distinct x->>'bsa_id') from jsonb_array_elements(p_matches) x)<>jsonb_array_length(p_matches)
  or (select count(distinct x->>'scout_id') from jsonb_array_elements(p_matches) x)<>jsonb_array_length(p_matches)
 then raise exception 'Invalid or duplicate Scout matches';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'advancement');
 perform toolbox_private.require_scoutbook_report_admin(p_unit_id);
 select * into ar from public.toolbox_scoutbook_reports where unit_id=p_unit_id and id=p_report_id;
 if not found then raise exception 'Current report changed; refresh before continuing';end if;
 select id into mbid from public.toolbox_scoutbook_mb_reports where unit_id=p_unit_id;
 if mbid is distinct from p_mb_report_id then raise exception 'Merit badge report changed; review Scout matches again';end if;
 select array_agg(p.bsa_id) into ids from toolbox_private.parse_scoutbook_advancement(ar.csv_text) p;
 if exists(select 1 from jsonb_array_elements(p_matches) x where not (x->>'bsa_id'=any(ids))
  or not exists(select 1 from public.members m where m.id=(x->>'scout_id')::uuid and m.unit_id=p_unit_id and m.active and m.member_type='youth'))
 then raise exception 'Invalid or unavailable Scout match';end if;
 if exists(select 1 from toolbox_private.scoutbook_verified_matches v join jsonb_array_elements(p_matches) x on v.scout_id=(x->>'scout_id')::uuid
  where v.unit_id=p_unit_id and v.bsa_id<>x->>'bsa_id' and not(v.bsa_id=any(ids)))
 then raise exception 'A Scout is already verified to another BSA ID; review a full troop Advancement Report';end if;
 -- Remove only explicitly reviewed or conflicting snapshots, not omitted Scouts.
 delete from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id
  and (a.bsa_id=any(ids) or exists(select 1 from jsonb_array_elements(p_matches) x where a.scout_id=(x->>'scout_id')::uuid))
  and not exists(select 1 from jsonb_array_elements(p_matches) x where x->>'bsa_id'=a.bsa_id and (x->>'scout_id')::uuid=a.scout_id);
 delete from toolbox_private.scoutbook_verified_matches v where v.unit_id=p_unit_id and v.bsa_id=any(ids);
 insert into toolbox_private.scoutbook_verified_matches(unit_id,bsa_id,scout_id)
 select p_unit_id,x->>'bsa_id',(x->>'scout_id')::uuid from jsonb_array_elements(p_matches) x;
 v_result:=toolbox_private.sync_verified_scoutbook_reports(p_unit_id);
 if (v_result->>'advancement_invalid')::boolean or (v_result->>'scout_count')::int<>jsonb_array_length(p_matches)
 then raise exception 'Invalid or unavailable Scout match';end if;
 if (v_result->>'merit_badge_invalid')::boolean then raise exception 'Upload a Merit Badge In-Progress Report CSV';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'scoutbook.verified_matches_published','scoutbook_report',ar.id);
 return v_result;
end;
$$;

-- Delegate: 20261203011300_unit_display_name.sql / settings
create or replace function public.save_toolbox_unit_display_name(p_unit_id uuid,p_expected_version integer,p_display_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b toolbox_private.unit_display_names%rowtype; v_name text:=btrim(p_display_name);
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
 if p_expected_version is null or p_expected_version<0 then raise exception 'Invalid unit name version';end if;
 if v_name is null or char_length(v_name) not between 1 and 60 or v_name ~ '[[:cntrl:]]' or v_name !~ '[^[:space:]]'
 then raise exception 'Enter a unit name of 1 to 60 characters';end if;
 if p_expected_version=0 then
  insert into toolbox_private.unit_display_names(unit_id,display_name) values(p_unit_id,v_name)
  on conflict(unit_id) do nothing returning * into b;
 else
  update toolbox_private.unit_display_names set display_name=v_name,version=version+1,updated_at=clock_timestamp()
  where unit_id=p_unit_id and version=p_expected_version returning * into b;
 end if;
 if b.unit_id is null then raise exception 'Unit name changed; reload before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'branding.unit_name_saved','unit_display_names',p_unit_id);
 return jsonb_build_object('display_name',b.display_name,'version',b.version);
end;
$$;

-- Delegate: 20261201008800_troop_branding.sql / settings
create or replace function public.save_toolbox_troop_logo(p_unit_id uuid,p_expected_version integer,p_logo_png text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b toolbox_private.troop_branding%rowtype; img bytea; w bigint; h bigint;
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
 if not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'settings'),false) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or p_expected_version<0 then raise exception 'Invalid logo version';end if;
 if p_logo_png is not null then
  if char_length(p_logo_png) not between 48 and 400000 or mod(char_length(p_logo_png),4)<>0
   or p_logo_png !~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$'
  then raise exception 'Invalid logo image';end if;
  begin img:=decode(p_logo_png,'base64');
  exception when data_exception then raise exception 'Invalid logo image';end;
  if octet_length(img)<45 or substring(img from 1 for 16)<>decode('89504e470d0a1a0a0000000d49484452','hex')
   or substring(img from octet_length(img)-11 for 12)<>decode('0000000049454e44ae426082','hex')
  then raise exception 'Invalid logo image';end if;
  w:=get_byte(img,16)::bigint*16777216+get_byte(img,17)*65536+get_byte(img,18)*256+get_byte(img,19);
  h:=get_byte(img,20)::bigint*16777216+get_byte(img,21)*65536+get_byte(img,22)*256+get_byte(img,23);
  if w not between 1 and 256 or h not between 1 and 256 then raise exception 'Invalid logo image dimensions';end if;
 end if;
 if p_expected_version=0 then
  insert into toolbox_private.troop_branding(unit_id,logo_png) values(p_unit_id,p_logo_png)
  on conflict(unit_id) do nothing returning * into b;
 else
  update toolbox_private.troop_branding set logo_png=p_logo_png,version=version+1,updated_at=clock_timestamp()
  where unit_id=p_unit_id and version=p_expected_version returning * into b;
 end if;
 if b.unit_id is null then raise exception 'Troop logo changed; reload before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_logo_png is null then 'branding.logo_restored' else 'branding.logo_saved' end,'troop_branding',p_unit_id);
 return jsonb_build_object('logo_png',b.logo_png,'version',b.version);
end;
$$;

-- Delegate: 20261128002300_navigation_appearance.sql / settings
create or replace function public.save_toolbox_navigation_order(p_unit_id uuid,p_item_order text[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null
    or not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
  if not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;

  -- Bounded, unique stable item keys; unknown keys cannot expose UI or data.
  -- The frontend only orders its already-authorized navigation buttons.
  if p_item_order is null or coalesce(array_ndims(p_item_order),0)<>1
    or cardinality(p_item_order) not between 1 and 64
    or exists(select 1 from unnest(p_item_order) as items(item)
       where item is null or item !~ '^[a-z][a-z0-9-]{0,49}$')
    or cardinality(p_item_order)<>(select count(distinct item) from unnest(p_item_order) as items(item))
  then raise exception 'Invalid navigation order'; end if;

  insert into public.toolbox_navigation_order(unit_id,item_order,updated_at)
    values(p_unit_id,p_item_order,clock_timestamp())
  on conflict(unit_id) do update set item_order=excluded.item_order,updated_at=excluded.updated_at;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'appearance.navigation_saved','navigation_order',p_unit_id);
end;
$$;

-- Delegate: 20261205014000_annual_event_type_catalog.sql / events
create or replace function public.save_toolbox_annual_event_type_catalog(p_unit_id uuid,p_expected_actor uuid,p_expected_version integer,p_types jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e jsonb; k text; l text; c text; current_version integer;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid() or not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 current_version:=(toolbox_private.annual_catalog_for_unit(p_unit_id)->>'version')::integer;
 if p_expected_version is distinct from current_version then raise exception 'Event types changed; reload before saving';end if;
 if jsonb_typeof(p_types) is distinct from 'array' then raise exception 'Invalid event types';end if;
 if jsonb_array_length(p_types) not between 3 and 30 then raise exception 'Use between 3 and 30 event types';end if;
 for e in select value from jsonb_array_elements(p_types) loop
  if jsonb_typeof(e) is distinct from 'object' then raise exception 'Invalid event type';end if;
  if (select count(*) from jsonb_object_keys(e))<>4 or jsonb_typeof(e->'key') is distinct from 'string'
   or jsonb_typeof(e->'label') is distinct from 'string' or jsonb_typeof(e->'color') is distinct from 'string'
   or jsonb_typeof(e->'filter') is distinct from 'boolean' then raise exception 'Invalid event type';end if;
  k:=e->>'key';l:=e->>'label';c:=e->>'color';
  if not (k in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other') or k ~ '^custom_[0-9a-f]{32}$') or length(l) not between 1 and 60 or l<>btrim(l) or l ~ '[[:cntrl:]]'
   or c !~ '^#[0-9a-fA-F]{6}$' then raise exception 'Invalid event type';end if;
 end loop;
 if (select count(distinct value->>'key') from jsonb_array_elements(p_types))<>jsonb_array_length(p_types)
 or (select count(distinct lower(value->>'label')) from jsonb_array_elements(p_types))<>jsonb_array_length(p_types)
 then raise exception 'Event types must have unique names and keys';end if;
 if not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='meeting')
 or not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='noMeeting')
 or not exists(select 1 from jsonb_array_elements(p_types) as x(value) where x.value->>'key'='other')
 then raise exception 'Meeting, cancellation and Uncategorized types are required';end if;
 insert into toolbox_private.annual_event_type_catalog(unit_id,entries,version)
 values(p_unit_id,p_types,1) on conflict(unit_id) do update set entries=excluded.entries,
 version=annual_event_type_catalog.version+1,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.type_catalog_saved','annual_calendar',p_unit_id);
 return toolbox_private.annual_catalog_for_unit(p_unit_id);
end;$$;

-- Delegate: 20261205014000_annual_event_type_catalog.sql / events
create or replace function public.save_toolbox_annual_calendar_event_type(p_unit_id uuid,p_source text,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s jsonb; item jsonb;
begin
 if not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 if p_source is null or p_source not in ('scoutbook','google') or p_event_key is null
 or p_event_key !~ ('^'||p_source||':[a-f0-9]{64}$')
 or (p_event_type is not null and not toolbox_private.annual_catalog_has_type(p_unit_id,p_event_type))
 then raise exception 'Invalid calendar event classification';end if;
 s:=public.get_toolbox_annual_calendar_year(p_unit_id,p_source,p_year);
 if s is null then raise exception 'Calendar source unavailable';end if;
 select e into item from jsonb_array_elements(s->'events') e where e->>'event_key'=p_event_key limit 1;
 if item is null then raise exception 'Calendar event unavailable';end if;
 if p_event_type is null then
  delete from toolbox_private.annual_calendar_event_types where unit_id=p_unit_id and source=p_source and event_key=p_event_key;
 else
  insert into toolbox_private.annual_calendar_event_types(unit_id,source,event_key,event_type,last_event_end)
  values(p_unit_id,p_source,p_event_key,p_event_type,(item->>'ends_at')::timestamptz)
  on conflict(unit_id,source,event_key) do update set event_type=excluded.event_type,last_event_end=excluded.last_event_end,updated_at=clock_timestamp();
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'annual_calendar.event_type_changed','annual_calendar',p_unit_id);
 return jsonb_build_object('event_key',p_event_key,'override_type',p_event_type);
end;$$;

-- Delegate: 20261205014000_annual_event_type_catalog.sql / events
create or replace function public.save_toolbox_supplemental_calendar_event_type(p_unit_id uuid,p_expected_actor uuid,p_source_id uuid,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb; item jsonb; k text;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid() or not (toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) and toolbox_private.can_manage_unit_permission(p_unit_id,'events')) then raise exception 'Administrator access required';end if;
 if p_source_id is null or p_event_key is null or p_event_key !~ ('^supplemental:'||p_source_id::text||':[a-f0-9]{64}$')
 or (p_event_type is not null and not toolbox_private.annual_catalog_has_type(p_unit_id,p_event_type))
 then raise exception 'Invalid event classification';end if;
 if not exists(select 1 from toolbox_private.supplemental_calendar_sources s
  where s.unit_id=p_unit_id and s.id=p_source_id and s.owner_profile_id=auth.uid() and s.enabled
  and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility))
 then raise exception 'Calendar event unavailable';end if;
 rows:=public.get_toolbox_supplemental_calendar_retained_year(p_unit_id,p_year,false);
 select e into item from jsonb_array_elements(rows) r cross join lateral jsonb_array_elements(r->'events') e
 where r->>'id'=p_source_id::text and e->>'event_key'=p_event_key limit 1;
 if item is null then raise exception 'Calendar event unavailable';end if;
 k:='google:'||split_part(p_event_key,':',3);
 if p_event_type is null then
  delete from toolbox_private.supplemental_calendar_event_types where source_id=p_source_id and event_key=k;
 else
  insert into toolbox_private.supplemental_calendar_event_types(source_id,event_key,event_type,last_starts_at,last_ends_at)
  values(p_source_id,k,p_event_type,(item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz)
  on conflict(source_id,event_key) do update set event_type=excluded.event_type,last_starts_at=excluded.last_starts_at,
   last_ends_at=excluded.last_ends_at,updated_at=clock_timestamp();
 end if;
 -- Private calendar edits are intentionally not written to shared activity logs.
 return jsonb_build_object('event_key',p_event_key,'override_type',p_event_type);
end;$$;

-- Delegate: 20261202011000_external_rsvp_members.sql / events
create or replace function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; admin boolean; accepting boolean; roster jsonb; guests jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 admin:=toolbox_private.can_manage_unit_permission(p_unit_id,'events');
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 accepting:=coalesce(ev.enabled,false) and (ev.deadline_date is null or (now() at time zone 'America/New_York')::date<=ev.deadline_date);
 if not coalesce(ev.enabled,false) and not staff then
  return jsonb_build_object('enabled',false,'can_manage',false,'accepting',false,'roster','[]'::jsonb);
 end if;
 with members as (
  select m.id,m.display_name,m.member_type,
   case when m.member_type='youth' then 'Scout'
    when exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code in ('leader','admin'))
    or exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and (ap.unit_position is not null or cardinality(ap.committee_positions)>0)) then 'Adult Leader' else 'Parent / Adult' end as kind,
   toolbox_private.rsvp_personal(p_unit_id,m.id) as personal,
   exists(select 1 from public.member_accounts ma where ma.unit_id=m.unit_id and ma.member_id=m.id and ma.profile_id=auth.uid()) as is_self,
   r.status,coalesce(r.version,0) as version
  from public.members m left join toolbox_private.rsvp_responses r on r.unit_id=m.unit_id and r.member_id=m.id and r.event_id=rid
  where m.unit_id=p_unit_id and m.active
 )
 select coalesce(jsonb_agg(jsonb_build_object('member_id',case when staff or personal then id else null end,'name',display_name,'kind',kind,'personal',personal,'self',is_self,'status',status,'version',version,'editable',coalesce(ev.enabled,false) and (staff or (personal and accepting))) order by lower(display_name),id),'[]'::jsonb) into roster from members;
 select coalesce(jsonb_agg(jsonb_build_object('id',case when admin then x.id else null end,'name',x.name,'status',x.status,'version',case when admin then x.version else null end) order by lower(x.name),x.id),'[]'::jsonb) into guests
 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and coalesce(ev.enabled,false);
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',staff,'can_manage_external',admin,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster,'external_members',guests);
end;$$;

-- Delegate: 20261202011000_external_rsvp_members.sql / events
create or replace function public.save_toolbox_external_rsvp(p_unit_id uuid,p_event_key text,p_external_id uuid,p_name text,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; clean_name text:=btrim(regexp_replace(p_name,'[[:space:]]+',' ','g')); xid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.can_manage_unit_permission(p_unit_id,'events') then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.can_manage_unit_permission(p_unit_id,'events') then raise exception 'Administrator access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if clean_name is null or char_length(clean_name) not between 1 and 160 or p_status is null or p_status not in ('going','not-going') or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid external member';end if;
 if exists(select 1 from public.members m where m.unit_id=p_unit_id and m.active and lower(btrim(regexp_replace(m.display_name,'[[:space:]]+',' ','g')))=lower(clean_name)) then raise exception 'Use the existing troop member response';end if;
 if exists(select 1 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and x.normalized_name=lower(clean_name) and x.id is distinct from p_external_id) then raise exception 'External member already listed';end if;
 if p_external_id is null then
  if p_expected_version<>0 then raise exception 'External response changed; reopen RSVP';end if;
  if (select count(*) from toolbox_private.rsvp_external_members where unit_id=p_unit_id and event_id=rid)>=200 then raise exception 'External member limit reached';end if;
  insert into toolbox_private.rsvp_external_members(unit_id,event_id,name,status,actor_id) values(p_unit_id,rid,clean_name,p_status,auth.uid()) returning id into xid;
 else
  update toolbox_private.rsvp_external_members set name=clean_name,status=p_status,version=version+1,actor_id=auth.uid(),updated_at=clock_timestamp() where unit_id=p_unit_id and event_id=rid and id=p_external_id and version=p_expected_version returning id into xid;
  if not found then raise exception 'External response changed; reopen RSVP';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.external_saved','rsvp_external_member',xid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

-- Delegate: 20261202011000_external_rsvp_members.sql / events
create or replace function public.remove_toolbox_external_rsvp(p_unit_id uuid,p_event_key text,p_external_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; xid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.can_manage_unit_permission(p_unit_id,'events') then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.can_manage_unit_permission(p_unit_id,'events') then raise exception 'Administrator access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if p_external_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'Invalid external member';end if;
 delete from toolbox_private.rsvp_external_members where unit_id=p_unit_id and event_id=rid and id=p_external_id and version=p_expected_version returning id into xid;
 if not found then raise exception 'External response changed; reopen RSVP';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.external_removed','rsvp_external_member',xid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

commit;
