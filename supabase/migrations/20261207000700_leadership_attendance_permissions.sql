-- Attendance stores the complete roster in one JSONB value. RLS alone cannot
-- hide individual Scouts inside that value. Limit direct SELECT to unit-wide
-- readers and provide projected RPCs for patrol and linked-child scopes.
alter table toolbox_private.leadership_permission_release
 drop constraint leadership_permission_release_enabled_features_check,
 add constraint leadership_permission_release_enabled_features_check check(cardinality(enabled_features)>0 and enabled_features <@ array['plc-agendas','meeting-plans','plc-minutes','reports','attendance']::text[] and array_position(enabled_features,null) is null);

create function toolbox_private.lp_attendance_grants(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when not toolbox_private.lp_feature_released(p_unit_id,'attendance') then '[]'::jsonb
 when toolbox_private.has_site_admin_access(p_unit_id) then '[{"access_level":"manage","access_scope":"unit"}]'::jsonb
 else coalesce((select jsonb_agg(to_jsonb(g)) from (
  select distinct a.access_level,a.access_scope,a.subject_id,a.patrol_id
  from toolbox_private.leadership_permission_release r cross join lateral toolbox_private.lp_resolve(p_unit_id,r.matrix) a
  where r.unit_id=p_unit_id and a.feature='attendance') g),'[]'::jsonb) end;
$$;
revoke all on function toolbox_private.lp_attendance_grants(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.lp_attendance_unit(p_grants jsonb,p_write boolean)
returns boolean language sql immutable set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(p_grants) g
 where g->>'access_scope'='unit' and (not p_write or g->>'access_level' in ('edit','manage')));
$$;
revoke all on function toolbox_private.lp_attendance_unit(jsonb,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.lp_attendance_row(p_unit_id uuid,p_grants jsonb,p_row jsonb,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(p_grants) g
 where (not p_write or g->>'access_level' in ('edit','manage')) and (
 g->>'access_scope'='unit'
 or (not p_write and g->>'access_scope'='linked' and g->>'subject_id'=p_row->>'member_id')
 or (g->>'access_scope'='patrol' and g->>'patrol_id'=p_row->>'patrol_id' and exists(
 select 1 from public.patrol_members pm
 join public.members m on m.unit_id=pm.unit_id and m.id=pm.member_id and m.active and m.member_type='youth'
 join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
 where pm.unit_id=p_unit_id and pm.member_id::text=p_row->>'member_id' and pm.patrol_id::text=g->>'patrol_id'
 ))));
$$;
revoke all on function toolbox_private.lp_attendance_row(uuid,jsonb,jsonb,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.lp_attendance_project(p_unit_id uuid,p_grants jsonb,p_record jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 with visible as (
  select coalesce(jsonb_agg(x.value||jsonb_build_object('can_edit',toolbox_private.lp_attendance_row(p_unit_id,p_grants,x.value,true)) order by x.ord),'[]'::jsonb) as roster
  from jsonb_array_elements(p_record->'roster') with ordinality x(value,ord)
  where toolbox_private.lp_attendance_row(p_unit_id,p_grants,x.value,false)
 )
 select case when jsonb_array_length(v.roster)=0 then null else
 (case when toolbox_private.lp_attendance_unit(p_grants,false) then p_record
 else p_record-array['submitted_by_member_id','submitted_by_name','submitted_at']::text[] end)
 || jsonb_build_object('roster',v.roster,'unit_edit',toolbox_private.lp_attendance_unit(p_grants,true))
 end from visible v;
$$;
revoke all on function toolbox_private.lp_attendance_project(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function public.can_edit_toolbox_attendance(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then
 toolbox_private.lp_attendance_unit(toolbox_private.lp_attendance_grants(p_unit_id),true)
 else exists(select 1 from toolbox_private.leadership_report_actor(p_unit_id) a
 join public.members m on m.id=a.member_id and m.unit_id=p_unit_id
 where (m.member_type='adult' and a.supervisor)
 or (m.member_type='youth' and exists(select 1 from public.toolbox_scout_responsibilities s
 where s.unit_id=p_unit_id and s.member_id=m.id
 and s.position_code in ('scribe','senior-patrol-leader','assistant-senior-patrol-leader')))) end;
$$;
create function public.can_read_toolbox_attendance_unit(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then
 toolbox_private.lp_attendance_unit(toolbox_private.lp_attendance_grants(p_unit_id),false)
 else public.can_edit_toolbox_attendance(p_unit_id) end;
$$;
revoke all on function public.can_read_toolbox_attendance_unit(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_read_toolbox_attendance_unit(uuid) to authenticated;
alter policy attendance_read_editors on public.toolbox_attendance using(public.can_read_toolbox_attendance_unit(unit_id));

create function toolbox_private.lp_attendance_manage(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then exists(
 select 1 from jsonb_array_elements(toolbox_private.lp_attendance_grants(p_unit_id)) g
 where g->>'access_scope'='unit' and g->>'access_level'='manage')
 else coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false) end;
$$;
revoke all on function toolbox_private.lp_attendance_manage(uuid) from public,anon,authenticated,service_role;

create function public.get_toolbox_attendance_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then
 jsonb_build_object('matrix_enforced',true,'can_view',jsonb_array_length(g)>0,
 'can_edit',exists(select 1 from jsonb_array_elements(g) a where a->>'access_level' in ('edit','manage')),
 'unit_edit',toolbox_private.lp_attendance_unit(g,true),'can_manage',toolbox_private.lp_attendance_manage(p_unit_id))
 else jsonb_build_object('matrix_enforced',false,'can_view',public.can_edit_toolbox_attendance(p_unit_id),
 'can_edit',public.can_edit_toolbox_attendance(p_unit_id),'unit_edit',public.can_edit_toolbox_attendance(p_unit_id),'can_manage',false)
 end from toolbox_private.lp_attendance_grants(p_unit_id) g;
$$;
revoke all on function public.get_toolbox_attendance_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_attendance_access(uuid) to authenticated;

create function toolbox_private.lp_attendance_full_roster(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_roster jsonb;
begin
 if (select count(*) from public.members where unit_id=p_unit_id and active and member_type='youth')>500 then raise exception 'Attendance roster capacity reached';end if;
 select coalesce(jsonb_agg(jsonb_build_object('member_id',m.id,'display_name',m.display_name,'patrol_id',p.id,'patrol_name',coalesce(p.name,'Unassigned'),'status','unmarked') order by coalesce(p.name,'Unassigned'),lower(m.display_name),m.id),'[]'::jsonb)
 into v_roster from public.members m
 left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
 left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
 where m.unit_id=p_unit_id and m.active and m.member_type='youth';
 return v_roster;
end;$$;
revoke all on function toolbox_private.lp_attendance_full_roster(uuid) from public,anon,authenticated,service_role;

create function toolbox_private.lp_attendance_new_roster(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb:=toolbox_private.lp_attendance_grants(p_unit_id); result jsonb;
begin
 if not exists(select 1 from jsonb_array_elements(g) a where a->>'access_level' in ('edit','manage')) then raise exception 'Attendance management access required';end if;
 result:=toolbox_private.lp_attendance_project(p_unit_id,g,jsonb_build_object('roster',toolbox_private.lp_attendance_full_roster(p_unit_id)));
 return coalesce(result->'roster','[]'::jsonb);
end;$$;
revoke all on function toolbox_private.lp_attendance_new_roster(uuid) from public,anon,authenticated,service_role;

create function public.get_toolbox_attendance_record(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb:=toolbox_private.lp_attendance_grants(p_unit_id); result jsonb;
begin
 if jsonb_array_length(g)=0 then raise exception 'Attendance access required';end if;
 select toolbox_private.lp_attendance_project(p_unit_id,g,to_jsonb(a)) into result from public.toolbox_attendance a
 where a.unit_id=p_unit_id and a.id=p_id;
 if result is null then raise exception 'Attendance record unavailable';end if;
 return result;
end;$$;
revoke all on function public.get_toolbox_attendance_record(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_attendance_record(uuid,uuid) to authenticated;

create function public.list_toolbox_attendance_records(p_unit_id uuid,p_offset integer,p_name text,p_type text,p_from date,p_to date,p_sort text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb:=toolbox_private.lp_attendance_grants(p_unit_id); result jsonb;
begin
 if jsonb_array_length(g)=0 then raise exception 'Attendance access required';end if;
 if p_offset is null or p_offset<0 or p_offset>2000 or char_length(coalesce(p_name,''))>160 or char_length(coalesce(p_type,''))>80 or p_sort is null or p_sort not in ('newest','oldest','name') or (p_from is not null and p_to is not null and p_from>p_to) then raise exception 'Invalid attendance filters';end if;
 with matched as materialized (
  select a.id,a.title,a.event_date,a.event_type,a.created_at,a.version,
   case when toolbox_private.lp_attendance_unit(g,false) then a.submitted_by_name else null end as submitted_by_name
  from public.toolbox_attendance a where a.unit_id=p_unit_id
   and (coalesce(p_name,'')='' or strpos(lower(a.title),lower(p_name))>0)
   and (coalesce(p_type,'')='' or a.event_type=p_type)
   and (p_from is null or a.event_date>=p_from) and (p_to is null or a.event_date<=p_to)
   and (toolbox_private.lp_attendance_unit(g,false) or exists(select 1 from jsonb_array_elements(a.roster) x where toolbox_private.lp_attendance_row(p_unit_id,g,x,false)))
 ), page as (
  select m.* from matched m order by case when p_sort='name' then m.title end,
   case when p_sort='oldest' then m.event_date end asc,
   case when p_sort<>'oldest' then m.event_date end desc,m.created_at desc,m.id desc
  offset p_offset limit 51
 )
 select jsonb_build_object('count',(select count(*) from matched),'records',coalesce(jsonb_agg(to_jsonb(page)-'created_at' order by case when p_sort='name' then page.title end,case when p_sort='oldest' then page.event_date end asc,case when p_sort<>'oldest' then page.event_date end desc,page.created_at desc,page.id desc),'[]'::jsonb)) into result from page;
 return result;
end;$$;
revoke all on function public.list_toolbox_attendance_records(uuid,integer,text,text,date,date,text) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_attendance_records(uuid,integer,text,text,date,date,text) to authenticated;

-- Accept exactly the authorized editable UID subset, never client names,
-- patrols or hidden rows. A patrol leader can begin a shared sheet; other
-- patrols are initialized unmarked. Only unit editors can change metadata.
create function toolbox_private.lp_save_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g jsonb; r public.toolbox_attendance%rowtype; v_roster jsonb; v_next jsonb; writable integer; result jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 g:=toolbox_private.lp_attendance_grants(p_unit_id);
 if not exists(select 1 from jsonb_array_elements(g) a where a->>'access_level' in ('edit','manage')) then raise exception 'Attendance management access required';end if;
 if p_event_date is null or p_event_date not between date '2000-01-01' and date '2100-12-31'
 or p_event_type is null or char_length(p_event_type)>80
 or p_title is null or char_length(btrim(p_title)) not between 1 and 160
 or jsonb_typeof(p_statuses) is distinct from 'object' or octet_length(p_statuses::text)>50000
 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid attendance fields';end if;
 if p_id is null then
  if p_expected_version<>0 then raise exception 'Invalid attendance version';end if;
  if (select count(*) from public.toolbox_attendance where unit_id=p_unit_id)>=2000 then raise exception 'Attendance archive capacity reached';end if;
  v_roster:=toolbox_private.lp_attendance_full_roster(p_unit_id);
 else
  select * into r from public.toolbox_attendance where id=p_id and unit_id=p_unit_id and version=p_expected_version for update;
  if not found or toolbox_private.lp_attendance_project(p_unit_id,g,to_jsonb(r)) is null then raise exception 'Attendance changed; reopen before saving';end if;
  if not toolbox_private.lp_attendance_unit(g,true) and (p_event_date is distinct from r.event_date or p_event_type is distinct from r.event_type or btrim(p_title) is distinct from r.title) then raise exception 'Only unit attendance editors may change activity details';end if;
  v_roster:=r.roster;
 end if;
 if not exists(select 1 from public.toolbox_attendance_types t where t.unit_id=p_unit_id and t.code=p_event_type and (t.active or (p_id is not null and r.event_type=p_event_type))) then raise exception 'Select an active activity type';end if;
 select count(*) into writable from jsonb_array_elements(v_roster) a where toolbox_private.lp_attendance_row(p_unit_id,g,a,true);
 if writable=0 then raise exception 'No editable Scouts to record';end if;
 if (select count(*) from jsonb_object_keys(p_statuses))<>writable or exists(
 select 1 from jsonb_array_elements(v_roster) a where toolbox_private.lp_attendance_row(p_unit_id,g,a,true)
 and coalesce(p_statuses->>(a->>'member_id'),'') not in ('unmarked','present','absent','excused'))
 then raise exception 'Roster changed or invalid statuses; reopen before saving';end if;
 select jsonb_agg(case when toolbox_private.lp_attendance_row(p_unit_id,g,a.value,true)
 then jsonb_set(a.value,'{status}',to_jsonb(p_statuses->>(a.value->>'member_id'))) else a.value end order by a.ord)
 into v_next from jsonb_array_elements(v_roster) with ordinality a(value,ord);
 if p_id is null then
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values(p_unit_id,p_event_date,p_event_type,btrim(p_title),v_next) returning * into r;
 else
 update public.toolbox_attendance set event_date=p_event_date,event_type=p_event_type,title=btrim(p_title),roster=v_next,version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_id returning * into r;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),case when p_id is null then 'attendance.created' else 'attendance.updated' end,'attendance',r.id);
 result:=toolbox_private.lp_attendance_project(p_unit_id,g,to_jsonb(r));
 if result is null then raise exception 'Attendance access required';end if;
 return result;
end;$$;
revoke all on function toolbox_private.lp_save_attendance(uuid,uuid,date,text,text,jsonb,integer) from public,anon,authenticated,service_role;

create or replace function public.get_toolbox_attendance_roster(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_roster jsonb;
begin
 if toolbox_private.lp_feature_released(p_unit_id,'attendance') then
  return toolbox_private.lp_attendance_new_roster(p_unit_id);
 end if;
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
 if not coalesce((public.get_toolbox_attendance_access(p_unit_id)->>'can_view')::boolean,false) then raise exception 'Attendance management access required';end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by not t.active,lower(t.name),t.code),'[]'::jsonb)
 into result from public.toolbox_attendance_types t where t.unit_id=p_unit_id;
 return result;
end;$$;
create or replace function public.save_toolbox_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance%rowtype; v_roster jsonb; v_next jsonb;
begin
 if toolbox_private.lp_feature_released(p_unit_id,'attendance') then
  return toolbox_private.lp_save_attendance(p_unit_id,p_id,p_event_date,p_event_type,p_title,p_statuses,p_expected_version);
 end if;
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
create or replace function public.delete_toolbox_attendance(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_deleted uuid;
begin
 if not toolbox_private.lp_attendance_manage(p_unit_id)
 or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 -- Serialize with attendance edits and membership/role lifecycle changes.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.lp_attendance_manage(p_unit_id)
 then raise exception 'Administrator access required';end if;
 if p_id is null or p_expected_version is null or p_expected_version<1
 then raise exception 'Invalid attendance record';end if;
 delete from public.toolbox_attendance
 where unit_id=p_unit_id and id=p_id and version=p_expected_version
 returning id into v_deleted;
 if not found then raise exception 'Attendance changed or no longer exists; refresh before deleting';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'attendance.deleted','attendance',v_deleted);
 return true;
end;$$;
create or replace function public.save_toolbox_attendance_type(p_unit_id uuid,p_code text,p_name text,p_active boolean,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance_types%rowtype;
begin
 if not (coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false) and toolbox_private.lp_attendance_manage(p_unit_id)) or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not (coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'attendance'),false) and toolbox_private.lp_attendance_manage(p_unit_id))
 then raise exception 'Administrator access required';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 80 or p_name ~ '[[:cntrl:]]'
 or p_active is null or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647
 then raise exception 'Invalid activity type';end if;
 if p_code is null then
  if p_expected_version<>0 or not p_active then raise exception 'Invalid activity type';end if;
  if (select count(*) from public.toolbox_attendance_types where unit_id=p_unit_id)>=100 then raise exception 'Activity type limit reached';end if;
  insert into public.toolbox_attendance_types(unit_id,code,name)
  values(p_unit_id,gen_random_uuid()::text,btrim(p_name)) returning * into r;
 else
  if not p_active and not exists(select 1 from public.toolbox_attendance_types where unit_id=p_unit_id and active and code<>p_code)
  then raise exception 'Keep at least one active activity type';end if;
  update public.toolbox_attendance_types set name=btrim(p_name),active=p_active,version=version+1
  where unit_id=p_unit_id and code=p_code and version=p_expected_version returning * into r;
  if not found then raise exception 'Activity type changed; refresh before saving';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),case when p_code is null then 'attendance_type.created' else 'attendance_type.updated' end,'attendance_type',r.id);
 return to_jsonb(r);
end;$$;
create or replace function toolbox_private.set_submission_attribution()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    new.submitted_by_member_id:=old.submitted_by_member_id;
    new.submitted_by_name:=old.submitted_by_name;
    new.submitted_at:=old.submitted_at;
    if tg_table_name='toolbox_attendance' or old.submitted_by_member_id is not null then return new; end if;
    if old.is_submitted then return new; end if;
  else
    new.submitted_by_member_id:=null;
    new.submitted_by_name:=null;
    new.submitted_at:=null;
  end if;
  if tg_table_name='toolbox_leadership_reports' then
    if not new.is_submitted then return new; end if;
  end if;

  -- Administrative imports without a signed-in actor have unknown provenance.
  if auth.uid() is null then return new; end if;
  if tg_table_name='toolbox_leadership_reports' and toolbox_private.lp_feature_released(new.unit_id,'reports') then
    select a.member_id,a.member_name into new.submitted_by_member_id,new.submitted_by_name
    from toolbox_private.lp_report_actor(new.unit_id) a;
  elsif tg_table_name='toolbox_attendance' and toolbox_private.lp_feature_released(new.unit_id,'attendance') then
    select m.id,m.display_name into new.submitted_by_member_id,new.submitted_by_name
    from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
    where ma.unit_id=new.unit_id and ma.profile_id=auth.uid();
  else
    select a.member_id,a.member_name into new.submitted_by_member_id,new.submitted_by_name
    from toolbox_private.leadership_report_actor(new.unit_id) a;
  end if;
  if not found then raise exception 'Active submitting member required'; end if;
  new.submitted_at:=clock_timestamp();
  return new;
end;
$$;
