-- PLC role checks are independent of the legacy report supervisor flag.
-- They do not alter the existing minutes or attendance policies.
create function toolbox_private.plc_role_access(p_unit_id uuid)
returns table(member_id uuid,is_spl boolean,is_aspl boolean,is_scribe boolean,is_pl boolean,is_sm boolean,is_asm boolean)
language sql stable security definer set search_path='' as $$
 select m.id,
   coalesce(sr.position_code='senior-patrol-leader' or 'senior-patrol-leader'=any(sr.extra_position_codes),false),
   coalesce(sr.position_code='assistant-senior-patrol-leader' or 'assistant-senior-patrol-leader'=any(sr.extra_position_codes),false),
   coalesce(sr.position_code='scribe' or 'scribe'=any(sr.extra_position_codes),false),
   coalesce(pm.patrol_position='patrol-leader' and p.active,false),
   coalesce(ap.unit_position='scoutmaster' or 'scoutmaster'=any(ap.extra_unit_positions),false),
   coalesce(ap.unit_position='assistant-scoutmaster' or 'assistant-scoutmaster'=any(ap.extra_unit_positions),false)
 from public.member_accounts ma
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
 left join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id and m.member_type='youth'
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id and m.member_type='adult'
 left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id and m.member_type='youth'
 left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id
 where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
   and exists(select 1 from public.user_roles ur where ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
     and ((m.member_type='youth' and ur.role_code='scout') or (m.member_type='adult' and ur.role_code in ('leader','admin','parent'))));
$$;
revoke all on function toolbox_private.plc_role_access(uuid) from public,anon,authenticated,service_role;

create function public.get_toolbox_plc_role_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('member_id',member_id,
   'can_view',is_spl or is_aspl or is_scribe or is_pl or is_sm or is_asm,
   'can_create',is_spl or is_aspl or is_scribe or is_pl or is_sm,
   'can_review',is_spl,'can_edit_shared',is_spl or is_aspl or is_sm,'can_reopen',is_spl or is_sm,'is_sm',is_sm,'is_asm',is_asm)
   from toolbox_private.plc_role_access(p_unit_id)),
   jsonb_build_object('member_id',null,'can_view',false,'can_create',false,'can_review',false,'can_edit_shared',false,'can_reopen',false,'is_sm',false,'is_asm',false));
$$;
revoke all on function public.get_toolbox_plc_role_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_plc_role_access(uuid) to authenticated;
