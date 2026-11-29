-- 045: ASPL coordinates PLC reports; retain all existing role and family scopes.
create or replace function toolbox_private.leadership_report_actor(p_unit_id uuid)
returns table(member_id uuid,member_name text,supervisor boolean)
language sql stable security definer set search_path='' as $$
  select m.id,m.display_name,
    ((m.member_type='adult' and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('leader','admin'))) or
      (m.member_type='youth' and (
        exists(select 1 from public.toolbox_scout_responsibilities sr
          where sr.unit_id=m.unit_id and sr.member_id=m.id and sr.position_code in ('senior-patrol-leader','assistant-senior-patrol-leader'))
        or exists(select 1 from public.patrol_members pm
          join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
          where pm.unit_id=m.unit_id and pm.member_id=m.id and pm.patrol_position='assistant-patrol-leader')
      )))
  from public.member_accounts ma
  join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
  join public.units u on u.id=ma.unit_id and u.slug='troop-120'
  where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
    and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id
      and ((m.member_type='adult' and ur.role_code in ('leader','admin','parent'))
        or (m.member_type='youth' and ur.role_code='scout')));
$$;
