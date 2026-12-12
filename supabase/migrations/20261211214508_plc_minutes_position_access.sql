-- Enforce PLC position grants in historical minutes RLS, RPCs, and navigation.
-- No stored minutes, member data, or permission settings are changed.
CREATE FUNCTION toolbox_private.adult_plc_minutes_level_for_matrix(p_unit_id uuid, p_matrix jsonb)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with staff as (
  select x.subject_id,
   bool_or(p_matrix is null or coalesce(p_matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage'),false)) as can_view,
   bool_or(p_matrix is null or coalesce(p_matrix->x.role_code->>'plc-minutes' in ('Edit','Manage'),false)) as legacy_write
  from toolbox_private.lp_actor_rows(p_unit_id) x
  where x.relationship='adult' group by x.subject_id
 ), positions as (
  select distinct s.legacy_write,c.code
  from staff s join public.toolbox_adult_positions ap on ap.unit_id=p_unit_id and ap.member_id=s.subject_id
  cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
  where s.can_view
 )
 select coalesce(max(case cfg.overrides->>p.code
  when 'None' then 0 when 'View' then 1 when 'Create' then 2 when 'Edit' then 3 when 'Manage' then 4
  else case when p.code='scoutmaster' then case when p.legacy_write then 4 else 1 end when p.code in ('assistant-scoutmaster','treasurer') then 2 else 0 end end),0)
 from positions p left join toolbox_private.adult_position_permission_settings cfg on cfg.unit_id=p_unit_id;
$function$;
revoke all on function toolbox_private.adult_plc_minutes_level_for_matrix(uuid,jsonb) from public,anon,authenticated,service_role;

create or replace function toolbox_private.adult_plc_minutes_level(p_unit_id uuid)
returns integer language sql stable set search_path='' as $$
 select toolbox_private.adult_plc_minutes_level_for_matrix(p_unit_id,
  (select r.matrix from toolbox_private.leadership_permission_release r
   where r.unit_id=p_unit_id and 'plc-minutes'=any(r.enabled_features)));
$$;

CREATE OR REPLACE FUNCTION toolbox_private.lp_resolve(p_unit_id uuid, p_matrix jsonb)
 RETURNS TABLE(feature text, access_level text, access_scope text, subject_id uuid, patrol_id uuid, position_code text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a record; f text; cell text; inherited boolean; child_cell text; c record; adult_level integer;
begin
 if not toolbox_private.valid_leadership_permission_defaults(p_matrix) then return;end if;
 for a in select * from toolbox_private.lp_actor_rows(p_unit_id) loop
  foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
   cell:=p_matrix->a.role_code->>f;
   if cell='None' or cell is null then continue;end if;
   -- The historical archive has no own-draft ownership. Create grants archive read only.
   -- Structured minutes retain the separate own-draft creation workflow.
   if a.relationship='adult' and f='plc-minutes' then
    adult_level:=toolbox_private.adult_plc_minutes_level_for_matrix(p_unit_id,p_matrix);
    cell:=case when adult_level>=4 then 'Manage' when adult_level=3 then 'Edit'
      when adult_level in (1,2) then 'View' else 'None' end;
    if cell='None' then continue;end if;
   end if;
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
end;$function$;

-- Existing RLS and save/remove RPCs call these checks (mutations recheck after locking).
-- Unreleased units also respect adult position grants and verified independent roles.
CREATE OR REPLACE FUNCTION public.can_read_toolbox_plc_minutes(p_unit_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'plc-minutes','view')
 else toolbox_private.has_site_admin_access(p_unit_id)
  or toolbox_private.adult_plc_minutes_level(p_unit_id)>=1
  or exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) a where a.relationship in ('self','linked')) end;
$function$;

CREATE OR REPLACE FUNCTION public.can_edit_toolbox_plc_minutes(p_unit_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'plc-minutes','edit')
 else toolbox_private.has_site_admin_access(p_unit_id)
  or toolbox_private.adult_plc_minutes_level(p_unit_id)>=3
  or exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) a
   where a.relationship='self' and a.role_code in ('scribe','senior-patrol-leader','assistant-senior-patrol-leader')) end;
$function$;

CREATE OR REPLACE FUNCTION public.get_toolbox_my_leadership_sections(p_unit_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r toolbox_private.leadership_permission_release%rowtype; result jsonb:='{}'::jsonb; f text; admin boolean;
begin
 admin:=coalesce(toolbox_private.has_site_admin_access(p_unit_id),false);
 if not admin and not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
 and not exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id))
 then raise exception 'Active unit membership required';end if;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
 foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
  result:=result||jsonb_build_object(f,case when f='plc-minutes'
   then public.can_read_toolbox_plc_minutes(p_unit_id)
   when not coalesce(f=any(r.enabled_features),false) then case when f in ('plc-agendas','meeting-plans','committee-minutes') then admin or toolbox_private.adult_document_legacy_allows(p_unit_id,f) else true end
   else admin or exists(select 1 from toolbox_private.lp_resolve(p_unit_id,r.matrix) g where g.feature=f) end);
 end loop;
 return jsonb_build_object('enforced',true,'features',result);
end;$function$;
