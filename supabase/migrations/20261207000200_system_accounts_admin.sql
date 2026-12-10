-- Read-only protected identity metadata for verified Site Admins only.
begin;
create function public.get_toolbox_system_accounts(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then
  raise exception 'Site Admin access required';
 end if;
 select jsonb_build_object(
  'state','bound',
  'account',jsonb_build_object(
   'email',a.email,
   'role',p.role_code,
   'active',toolbox_private.permanent_administrator_ready(p_unit_id),
   'protected',true,
   'participation_excluded',toolbox_private.is_system_profile(p_unit_id,p.profile_id)
  ))
 into result from toolbox_private.permanent_administrator p
 left join auth.users a on a.id=p.profile_id
 where p.unit_id=p_unit_id;
 return coalesce(result,jsonb_build_object('state','unbound','account',null));
end;$$;
revoke all on function public.get_toolbox_system_accounts(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_system_accounts(uuid) to authenticated;
commit;
