-- 061: Count active troop members and patrols without exposing roster or account data.
create function public.get_toolbox_dashboard_counts(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Active troop membership required';end if;
  return jsonb_build_object(
    'active_scouts',(select count(*) from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='youth'),
    'adult_leaders',(select count(*) from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='adult'
      and exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
        where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code='leader')),
    'active_patrols',(select count(*) from public.patrols p where p.unit_id=p_unit_id and p.active)
  );
end;
$$;
revoke all on function public.get_toolbox_dashboard_counts(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_dashboard_counts(uuid) to authenticated;
