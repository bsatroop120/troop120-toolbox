-- Phase 2: read-only adult position controls for existing leadership documents.
-- Existing flat PLC minutes keys are kept intact; document keys are feature:position.
-- No live settings or Drive source permissions are modified.

create or replace function toolbox_private.valid_adult_position_permissions(p_overrides jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if p_overrides is null or jsonb_typeof(p_overrides)<>'object' or octet_length(p_overrides::text)>12000 then return false;end if;
 return not exists(select 1 from jsonb_each(p_overrides) e
  where jsonb_typeof(e.value)<>'string' or not (
   (e.key in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate') and e.value#>>'{}' in ('None','View','Create','Edit','Manage'))
   or (split_part(e.key,':',1) in ('plc-agendas','meeting-plans','committee-minutes')
       and split_part(e.key,':',2) in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate')
       and e.key=split_part(e.key,':',1)||':'||split_part(e.key,':',2)
       and e.value#>>'{}' in ('None','View'))
  ));
end;$$;

create or replace function public.get_toolbox_adult_position_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id;
 return jsonb_build_object('revision',coalesce(s.revision,0),'overrides',coalesce(s.overrides,'{}'::jsonb),'enforced_features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans'));
end;$$;

create or replace function public.save_toolbox_adult_position_permissions(p_unit_id uuid,p_expected_revision integer,p_overrides jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_revision<0 or not toolbox_private.valid_adult_position_permissions(p_overrides) then raise exception 'Invalid position permission settings';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id for update;
 if coalesce(s.revision,0)<>p_expected_revision then raise exception 'Position permissions changed; reopen settings';end if;
 if coalesce(s.overrides,'{}'::jsonb)=p_overrides then return public.get_toolbox_adult_position_permissions(p_unit_id);end if;
 insert into toolbox_private.adult_position_permission_settings(unit_id,revision,overrides,updated_by)
 values(p_unit_id,p_expected_revision+1,p_overrides,auth.uid())
 on conflict(unit_id) do update set revision=excluded.revision,overrides=excluded.overrides,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'permission.adult_positions.saved','unit',p_unit_id,jsonb_build_object('features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans'),'revision',p_expected_revision+1,'previous',coalesce(s.overrides,'{}'::jsonb),'overrides',p_overrides));
 return public.get_toolbox_adult_position_permissions(p_unit_id);
end;$$;

-- Position settings are restrictions within already authorized document access.
-- Unspecified assignments retain their existing grant. A separately authorized
-- parent or Scout role remains independent, and Site Admin rules are unchanged.
create function toolbox_private.adult_document_position_allows(p_unit_id uuid,p_member_id uuid,p_feature text)
returns boolean language sql stable security invoker set search_path='' as $$
 select p_feature in ('plc-agendas','meeting-plans','committee-minutes') and coalesce((
  select bool_or(coalesce(cfg.overrides->>(p_feature||':'||c.code),'View')='View')
  from public.toolbox_adult_positions ap
  cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
  left join toolbox_private.adult_position_permission_settings cfg on cfg.unit_id=ap.unit_id
  where ap.unit_id=p_unit_id and ap.member_id=p_member_id
 ),true);
$$;
revoke all on function toolbox_private.adult_document_position_allows(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Keep legacy archive authorization intact; a denied adult staff position must
-- not regain access via the unreleased legacy document path. Independently
-- authorized parent/admin roles retain exactly their pre-existing privileges.
create function toolbox_private.adult_document_legacy_allows(p_unit_id uuid,p_feature text)
returns boolean language sql stable security invoker set search_path='' as $$
 select not exists(
  select 1 from public.member_accounts ma
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active and m.member_type='adult'
  join public.user_roles ur on ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code='leader'
  where ma.profile_id=auth.uid() and ma.unit_id=p_unit_id
   and not toolbox_private.adult_document_position_allows(p_unit_id,m.id,p_feature)
 ) or exists(
  select 1 from public.member_accounts ma
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id and m.active and m.member_type='adult'
  join public.user_roles ur on ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('parent','admin')
  where ma.profile_id=auth.uid() and ma.unit_id=p_unit_id
 );
$$;
revoke all on function toolbox_private.adult_document_legacy_allows(uuid,text) from public,anon,authenticated,service_role;

create or replace function toolbox_private.lp_resolve(p_unit_id uuid,p_matrix jsonb)
returns table(feature text,access_level text,access_scope text,subject_id uuid,patrol_id uuid,position_code text)
language plpgsql stable security definer set search_path='' as $$
declare a record; f text; cell text; inherited boolean; child_cell text; c record;
begin
 if not toolbox_private.valid_leadership_permission_defaults(p_matrix) then return;end if;
 for a in select * from toolbox_private.lp_actor_rows(p_unit_id) loop
  foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
   cell:=p_matrix->a.role_code->>f;
   if cell='None' or cell is null then continue;end if;
   if a.relationship='adult' and f in ('plc-agendas','meeting-plans','committee-minutes')
    and not toolbox_private.adult_document_position_allows(p_unit_id,a.subject_id,f) then continue;end if;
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

create or replace function public.can_read_toolbox_plc_agendas(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-agendas')
  then toolbox_private.lp_can_read_document(p_unit_id,'plc-agendas')
  else exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
   and coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   and toolbox_private.adult_document_legacy_allows(p_unit_id,'plc-agendas') end;
$$;

create or replace function public.can_read_toolbox_meeting_plans(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'meeting-plans')
  then toolbox_private.lp_can_read_document(p_unit_id,'meeting-plans')
  else exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
   and coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   and toolbox_private.adult_document_legacy_allows(p_unit_id,'meeting-plans') end;
$$;

create or replace function public.can_read_toolbox_committee_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'committee-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'committee-minutes','view')
 else (coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) and toolbox_private.adult_document_legacy_allows(p_unit_id,'committee-minutes')) or toolbox_private.has_site_admin_access(p_unit_id) end;
$$;

create or replace function public.get_toolbox_my_leadership_sections(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r toolbox_private.leadership_permission_release%rowtype; result jsonb:='{}'::jsonb; f text; admin boolean;
begin
 admin:=coalesce(toolbox_private.has_site_admin_access(p_unit_id),false);
 if not admin and not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
 and not exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id))
 then raise exception 'Active unit membership required';end if;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
 foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
  result:=result||jsonb_build_object(f,case when not coalesce(f=any(r.enabled_features),false) then case when f in ('plc-agendas','meeting-plans','committee-minutes') then admin or toolbox_private.adult_document_legacy_allows(p_unit_id,f) else true end
   else admin or exists(select 1 from toolbox_private.lp_resolve(p_unit_id,r.matrix) g where g.feature=f) end);
 end loop;
 return jsonb_build_object('enforced',r.unit_id is not null or exists(select 1 from toolbox_private.adult_position_permission_settings s cross join lateral jsonb_object_keys(s.overrides) k(key) where s.unit_id=p_unit_id and split_part(k.key,':',1) in ('plc-agendas','meeting-plans','committee-minutes')),'features',result);
end;$$;
