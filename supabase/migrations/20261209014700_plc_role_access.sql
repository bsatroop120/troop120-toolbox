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
   and exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) a
     where a.subject_id=m.id and a.relationship in ('self','adult'));
$$;
revoke all on function toolbox_private.plc_role_access(uuid) from public,anon,authenticated,service_role;

-- Respect released permissions, verified accounts and approved status-specific roles.
-- Patrol Leaders can edit their own draft under the approved structured workflow,
-- even when their general legacy minutes permission is View. None still denies.
create function toolbox_private.plc_minutes_allowed(p_unit_id uuid,p_status text,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select
  (case when p_status='approved' then a.is_spl or a.is_aspl or a.is_scribe or a.is_sm or a.is_asm
   when p_status in ('draft','returned','submitted') then a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm else false end)
  and (not p_write or (a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm))
  and (not toolbox_private.lp_feature_released(p_unit_id,'plc-minutes') or exists(
    select 1 from toolbox_private.leadership_permission_release r
    cross join lateral toolbox_private.lp_actor_rows(p_unit_id) x
    where r.unit_id=p_unit_id and 'plc-minutes'=any(r.enabled_features)
      and x.subject_id=a.member_id and x.relationship in ('self','adult')
      and case when not p_write then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      when a.is_pl and x.role_code='patrol-leader' then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      else r.matrix->x.role_code->>'plc-minutes' in ('Edit','Manage') end))
 from toolbox_private.plc_role_access(p_unit_id) a),false);
$$;
revoke all on function toolbox_private.plc_minutes_allowed(uuid,text,boolean) from public,anon,authenticated,service_role;

create function public.get_toolbox_plc_role_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('member_id',member_id,
   'can_view',toolbox_private.plc_minutes_allowed(p_unit_id,'draft',false),
   'can_create',toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true),
   'can_review',is_spl and toolbox_private.plc_minutes_allowed(p_unit_id,'submitted',true),
   'can_edit_shared',(is_spl or is_aspl or is_sm) and toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true),
   'can_reopen',(is_spl or is_sm) and toolbox_private.plc_minutes_allowed(p_unit_id,'approved',true),'is_sm',is_sm,'is_asm',is_asm)
   from toolbox_private.plc_role_access(p_unit_id)),
   jsonb_build_object('member_id',null,'can_view',false,'can_create',false,'can_review',false,'can_edit_shared',false,'can_reopen',false,'is_sm',false,'is_asm',false));
$$;
revoke all on function public.get_toolbox_plc_role_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_plc_role_access(uuid) to authenticated;
