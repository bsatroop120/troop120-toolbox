-- Phase 4: enforce adult position caps for equipment and announcement administration.
-- Existing account grants remain ceilings; Site Admin and independent Scout/parent scopes are unchanged.
-- Active troop notices remain visible under the existing broadcast policy. No live data is modified.

create or replace function toolbox_private.valid_adult_position_permissions(p_overrides jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if p_overrides is null or jsonb_typeof(p_overrides)<>'object' or octet_length(p_overrides::text)>12000 then return false;end if;
 return not exists(select 1 from jsonb_each(p_overrides) e
  where jsonb_typeof(e.value)<>'string' or not (
   (e.key in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate') and e.value#>>'{}' in ('None','View','Create','Edit','Manage'))
   or (split_part(e.key,':',1) in ('plc-agendas','meeting-plans','committee-minutes','reports','attendance','quartermaster','announcements')
       and split_part(e.key,':',2) in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate')
       and e.key=split_part(e.key,':',1)||':'||split_part(e.key,':',2)
       and (e.value#>>'{}' in ('None','View') or (split_part(e.key,':',1) in ('attendance','quartermaster','announcements') and e.value#>>'{}' in ('Edit','Manage'))))
  ));
end;$$;

create or replace function public.get_toolbox_adult_position_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id;
 return jsonb_build_object('revision',coalesce(s.revision,0),'overrides',coalesce(s.overrides,'{}'::jsonb),'enforced_features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans')
 ||case when toolbox_private.lp_feature_released(p_unit_id,'reports') then jsonb_build_array('reports') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then jsonb_build_array('attendance') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'quartermaster') then jsonb_build_array('quartermaster') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'announcements') then jsonb_build_array('announcements') else '[]'::jsonb end);
end;$$;

create or replace function public.save_toolbox_adult_position_permissions(p_unit_id uuid,p_expected_revision integer,p_overrides jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_revision<0 or not toolbox_private.valid_adult_position_permissions(p_overrides) then raise exception 'Invalid position permission settings';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if exists(select 1 from jsonb_object_keys(p_overrides) k(key)
  where split_part(k.key,':',1) in ('reports','attendance','quartermaster','announcements')
   and not toolbox_private.lp_feature_released(p_unit_id,split_part(k.key,':',1))) then raise exception 'Save existing Leadership Permissions before configuring reports, attendance, equipment or announcements';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id for update;
 if coalesce(s.revision,0)<>p_expected_revision then raise exception 'Position permissions changed; reopen settings';end if;
 if coalesce(s.overrides,'{}'::jsonb)=p_overrides then return public.get_toolbox_adult_position_permissions(p_unit_id);end if;
 insert into toolbox_private.adult_position_permission_settings(unit_id,revision,overrides,updated_by)
 values(p_unit_id,p_expected_revision+1,p_overrides,auth.uid())
 on conflict(unit_id) do update set revision=excluded.revision,overrides=excluded.overrides,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'permission.adult_positions.saved','unit',p_unit_id,jsonb_build_object('features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans','reports','attendance','quartermaster','announcements'),'revision',p_expected_revision+1,'previous',coalesce(s.overrides,'{}'::jsonb),'overrides',p_overrides));
 return public.get_toolbox_adult_position_permissions(p_unit_id);
end;$$;

