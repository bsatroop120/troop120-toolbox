-- 076: private Scout attendance sheets using the existing PLC minutes editor scope.
-- Snapshot names and patrols at creation, independently of later roster changes.
create table public.toolbox_attendance(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 event_date date not null check(event_date between date '2000-01-01' and date '2100-12-31'),
 event_type text not null check(event_type in ('troop-meeting','plc','campout','service-project','other')),
 title text not null check(char_length(btrim(title)) between 1 and 160),
 roster jsonb not null check(jsonb_typeof(roster)='array' and jsonb_array_length(roster) between 1 and 500),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index toolbox_attendance_unit_date_idx on public.toolbox_attendance(unit_id,event_date desc,created_at desc,id);
create unique index toolbox_attendance_event_unique_idx on public.toolbox_attendance(unit_id,event_date,event_type,lower(btrim(title)));
alter table public.toolbox_attendance enable row level security;
revoke all on public.toolbox_attendance from public,anon,authenticated,service_role;
grant select on public.toolbox_attendance to authenticated;
create policy attendance_read_editors on public.toolbox_attendance for select to authenticated
 using(public.can_edit_toolbox_plc_minutes(unit_id));

create function public.get_toolbox_attendance_roster(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_roster jsonb;
begin
 if not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false)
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

create function public.save_toolbox_attendance(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_attendance%rowtype; v_roster jsonb; v_next jsonb;
begin
 if not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(public.can_edit_toolbox_plc_minutes(p_unit_id),false)
 then raise exception 'Attendance management access required';end if;
 if p_event_date is null or p_event_date not between date '2000-01-01' and date '2100-12-31'
 or p_event_type is null or p_event_type not in ('troop-meeting','plc','campout','service-project','other')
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
revoke all on function public.get_toolbox_attendance_roster(uuid),public.save_toolbox_attendance(uuid,uuid,date,text,text,jsonb,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_attendance_roster(uuid),public.save_toolbox_attendance(uuid,uuid,date,text,text,jsonb,integer) to authenticated;
