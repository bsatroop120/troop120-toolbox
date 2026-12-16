-- Allow an active adult to manage their own linked details as well as existing member administrators.
create or replace function toolbox_private.require_adult_trip_admin(p_unit_id uuid,p_member_id uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null
  or not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and active and member_type='adult')
  or toolbox_private.is_system_member(p_unit_id,p_member_id)
  or not (
   coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'members'),false)
   or (exists(select 1 from public.member_accounts where unit_id=p_unit_id and member_id=p_member_id and profile_id=auth.uid())
    and exists(select 1 from public.user_roles where unit_id=p_unit_id and profile_id=auth.uid()))
  ) then
  raise exception 'Adult management access required' using errcode='42501';
 end if;
end
$$;