create or replace function public.set_toolbox_leadership_permission_release(p_unit_id uuid,p_expected_defaults_revision integer,p_expected_release_revision integer,p_activate boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d toolbox_private.leadership_permission_defaults%rowtype; r toolbox_private.leadership_permission_release%rowtype;
 features text[]:=array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'];
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_activate is null or p_expected_defaults_revision is null or p_expected_release_revision is null
 or p_expected_defaults_revision<0 or p_expected_release_revision<0 then raise exception 'Invalid release request';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into d from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id for update;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id for update;
 if coalesce(d.revision,0)<>p_expected_defaults_revision or coalesce(r.revision,0)<>p_expected_release_revision
 then raise exception 'Permission revisions changed; reload before activation';end if;
 if p_activate then
  if d.unit_id is null or not toolbox_private.valid_leadership_permission_defaults(d.matrix)
  then raise exception 'Save valid unit defaults before activation';end if;
  if r.revision=d.revision and r.matrix=d.matrix and r.enabled_features=features then
   return public.get_toolbox_leadership_permission_release(p_unit_id);
  end if;
  insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_at,released_by)
  values(p_unit_id,d.revision,d.matrix,features,clock_timestamp(),auth.uid())
  on conflict(unit_id) do update set revision=excluded.revision,matrix=excluded.matrix,
   enabled_features=excluded.enabled_features,released_at=excluded.released_at,released_by=excluded.released_by;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'permission.leadership.activated','unit',p_unit_id,
   jsonb_build_object('previous_revision',coalesce(r.revision,0),'revision',d.revision,'features',features));
 elsif r.unit_id is not null then
  if exists(select 1 from toolbox_private.adult_position_permission_settings s
   cross join lateral jsonb_object_keys(s.overrides) k(key) where s.unit_id=p_unit_id
    and split_part(k.key,':',1) in ('reports','attendance','quartermaster','announcements')) then
   raise exception 'Reset adult position overrides for reports, attendance, equipment and announcements before deactivating leadership permissions';end if;
  delete from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'permission.leadership.deactivated','unit',p_unit_id,
   jsonb_build_object('previous_revision',r.revision,'revision',0));
 end if;
 return public.get_toolbox_leadership_permission_release(p_unit_id);
end;$$;

create or replace function toolbox_private.adult_report_attendance_level(p_unit_id uuid,p_member_id uuid,p_feature text,p_base integer)
returns integer language sql stable security invoker set search_path='' as $$
 select case when p_feature not in ('reports','attendance','quartermaster','announcements') or p_base not between 0 and 3 then 0 else
 coalesce((select max(least(p_base,case cfg.overrides->>(p_feature||':'||c.code)
  when 'None' then 0 when 'View' then 1 when 'Edit' then 2 when 'Manage' then 3 else p_base end))
  from public.toolbox_adult_positions ap
  cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
  left join toolbox_private.adult_position_permission_settings cfg on cfg.unit_id=ap.unit_id
  where ap.unit_id=p_unit_id and ap.member_id=p_member_id),p_base) end;
$$;

create or replace function toolbox_private.lp_resolve(p_unit_id uuid,p_matrix jsonb)
returns table(feature text,access_level text,access_scope text,subject_id uuid,patrol_id uuid,position_code text)
language plpgsql stable security definer set search_path='' as $$
declare a record; f text; cell text; inherited boolean; child_cell text; c record; adult_level integer;
begin
 if not toolbox_private.valid_leadership_permission_defaults(p_matrix) then return;end if;
 for a in select * from toolbox_private.lp_actor_rows(p_unit_id) loop
  foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
   cell:=p_matrix->a.role_code->>f;
   if cell='None' or cell is null then continue;end if;
   if a.relationship='adult' and f in ('plc-agendas','meeting-plans','committee-minutes')
    and not toolbox_private.adult_document_position_allows(p_unit_id,a.subject_id,f) then continue;end if;
   if a.relationship='adult' and f='reports' and cell in ('View All','View All + Own')
    and toolbox_private.adult_report_attendance_level(p_unit_id,a.subject_id,f,1)=0 then continue;end if;
   if a.relationship='adult' and f in ('attendance','quartermaster','announcements') and cell in ('View','Edit','Manage') then
    adult_level:=toolbox_private.adult_report_attendance_level(p_unit_id,a.subject_id,f,case cell when 'View' then 1 when 'Edit' then 2 when 'Manage' then 3 end);
    cell:=case adult_level when 1 then 'View' when 2 then 'Edit' when 3 then 'Manage' else 'None' end;
    if cell='None' then continue;end if;
   end if;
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
