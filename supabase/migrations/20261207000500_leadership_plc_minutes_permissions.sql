-- Separate the previous attendance authorization from PLC minutes before
-- changing minutes predicates. A released minutes grant must never confer
-- troop-wide attendance access through a reused helper.
create function public.can_edit_toolbox_attendance(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
 join public.members m on m.id=a.member_id and m.unit_id=p_unit_id
 where (m.member_type='adult' and a.supervisor)
 or (m.member_type='youth' and exists(select 1 from public.toolbox_scout_responsibilities s
 where s.unit_id=p_unit_id and s.member_id=m.id
 and s.position_code in ('scribe','senior-patrol-leader','assistant-senior-patrol-leader'))));
$$;
revoke all on function public.can_edit_toolbox_attendance(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_edit_toolbox_attendance(uuid) to authenticated;
alter policy attendance_read_editors on public.toolbox_attendance using(public.can_edit_toolbox_attendance(unit_id));
create or replace function public.get_toolbox_attendance_roster(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_roster jsonb;
begin
 if not coalesce(public.can_edit_toolbox_attendance(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 if (select count(*) from public.members where unit_id=p_unit_id and active and member_type='youth')>500
 then raise exception 'Attendance roster capacity reached';end if;
 select coalesce(jsonb_agg(jsonb_build_object(
    'member_id',m.id,'display_name',m.display_name,'patrol_id',p.id,
    'patrol_name',coalesce(p.name,'Unassigned'),'status','unmarked'
 ) order by coalesce(p.name,'Unassigned'),lower(m.display_name),m.id),'[]'::jsonb)
 into v_roster
 from public.members m
 left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
 left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
 where m.unit_id=p_unit_id and m.active and m.member_type='youth';
 return v_roster;
end;$$;

create or replace function public.get_toolbox_attendance_types(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not coalesce(public.can_edit_toolbox_attendance(p_unit_id),false) then raise exception 'Attendance management access required';end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by not t.active,lower(t.name),t.code),'[]'::jsonb)
 into result from public.toolbox_attendance_types t where t.unit_id=p_unit_id;
 return result;
end;$$;

create or replace function public.save_toolbox_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance%rowtype; v_roster jsonb; v_next jsonb;
begin
 if not coalesce(public.can_edit_toolbox_attendance(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(public.can_edit_toolbox_attendance(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 if p_event_date is null or p_event_date not between date '2000-01-01' and date '2100-12-31'
 or p_event_type is null or char_length(p_event_type)>80
 or p_title is null or char_length(btrim(p_title)) not between 1 and 160
 or jsonb_typeof(p_statuses) is distinct from 'object' or octet_length(p_statuses::text)>50000
 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid attendance fields';end if;
 if p_id is null then
  if p_expected_version<>0 then raise exception 'Invalid attendance version';end if;
  if (select count(*) from public.toolbox_attendance where unit_id=p_unit_id)>=2000
  then raise exception 'Attendance archive capacity reached';end if;
  v_roster:=public.get_toolbox_attendance_roster(p_unit_id);
 else
  select * into r from public.toolbox_attendance where id=p_id and unit_id=p_unit_id and version=p_expected_version for update;
  if not found then raise exception 'Attendance changed; reopen before saving';end if;
  v_roster:=r.roster;
 end if;
 if not exists(select 1 from public.toolbox_attendance_types t where t.unit_id=p_unit_id and t.code=p_event_type and (t.active or (p_id is not null and r.event_type=p_event_type))) then
  raise exception 'Select an active activity type';end if;
 if jsonb_array_length(v_roster)=0 then raise exception 'No active Scouts to record';end if;
 -- Accept only an exact roster of UID/status pairs, not client names or patrols.
 if (select count(*) from jsonb_object_keys(p_statuses))<>jsonb_array_length(v_roster)
 or exists(select 1 from jsonb_array_elements(v_roster) as a(value)
   where coalesce(p_statuses->>(a.value->>'member_id'),'') not in ('unmarked','present','absent','excused'))
 then raise exception 'Roster changed or invalid statuses; reopen before saving';end if;
 select jsonb_agg(jsonb_set(a.value,'{status}',to_jsonb(p_statuses->>(a.value->>'member_id'))) order by a.ord)
 into v_next from jsonb_array_elements(v_roster) with ordinality as a(value,ord);
 if p_id is null then
  insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster)
  values(p_unit_id,p_event_date,p_event_type,btrim(p_title),v_next) returning * into r;
 else
  update public.toolbox_attendance set event_date=p_event_date,event_type=p_event_type,title=btrim(p_title),
   roster=v_next,version=version+1,updated_at=clock_timestamp()
   where id=p_id and unit_id=p_unit_id returning * into r;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_id is null then 'attendance.created' else 'attendance.updated' end,'attendance',r.id);
 return to_jsonb(r);
end;$$;

create function toolbox_private.lp_unit_allows(p_unit_id uuid,p_feature text,p_required text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_required in ('view','edit','manage') and toolbox_private.lp_feature_released(p_unit_id,p_feature)
 and (toolbox_private.has_site_admin_access(p_unit_id) or exists(
  select 1 from toolbox_private.leadership_permission_release r
  cross join lateral toolbox_private.lp_resolve(p_unit_id,r.matrix) g
  where r.unit_id=p_unit_id and p_feature=any(r.enabled_features) and g.feature=p_feature and g.access_scope='unit'
   and case p_required when 'view' then g.access_level in ('view','edit','manage')
    when 'edit' then g.access_level in ('edit','manage') when 'manage' then g.access_level='manage' else false end
 ));
$$;
revoke all on function toolbox_private.lp_unit_allows(uuid,text,text) from public,anon,authenticated,service_role;
create or replace function public.can_read_toolbox_plc_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'plc-minutes','view')
 else exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id)) end;
$$;
create or replace function public.can_edit_toolbox_plc_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'plc-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'plc-minutes','edit')
 else exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
 join public.members m on m.id=a.member_id and m.unit_id=p_unit_id
 where (m.member_type='adult' and a.supervisor)
 or (m.member_type='youth' and exists(select 1 from public.toolbox_scout_responsibilities s
 where s.unit_id=p_unit_id and s.member_id=m.id
 and s.position_code in ('scribe','senior-patrol-leader','assistant-senior-patrol-leader')))) end;
$$;
create function public.can_manage_toolbox_plc_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.lp_unit_allows(p_unit_id,'plc-minutes','manage');
$$;
create function public.remove_toolbox_plc_minutes(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns void language plpgsql security definer set search_path='' as $$
declare old_row public.toolbox_plc_minutes%rowtype;
begin
 if not public.can_manage_toolbox_plc_minutes(p_unit_id) then raise exception 'PLC minutes management access required';end if;
 -- Use the same unit row lock as save_toolbox_plc_minutes and position
 -- assignment changes. The family lifecycle helper requires admin rights,
 -- which would reject an otherwise authorized Scout manager.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not public.can_manage_toolbox_plc_minutes(p_unit_id) then raise exception 'PLC minutes management access required';end if;
 if p_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'Invalid minutes version';end if;
 select * into old_row from public.toolbox_plc_minutes
 where unit_id=p_unit_id and id=p_id and version=p_expected_version for update;
 if not found then raise exception 'Minutes changed; reopen before deleting';end if;
 delete from public.toolbox_plc_minutes where unit_id=p_unit_id and id=p_id and version=p_expected_version;
 if not found then raise exception 'Minutes changed; reopen before deleting';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'plc_minutes.deleted','plc_minutes',p_id,jsonb_build_object('meeting_date',old_row.meeting_date,'version',old_row.version));
end;$$;
revoke all on function public.can_manage_toolbox_plc_minutes(uuid),public.remove_toolbox_plc_minutes(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.can_manage_toolbox_plc_minutes(uuid),public.remove_toolbox_plc_minutes(uuid,uuid,integer) to authenticated;
