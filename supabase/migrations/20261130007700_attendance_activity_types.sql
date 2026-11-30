-- 077: configurable activity types; stable codes preserve saved attendance.
create table public.toolbox_attendance_types(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 code text not null check(char_length(code) between 1 and 80),
 name text not null check(char_length(btrim(name)) between 1 and 80),
 active boolean not null default true,
 version integer not null default 1 check(version>0),
 unique(unit_id,code)
);
create unique index toolbox_attendance_types_name_idx on public.toolbox_attendance_types(unit_id,lower(btrim(name)));
alter table public.toolbox_attendance_types enable row level security;
revoke all on public.toolbox_attendance_types from public,anon,authenticated,service_role;
insert into public.toolbox_attendance_types(unit_id,code,name)
select u.id,v.code,v.name from public.units u cross join (values
 ('troop-meeting','Troop Meeting'),('plc','PLC Meeting'),('campout','Campout'),
 ('service-project','Service Project'),('other','Other Activity')) v(code,name)
where u.slug='troop-120';
alter table public.toolbox_attendance drop constraint toolbox_attendance_event_type_check;
alter table public.toolbox_attendance add constraint toolbox_attendance_event_type_check check(char_length(event_type) between 1 and 80);
alter table public.toolbox_attendance add constraint toolbox_attendance_activity_type_fkey foreign key(unit_id,event_type) references public.toolbox_attendance_types(unit_id,code) on delete restrict;

create function public.get_toolbox_attendance_types(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false) then raise exception 'Attendance management access required';end if;
 select coalesce(jsonb_agg(to_jsonb(t) order by not t.active,lower(t.name),t.code),'[]'::jsonb)
 into result from public.toolbox_attendance_types t where t.unit_id=p_unit_id;
 return result;
end;$$;

create function public.save_toolbox_attendance_type(p_unit_id uuid,p_code text,p_name text,p_active boolean,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance_types%rowtype;
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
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
revoke all on function public.get_toolbox_attendance_types(uuid),public.save_toolbox_attendance_type(uuid,text,text,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_attendance_types(uuid),public.save_toolbox_attendance_type(uuid,text,text,boolean,integer) to authenticated;

create or replace function public.save_toolbox_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance%rowtype; v_roster jsonb; v_next jsonb;
begin
 if not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false)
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
