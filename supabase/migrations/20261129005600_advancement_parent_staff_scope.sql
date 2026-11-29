-- 056: staff review and personal family editing are additive, not mutually exclusive.
-- Verified family links allow active staff to act as a parent for their own Scout.
-- This does not assign a Parent role or grant access to other Parent features.
create or replace function toolbox_private.advancement_workbook_scope(p_unit_id uuid)
returns table(scout_id uuid,display_name text,can_edit boolean)
language sql stable security definer set search_path='' as $$
 select s.id,s.display_name,access.can_edit
 from public.members s join public.units u on u.id=s.unit_id and u.slug='troop-120'
 cross join lateral (
  select exists(
   select 1 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active
   where ma.unit_id=p_unit_id and ma.profile_id=(select auth.uid())
   and ((m.member_type='youth' and m.id=s.id and exists(
     select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code='scout'))
    or (m.member_type='adult' and exists(
     select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('parent','admin','leader'))
     and exists(select 1 from public.family_relationships fr where fr.unit_id=p_unit_id and fr.adult_member_id=m.id and fr.scout_member_id=s.id and fr.relationship_type in ('parent','guardian'))))
  ) as can_edit
 ) access
 where s.unit_id=p_unit_id and s.active and s.member_type='youth'
 and (toolbox_private.advancement_is_staff(p_unit_id) or access.can_edit);
$$;
