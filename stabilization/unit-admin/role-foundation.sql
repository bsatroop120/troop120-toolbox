-- DRAFT: isolated authorization foundation; not a deployable migration.
-- Keep legacy admin role code and permissions intact until all RPCs are classified.
begin;
insert into public.roles(code,name) values('unit_admin','Unit administrator');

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
 if exists(select 1 from public.user_roles ur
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
commit;
