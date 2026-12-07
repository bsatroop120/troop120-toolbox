-- Release-gated integration with the existing hybrid inventory. All current
-- writes and history already use qm_lock/qm_access. Keep legacy behavior until
-- explicitly released. Inventory admin is a feature grant, not a unit role.
alter table toolbox_private.leadership_permission_release
 drop constraint leadership_permission_release_enabled_features_check,
 add constraint leadership_permission_release_enabled_features_check check(cardinality(enabled_features)>0 and enabled_features <@ array['plc-agendas','meeting-plans','plc-minutes','reports','attendance','quartermaster']::text[] and array_position(enabled_features,null) is null);

create or replace function toolbox_private.qm_access(p_unit_id uuid)
returns text language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'quartermaster') then
  case when toolbox_private.lp_unit_allows(p_unit_id,'quartermaster','manage') then 'admin'
   when toolbox_private.lp_unit_allows(p_unit_id,'quartermaster','edit') then 'manager'
   when toolbox_private.lp_unit_allows(p_unit_id,'quartermaster','view') or exists(
    select 1 from toolbox_private.leadership_permission_release r
    cross join lateral toolbox_private.lp_resolve(p_unit_id,r.matrix) g
    where r.unit_id=p_unit_id and g.feature='quartermaster' and g.access_level='view' and g.access_scope='inventory-summary'
   ) then 'reader'
   else 'none' end
 else coalesce((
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
 ),'none') end;
$$;

-- Explicit allowlist: viewers see equipment identities, grouping, condition,
-- status, assignment and due dates, not recipient/person identifiers, private
-- notes, repair details, transactions, or purchase/financial information.
-- Do not build this by subtracting keys from a complete private record.
create function toolbox_private.lp_qm_summary(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('access','reader','summary_only',true,'unit',(select name from public.units where id=p_unit_id),
  'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sort_order',c.sort_order,'archived',c.archived) order by c.sort_order,c.name) from toolbox_private.qm_categories c where c.unit_id=p_unit_id),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'category_id',g.category_id,'name',g.name,'brand',g.brand,'model',g.model) order by g.name,g.id) from toolbox_private.qm_groups g where g.unit_id=p_unit_id),'[]'::jsonb),
  'assets',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'group_id',a.group_id,'asset_id',a.asset_id,'status',a.status,'condition',a.condition,'patrol_id',a.patrol_id,'patrol_name',a.patrol_name,
   'checkout',case when x.id is null then null else jsonb_build_object('recipient_name','Checked out','expected_return',x.expected_return) end,
   'repair',case when rp.id is null then null else jsonb_build_object('issue','Repair needed') end) order by a.asset_id)
   from toolbox_private.qm_assets a
   left join toolbox_private.qm_checkouts x on x.unit_id=a.unit_id and x.asset_uuid=a.id and x.closed_at is null
   left join toolbox_private.qm_repairs rp on rp.unit_id=a.unit_id and rp.asset_uuid=a.id and rp.completed_at is null
   where a.unit_id=p_unit_id),'[]'::jsonb),
  'patrols',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from public.patrols p where p.unit_id=p_unit_id and p.active),'[]'::jsonb),
  'members','[]'::jsonb,'events','[]'::jsonb,'history_events','[]'::jsonb,'suggestions','[]'::jsonb);
$$;
revoke all on function toolbox_private.lp_qm_summary(uuid) from public,anon,authenticated,service_role;

create or replace function public.get_toolbox_quartermaster_v2(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare access text:=toolbox_private.qm_access(p_unit_id); manager boolean;
begin
 if access='none' then raise exception 'Quartermaster access required';end if;
 if access='reader' and toolbox_private.lp_feature_released(p_unit_id,'quartermaster') then
  return toolbox_private.lp_qm_summary(p_unit_id);
 end if;
 manager:=access in ('admin','manager');
 return jsonb_build_object('access',access,'unit', (select name from public.units where id=p_unit_id),
  'categories',coalesce((select jsonb_agg(to_jsonb(c)-'unit_id' order by sort_order,name) from toolbox_private.qm_categories c where c.unit_id=p_unit_id),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(to_jsonb(g)-'unit_id' order by name,id) from toolbox_private.qm_groups g where g.unit_id=p_unit_id),'[]'::jsonb),
  'assets',coalesce((select jsonb_agg((to_jsonb(a)-'unit_id')||jsonb_build_object('checkout',case when x.id is null then null else case when manager then to_jsonb(x)-'unit_id' else jsonb_build_object('recipient_name',x.recipient_name,'recipient_type',x.recipient_type,'recipient_id',x.recipient_id,'event_key',x.event_key,'event_title',x.event_title,'checkout_at',x.checkout_at,'expected_return',x.expected_return) end end,'repair',case when rp.id is null then null else case when manager then (to_jsonb(rp)-'unit_id')||jsonb_build_object('reported_by_name',(select display_name from public.profiles where id=rp.reported_by)) else jsonb_build_object('issue',rp.issue,'reported_at',rp.reported_at) end end) order by a.asset_id)
    from toolbox_private.qm_assets a left join toolbox_private.qm_checkouts x on x.unit_id=a.unit_id and x.asset_uuid=a.id and x.closed_at is null
    left join toolbox_private.qm_repairs rp on rp.unit_id=a.unit_id and rp.asset_uuid=a.id and rp.completed_at is null where a.unit_id=p_unit_id),'[]'::jsonb),
  'patrols',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from public.patrols p where p.unit_id=p_unit_id and p.active),'[]'::jsonb),
  'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'type',m.member_type) order by m.display_name) from public.members m where manager and m.unit_id=p_unit_id and m.active and not toolbox_private.is_system_member(m.unit_id,m.id) and (m.member_type='youth' or exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('leader','admin') where ma.unit_id=m.unit_id and ma.member_id=m.id))),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(jsonb_build_object('key',e.event_key,'title',e.title,'starts_at',e.starts_at) order by e.starts_at) from toolbox_private.rsvp_groups(p_unit_id) e where manager),'[]'::jsonb),
  'history_events',coalesce((select jsonb_agg(to_jsonb(ev) order by ev.title) from (select distinct event_key as key,event_title as title from toolbox_private.qm_checkouts where unit_id=p_unit_id and event_key is not null and manager) ev),'[]'::jsonb),
  'suggestions',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'category',l.category) order by l.name)
    from toolbox_private.quartermaster_items l where manager and l.unit_id=p_unit_id and l.active and l.condition='unverified'
     and not exists(select 1 from toolbox_private.qm_suggestion_resolutions q where q.unit_id=l.unit_id and q.legacy_id=l.id)),'[]'::jsonb));
end;$$;
