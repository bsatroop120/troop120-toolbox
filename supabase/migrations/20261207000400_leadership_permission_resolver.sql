-- Compute current scoped permissions from the stored matrix and live assignments.
-- Document predicates and the separately reviewed PLC minutes migration use release gates. No release RPC
-- is granted; without an explicit later reviewed release, legacy access remains.
create function toolbox_private.lp_scout_positions(p_unit_id uuid,p_member_id uuid)
returns table(position_code text,report_patrol_id uuid,own_patrol_id uuid)
language sql stable security definer set search_path='' as $$
 with scout as (
  select m.id from public.members m
  where m.unit_id=p_unit_id and m.id=p_member_id and m.active and m.member_type='youth'
 ), patrol as (
  select pm.patrol_position,p.id from public.patrol_members pm
  join scout s on s.id=pm.member_id
  join public.patrols p on p.id=pm.patrol_id and p.unit_id=pm.unit_id and p.active
  where pm.unit_id=p_unit_id
 ), assigned as (
  select c.code as position_code,null::uuid as report_patrol_id,(select id from patrol) as own_patrol_id
  from public.toolbox_scout_responsibilities sr join scout s on s.id=sr.member_id
  cross join lateral unnest(array_remove(array_prepend(sr.position_code,sr.extra_position_codes),null)) c(code)
  where sr.unit_id=p_unit_id
  union
  select p.patrol_position,p.id,p.id from patrol p
  where p.patrol_position in ('patrol-leader','assistant-patrol-leader')
 )
 select a.position_code,a.report_patrol_id,a.own_patrol_id from assigned a
 union all
 select 'troop-member',null::uuid,(select id from patrol) from scout
 where not exists(select 1 from assigned);
$$;
revoke all on function toolbox_private.lp_scout_positions(uuid,uuid) from public,anon,authenticated,service_role;

create function toolbox_private.lp_actor_rows(p_unit_id uuid)
returns table(role_code text,relationship text,subject_id uuid,report_patrol_id uuid,own_patrol_id uuid)
language sql stable security definer set search_path='' as $$
 with actor as (
  select m.id,m.member_type,ma.profile_id
  from public.member_accounts ma
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active
  join auth.users a on a.id=ma.profile_id and a.email_confirmed_at is not null and nullif(btrim(a.email),'') is not null
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
   and not toolbox_private.is_system_profile(p_unit_id,ma.profile_id)
 ), assigned_roles as (
  select a.id,a.member_type,ur.role_code from actor a
  join public.user_roles ur on ur.unit_id=p_unit_id and ur.profile_id=a.profile_id
 )
 select case r.role_code when 'unit_admin' then 'adult-admin' else 'adult-leader' end,
  'adult',r.id,null::uuid,null::uuid
 from assigned_roles r where r.member_type='adult' and r.role_code in ('unit_admin','leader')
 union all
 select sp.position_code,'self',r.id,sp.report_patrol_id,sp.own_patrol_id
 from assigned_roles r cross join lateral toolbox_private.lp_scout_positions(p_unit_id,r.id) sp
 where r.member_type='youth' and r.role_code='scout'
 and toolbox_private.scout_account_consent_valid(p_unit_id,r.id)
 union all
 select 'parent','linked',m.id,null::uuid,null::uuid
 from assigned_roles r
 join public.family_relationships fr on fr.unit_id=p_unit_id and fr.adult_member_id=r.id
 join public.members m on m.unit_id=fr.unit_id and m.id=fr.scout_member_id and m.active and m.member_type='youth'
 where r.member_type='adult' and r.role_code='parent';
$$;
revoke all on function toolbox_private.lp_actor_rows(uuid) from public,anon,authenticated,service_role;

