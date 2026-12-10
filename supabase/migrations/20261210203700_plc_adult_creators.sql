-- Position-specific structured PLC minutes creation; no general adult role grant.
-- The existing role resolver verifies active, linked and verified adult staff.
-- Preserve SPL review, SM reopening, shared editing and all existing admin checks.
create function toolbox_private.plc_minutes_is_treasurer(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.toolbox_adult_positions ap
 join public.members m on m.id=ap.member_id and m.unit_id=ap.unit_id and m.active and m.member_type='adult'
 where ap.unit_id=p_unit_id and ap.member_id=p_member_id and 'treasurer'=any(ap.committee_positions)
 and exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) a where a.subject_id=m.id and a.relationship='adult'));
$$;
revoke all on function toolbox_private.plc_minutes_is_treasurer(uuid,uuid) from public,anon,authenticated,service_role;

-- Like the existing Patrol Leader exception, a non-None matrix cell enables
-- the explicitly assigned role to create/edit its own structured draft. None remains a denial.
create or replace function toolbox_private.plc_minutes_allowed(p_unit_id uuid,p_status text,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select
  (case when p_status='approved' then a.is_spl or a.is_aspl or a.is_scribe or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)
   when p_status in ('draft','returned','submitted') then a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id) else false end)
  and (not p_write or (a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)))
  and (not toolbox_private.lp_feature_released(p_unit_id,'plc-minutes') or exists(
    select 1 from toolbox_private.leadership_permission_release r
    cross join lateral toolbox_private.lp_actor_rows(p_unit_id) x
    where r.unit_id=p_unit_id and 'plc-minutes'=any(r.enabled_features)
      and x.subject_id=a.member_id and x.relationship in ('self','adult')
      and case when not p_write then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      when (a.is_pl and x.role_code='patrol-leader') or ((a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)) and x.relationship='adult') then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      else r.matrix->x.role_code->>'plc-minutes' in ('Edit','Manage') end))
 from toolbox_private.plc_role_access(p_unit_id) a),false);
$$;

create or replace function public.save_structured_plc_minutes(p_unit_id uuid,p_id uuid,p_agenda_id text,p_meeting_date date,p_content jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) then raise exception 'PLC minutes edit access required';end if;
 if p_content is null or jsonb_typeof(p_content)<>'object' or octet_length(p_content::text)>500000 or p_meeting_date is null
   or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid minutes fields';end if;
 if p_id is null then
   if not(a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)) or p_expected_version<>0 then raise exception 'PLC minutes create access required';end if;
   insert into toolbox_private.plc_minutes_documents(unit_id,creator_member_id,agenda_id,meeting_date,content)
    values(p_unit_id,a.member_id,p_agenda_id,p_meeting_date,p_content) returning * into d;
 else
   select * into d from toolbox_private.plc_minutes_documents where id=p_id and unit_id=p_unit_id and deleted_at is null for update;
   if not found or d.version<>p_expected_version then raise exception 'Minutes changed; reopen before saving';end if;
   if not toolbox_private.plc_minutes_allowed(p_unit_id,d.status,true) or not ((d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_aspl or a.is_sm)) or (d.status='submitted' and a.is_spl)) then raise exception 'PLC minutes edit access required';end if;
   if d.agenda_id is distinct from p_agenda_id then raise exception 'Agenda cannot be changed';end if;
   update toolbox_private.plc_minutes_documents set content=p_content,meeting_date=p_meeting_date,version=version+1,updated_at=clock_timestamp() where id=d.id returning * into d;
 end if;
 return to_jsonb(d);
end;$$;

-- Provide the same participation context needed to prepare minutes as the Scribe.
create or replace function public.get_plc_participation_data(p_unit_id uuid,p_minutes_id uuid,p_patrol_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; own_patrol uuid; meeting_status text;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 select d.status into meeting_status from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC report access required';end if;
 if not toolbox_private.plc_minutes_allowed(p_unit_id,meeting_status,false) and not (meeting_status<>'approved' and (
  (a.is_spl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'senior-patrol-leader',null)) or
  (a.is_aspl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'assistant-senior-patrol-leader',null)) or
  (a.is_pl and p_patrol_id is not null and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'patrol-leader',p_patrol_id)))) then raise exception 'PLC report access required';end if;
 if not(a.is_spl or a.is_aspl or a.is_scribe or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)) then
  if not a.is_pl or p_patrol_id is null then raise exception 'Patrol report access required';end if;
  select pm.patrol_id into own_patrol from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
   where pm.unit_id=p_unit_id and pm.member_id=a.member_id and pm.patrol_position='patrol-leader';
  if own_patrol is distinct from p_patrol_id then raise exception 'Patrol report access required';end if;
 end if;
 return toolbox_private.plc_participation_data(p_unit_id,p_minutes_id,p_patrol_id);
end;$$;
