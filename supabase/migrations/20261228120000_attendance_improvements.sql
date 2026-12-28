-- Adult rosters and counts are limited to verified adult leadership or site administration,
-- with the corresponding existing unit-wide attendance grant.
create function toolbox_private.attendance_adult_access(p_unit_id uuid,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and toolbox_private.lp_attendance_unit(toolbox_private.lp_attendance_grants(p_unit_id),p_write)
 and (toolbox_private.has_site_admin_access(p_unit_id) or exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) a where a.relationship='adult'));
$$;
revoke all on function toolbox_private.attendance_adult_access(uuid,boolean) from public,anon,authenticated,service_role;

create function toolbox_private.attendance_counts(p_roster jsonb)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('present',count(*) filter(where x->>'status'='present'),
 'absent',count(*) filter(where x->>'status'='absent'),'excused',count(*) filter(where x->>'status'='excused'),
 'unmarked',count(*) filter(where x->>'status'='unmarked')) from jsonb_array_elements(p_roster) x;
$$;
revoke all on function toolbox_private.attendance_counts(jsonb) from public,anon,authenticated,service_role;

create or replace function public.get_toolbox_attendance_adults(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare can_edit boolean:=toolbox_private.attendance_adult_access(p_unit_id,true); r jsonb;
begin
 if not toolbox_private.attendance_adult_access(p_unit_id,false) then raise exception 'Adult attendance access required';end if;
 if p_id is null and not can_edit then raise exception 'Adult attendance editing required';end if;
 r:=toolbox_private.attendance_adult_roster(p_unit_id,p_id);
 if not can_edit and not (r->>'recorded')::boolean then r:=jsonb_build_object('recorded',false,'roster','[]'::jsonb);end if;
 return r||jsonb_build_object('can_edit',can_edit);
end;$$;

create or replace function toolbox_private.lp_save_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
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
 then jsonb_set(a.value,'{status}',to_jsonb(case p_statuses->>(a.value->>'member_id') when 'unmarked' then 'absent' else p_statuses->>(a.value->>'member_id') end)) else a.value end order by a.ord)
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
 select jsonb_agg(jsonb_set(a.value,'{status}',to_jsonb(case p_statuses->>(a.value->>'member_id') when 'unmarked' then 'absent' else p_statuses->>(a.value->>'member_id') end)) order by a.ord)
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

create or replace function public.save_toolbox_attendance_with_adults(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer,p_adult_statuses jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; a jsonb; v_id uuid; next_roster jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.attendance_adult_access(p_unit_id,true) then raise exception 'Unit attendance editing required';end if;
 a:=toolbox_private.attendance_adult_roster(p_unit_id,p_id)->'roster';
 if jsonb_typeof(p_adult_statuses) is distinct from 'object' or octet_length(p_adult_statuses::text)>50000 or
 (select count(*) from jsonb_object_keys(p_adult_statuses))<>jsonb_array_length(a) or exists(select 1 from jsonb_array_elements(a) x where coalesce(p_adult_statuses->>(x->>'member_id'),'') not in ('unmarked','present','absent','excused')) then raise exception 'Roster changed or invalid statuses; reopen before saving';end if;
 select coalesce(jsonb_agg(jsonb_set(x.value,'{status}',to_jsonb(case p_adult_statuses->>(x.value->>'member_id') when 'unmarked' then 'absent' else p_adult_statuses->>(x.value->>'member_id') end)) order by x.ord),'[]'::jsonb)
 into next_roster from jsonb_array_elements(a) with ordinality x(value,ord);
 r:=public.save_toolbox_attendance(p_unit_id,p_id,p_event_date,p_event_type,p_title,p_statuses,p_expected_version);
 v_id:=(r->>'id')::uuid;
 if v_id is null then raise exception 'Attendance not saved';end if;
 insert into toolbox_private.attendance_adult_snapshots(attendance_id,unit_id,roster) values(v_id,p_unit_id,next_roster)
 on conflict(attendance_id) do update set roster=excluded.roster where toolbox_private.attendance_adult_snapshots.unit_id=excluded.unit_id;
 return r||jsonb_build_object('adult_attendance',jsonb_build_object('recorded',true,'roster',next_roster,'can_edit',true));
end;$$;

create or replace function public.list_toolbox_attendance_records(p_unit_id uuid,p_offset integer,p_name text,p_type text,p_from date,p_to date,p_sort text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb:=toolbox_private.lp_attendance_grants(p_unit_id); result jsonb;
begin
 if jsonb_array_length(g)=0 then raise exception 'Attendance access required';end if;
 if p_offset is null or p_offset<0 or p_offset>2000 or char_length(coalesce(p_name,''))>160 or char_length(coalesce(p_type,''))>80 or p_sort is null or p_sort not in ('newest','oldest','name') or (p_from is not null and p_to is not null and p_from>p_to) then raise exception 'Invalid attendance filters';end if;
 with matched as materialized (
  select a.id,a.title,a.event_date,a.event_type,a.created_at,a.version,
   case when toolbox_private.lp_attendance_unit(g,false) then a.submitted_by_name else null end as submitted_by_name, a.roster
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
 select jsonb_build_object('count',(select count(*) from matched),'records',coalesce(jsonb_agg((to_jsonb(page)-array['created_at','roster']::text[])||jsonb_build_object('scout_counts', toolbox_private.attendance_counts((select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(page.roster) x where toolbox_private.lp_attendance_row(p_unit_id,g,x,false))), 'adult_recorded',case when toolbox_private.attendance_adult_access(p_unit_id,false) then d.attendance_id is not null else null end,'adult_counts',case when toolbox_private.attendance_adult_access(p_unit_id,false) and d.attendance_id is not null then toolbox_private.attendance_counts(d.roster) else null end) order by case when p_sort='name' then page.title end,case when p_sort='oldest' then page.event_date end asc,case when p_sort<>'oldest' then page.event_date end desc,page.created_at desc,page.id desc),'[]'::jsonb)) into result from page left join toolbox_private.attendance_adult_snapshots d on d.unit_id=p_unit_id and d.attendance_id=page.id;
 return result;
end;$$;