-- A grant is scoped: unit, own report position, linked Scout, assigned patrol,
-- or inventory-summary (no unrelated member checkout/repair identities).
-- "edit" includes view; "manage" includes edit. Never collapse scoped grants
-- into a single maximum, which would make a patrol/child grant troop-wide.
create function toolbox_private.lp_resolve(p_unit_id uuid,p_matrix jsonb)
returns table(feature text,access_level text,access_scope text,subject_id uuid,patrol_id uuid,position_code text)
language plpgsql stable security definer set search_path='' as $$
declare a record; f text; cell text; inherited boolean; child_cell text; c record;
begin
 if not toolbox_private.valid_leadership_permission_defaults(p_matrix) then return;end if;
 for a in select * from toolbox_private.lp_actor_rows(p_unit_id) loop
  foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
   cell:=p_matrix->a.role_code->>f;
   if cell='None' or cell is null then continue;end if;
   feature:=f;access_level:=null;access_scope:=null;subject_id:=null;patrol_id:=null;position_code:=null;
   if f='reports' then
    -- Submitted reports can be reviewed across a unit; private drafts
    -- remain owner/verified-linked-parent only. Assignment scope is retained.
    if a.relationship='linked' then
     if cell in ('Linked Scout','View All') then
      access_level:=case when cell='Linked Scout' then 'edit' else 'view' end;access_scope:='linked';subject_id:=a.subject_id;return next;
     end if;
    else
     if cell in ('View All','View All + Own') then
      access_level:='view';access_scope:='unit';return next;
     end if;
     if a.relationship='self' and a.role_code<>'troop-member' and cell in ('Own Reports','View All + Own') then
      access_level:='edit';access_scope:='own-position';subject_id:=a.subject_id;
      patrol_id:=a.report_patrol_id;position_code:=a.role_code;return next;
     end if;
    end if;
    continue;
   end if;
   if f='committee-minutes' and a.relationship='self' then continue;end if;
   if a.relationship='linked' then
    inherited:=cell in ('Inherit','Inherit – View Only');
    if inherited then
     -- Evaluate actual linked Scout assignments, including Scouts without a
     -- login. Inherited permissions never confer broad adult administration.
     if f='committee-minutes' then continue;end if;
     if not exists(select 1 from toolbox_private.lp_scout_positions(p_unit_id,a.subject_id) sp
      where p_matrix->sp.position_code->>f in ('View','Edit','Manage','Own Patrol')
       and (p_matrix->sp.position_code->>f<>'Own Patrol' or sp.own_patrol_id is not null)) then continue;end if;
    end if;
    if f='attendance' then
     access_level:='view';access_scope:='linked';subject_id:=a.subject_id;return next;
    elsif f='quartermaster' then
     access_level:='view';access_scope:='inventory-summary';return next;
    else
     -- Linked role alone does not grant unit-wide mutations. Independently
     -- assigned Adult Leader/Troop Admin rights are resolved separately.
     access_level:='view';access_scope:='unit';return next;
    end if;
    continue;
   end if;
   if cell='Own Patrol' then
    if f='attendance' and a.relationship='self' and a.own_patrol_id is not null then
     access_level:='edit';access_scope:='patrol';patrol_id:=a.own_patrol_id;return next;
    end if;
    continue;
   end if;
   access_level:=case cell when 'View' then 'view' when 'Edit' then 'edit' when 'Manage' then 'manage' end;
   if access_level is null then continue;end if;
   if a.role_code='adult-admin' and access_level in ('edit','manage') and f in ('attendance','quartermaster','announcements') then
    if not toolbox_private.can_manage_unit_permission(p_unit_id,case f when 'quartermaster' then 'equipment' else f end) then
     access_level:='view';
    end if;
   end if;
   access_scope:='unit';return next;
  end loop;
 end loop;
end;$$;
revoke all on function toolbox_private.lp_resolve(uuid,jsonb) from public,anon,authenticated,service_role;

-- Separate staged defaults from a released snapshot. Only the reviewed document and minutes features can be named here;
-- no authenticated caller can activate it.
create table toolbox_private.leadership_permission_release(
 unit_id uuid primary key references public.units(id) on delete restrict,
 revision integer not null check(revision>0),
 matrix jsonb not null check(toolbox_private.valid_leadership_permission_defaults(matrix)),
 enabled_features text[] not null check(cardinality(enabled_features)>0 and enabled_features <@ array['plc-agendas','meeting-plans','plc-minutes','reports']::text[] and array_position(enabled_features,null) is null),
 released_at timestamptz not null default clock_timestamp(),
 released_by uuid not null references public.profiles(id) on delete restrict
);
alter table toolbox_private.leadership_permission_release enable row level security;
revoke all on toolbox_private.leadership_permission_release from public,anon,authenticated,service_role;

create function toolbox_private.lp_feature_released(p_unit_id uuid,p_feature text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.leadership_permission_release r
 where r.unit_id=p_unit_id and p_feature=any(r.enabled_features));
$$;
create function toolbox_private.lp_can_read_document(p_unit_id uuid,p_feature text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_feature in ('plc-agendas','meeting-plans') and (
 toolbox_private.has_site_admin_access(p_unit_id) or exists(
  select 1 from toolbox_private.leadership_permission_release r
  cross join lateral toolbox_private.lp_resolve(p_unit_id,r.matrix) g
  where r.unit_id=p_unit_id and p_feature=any(r.enabled_features)
   and g.feature=p_feature and g.access_scope='unit' and g.access_level in ('view','edit','manage')
 ));
$$;
revoke all on function toolbox_private.lp_feature_released(uuid,text),toolbox_private.lp_can_read_document(uuid,text) from public,anon,authenticated,service_role;

-- The already deployed Drive edge functions call these exact RPCs before
-- and after their external reads. Existing source admin rules stay intact.
create or replace function public.can_read_toolbox_plc_agendas(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-agendas')
  then toolbox_private.lp_can_read_document(p_unit_id,'plc-agendas')
  else exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
   and coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) end;
$$;
create or replace function public.can_read_toolbox_meeting_plans(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'meeting-plans')
  then toolbox_private.lp_can_read_document(p_unit_id,'meeting-plans')
  else exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
   and coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) end;
$$;

-- Self-only preview of staged grants. It is expressly NOT authorization
-- and does not expose the matrix, other accounts or names.
create function public.get_toolbox_my_leadership_permission_preview(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id)
  and not exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id))
 then raise exception 'Active unit membership required';end if;
 select jsonb_build_object('revision',d.revision,'configured',true,'enforced',false,
  'grants',coalesce((select jsonb_agg(to_jsonb(g)) from (select distinct * from toolbox_private.lp_resolve(p_unit_id,d.matrix)) g),'[]'::jsonb))
 into data from toolbox_private.leadership_permission_defaults d where d.unit_id=p_unit_id;
 return coalesce(data,jsonb_build_object('revision',0,'configured',false,'enforced',false,'grants','[]'::jsonb));
end;$$;
revoke all on function public.get_toolbox_my_leadership_permission_preview(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_my_leadership_permission_preview(uuid) to authenticated;
