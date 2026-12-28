-- Merge only unseen member IDs; preserve saved names, patrols and statuses.
create function toolbox_private.attendance_merge_roster(p_saved jsonb,p_current jsonb)
returns jsonb language sql immutable set search_path='' as $$
 select coalesce(p_saved,'[]'::jsonb)||coalesce((select jsonb_agg(c.value order by c.ord)
 from jsonb_array_elements(p_current) with ordinality c(value,ord)
 where not exists(select 1 from jsonb_array_elements(coalesce(p_saved,'[]'::jsonb)) s where s->>'member_id'=c.value->>'member_id')),'[]'::jsonb);
$$;
revoke all on function toolbox_private.attendance_merge_roster(jsonb,jsonb) from public,anon,authenticated,service_role;
create function toolbox_private.attendance_expanded_scouts(p_unit_id uuid,p_grants jsonb,p_saved jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v jsonb;
begin
 if not exists(select 1 from jsonb_array_elements(p_grants) g where g->>'access_level' in ('edit','manage')) then return p_saved;end if;
 select toolbox_private.attendance_merge_roster(p_saved,coalesce(jsonb_agg(x),'[]'::jsonb)) into v
 from jsonb_array_elements(toolbox_private.lp_attendance_full_roster(p_unit_id)) x
 where toolbox_private.lp_attendance_row(p_unit_id,p_grants,x,true);
 if jsonb_array_length(v)>500 then raise exception 'Attendance roster capacity reached';end if;
 return v;
end;$$;
revoke all on function toolbox_private.attendance_expanded_scouts(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;

create table toolbox_private.attendance_guest_snapshots (
 attendance_id uuid primary key references public.toolbox_attendance(id) on delete cascade,
 unit_id uuid not null references public.units(id) on delete restrict,
 guests jsonb not null check(jsonb_typeof(guests)='array' and jsonb_array_length(guests)<=100)
);
alter table toolbox_private.attendance_guest_snapshots enable row level security;
revoke all on toolbox_private.attendance_guest_snapshots from public,anon,authenticated,service_role;
alter table public.toolbox_historian_archive add column guest_count integer check(guest_count>=0);

create or replace function public.get_toolbox_attendance_record(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g jsonb:=toolbox_private.lp_attendance_grants(p_unit_id); result jsonb;
begin
 if jsonb_array_length(g)=0 then raise exception 'Attendance access required';end if;
 select toolbox_private.lp_attendance_project(p_unit_id,g,to_jsonb(a)||jsonb_build_object('roster',toolbox_private.attendance_expanded_scouts(p_unit_id,g,a.roster)))||jsonb_build_object('roster_expanded',jsonb_array_length(toolbox_private.attendance_expanded_scouts(p_unit_id,g,a.roster))>jsonb_array_length(a.roster)) into result from public.toolbox_attendance a
 where a.unit_id=p_unit_id and a.id=p_id;
 if result is null then raise exception 'Attendance record unavailable';end if;
 return result;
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
  v_roster:=toolbox_private.attendance_expanded_scouts(p_unit_id,g,r.roster);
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

create or replace function toolbox_private.attendance_adult_roster(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb; current_roster jsonb; recorded boolean; expanded boolean;
begin
 if p_id is not null and not exists(select 1 from public.toolbox_attendance where unit_id=p_unit_id and id=p_id) then raise exception 'Attendance unavailable';end if;
 select roster into r from toolbox_private.attendance_adult_snapshots where attendance_id=p_id and unit_id=p_unit_id;
 recorded:=r is not null;
 if recorded and not toolbox_private.attendance_adult_access(p_unit_id,true) then return jsonb_build_object('recorded',true,'roster',r,'roster_expanded',false);end if;
 select coalesce(jsonb_agg(jsonb_build_object('member_id',m.id,'display_name',m.display_name,'status','unmarked') order by lower(m.display_name),m.id),'[]'::jsonb)
 into current_roster from public.members m where m.unit_id=p_unit_id and m.member_type='adult' and m.active and not toolbox_private.is_system_member(p_unit_id,m.id);
 expanded:=recorded and jsonb_array_length(toolbox_private.attendance_merge_roster(r,current_roster))>jsonb_array_length(r);
 r:=toolbox_private.attendance_merge_roster(r,current_roster);
 if jsonb_array_length(r)>500 then raise exception 'Adult attendance roster capacity reached';end if;
 return jsonb_build_object('recorded',recorded,'roster',r,'roster_expanded',expanded);
end;$$;

create or replace function public.get_toolbox_attendance_adults(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare can_edit boolean:=toolbox_private.attendance_adult_access(p_unit_id,true); r jsonb;
begin
 if not toolbox_private.attendance_adult_access(p_unit_id,false) then raise exception 'Adult attendance access required';end if;
 if p_id is null and not can_edit then raise exception 'Adult attendance editing required';end if;
 r:=toolbox_private.attendance_adult_roster(p_unit_id,p_id);
 if not can_edit and not (r->>'recorded')::boolean then r:=jsonb_build_object('recorded',false,'roster','[]'::jsonb);end if;
 return r||jsonb_build_object('can_edit',can_edit,'guests',coalesce((select guests from toolbox_private.attendance_guest_snapshots where unit_id=p_unit_id and attendance_id=p_id),'[]'::jsonb));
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
 select jsonb_build_object('count',(select count(*) from matched),'records',coalesce(jsonb_agg((to_jsonb(page)-array['created_at','roster']::text[])||jsonb_build_object('scout_counts', toolbox_private.attendance_counts((select coalesce(jsonb_agg(x),'[]'::jsonb) from jsonb_array_elements(page.roster) x where toolbox_private.lp_attendance_row(p_unit_id,g,x,false))), 'guest_count',case when toolbox_private.attendance_adult_access(p_unit_id,false) then coalesce(jsonb_array_length(gg.guests),0) else null end,'adult_recorded',case when toolbox_private.attendance_adult_access(p_unit_id,false) then d.attendance_id is not null else null end,'adult_counts',case when toolbox_private.attendance_adult_access(p_unit_id,false) and d.attendance_id is not null then toolbox_private.attendance_counts(d.roster) else null end) order by case when p_sort='name' then page.title end,case when p_sort='oldest' then page.event_date end asc,case when p_sort<>'oldest' then page.event_date end desc,page.created_at desc,page.id desc),'[]'::jsonb)) into result from page left join toolbox_private.attendance_adult_snapshots d on d.unit_id=p_unit_id and d.attendance_id=page.id left join toolbox_private.attendance_guest_snapshots gg on gg.unit_id=p_unit_id and gg.attendance_id=page.id;
 return result;
end;$$;

-- Single transaction: the existing versioned Scout/adult save remains authoritative.
create function public.save_toolbox_attendance_with_guests(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer,p_adult_statuses jsonb,p_guests jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; v_id uuid; clean jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.attendance_adult_access(p_unit_id,true) then raise exception 'Unit attendance editing required';end if;
 if jsonb_typeof(p_guests) is distinct from 'array' or jsonb_array_length(p_guests)>100 or octet_length(p_guests::text)>25000 then raise exception 'Invalid guests';end if;
 if exists(select 1 from jsonb_array_elements(p_guests) x where jsonb_typeof(x)<>'string' or char_length(btrim(x#>>'{}')) not between 1 and 160 or (x#>>'{}')~'[[:cntrl:]]') then raise exception 'Invalid guests';end if;
 select coalesce(jsonb_agg(btrim(x.value#>>'{}') order by x.ord),'[]'::jsonb) into clean from jsonb_array_elements(p_guests) with ordinality x(value,ord);
 if p_adult_statuses is null then
  r:=public.save_toolbox_attendance(p_unit_id,p_id,p_event_date,p_event_type,p_title,p_statuses,p_expected_version);
 else
  r:=public.save_toolbox_attendance_with_adults(p_unit_id,p_id,p_event_date,p_event_type,p_title,p_statuses,p_expected_version,p_adult_statuses);
 end if;
 v_id:=(r->>'id')::uuid;
 insert into toolbox_private.attendance_guest_snapshots(attendance_id,unit_id,guests) values(v_id,p_unit_id,clean)
 on conflict(attendance_id) do update set guests=excluded.guests where toolbox_private.attendance_guest_snapshots.unit_id=excluded.unit_id;
 return r||jsonb_build_object('adult_attendance',public.get_toolbox_attendance_adults(p_unit_id,v_id));
end;$$;
revoke all on function public.save_toolbox_attendance_with_guests(uuid,uuid,date,text,text,jsonb,integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_attendance_with_guests(uuid,uuid,date,text,text,jsonb,integer,jsonb,jsonb) to authenticated;

create or replace function public.get_historian_attendance_snapshot(p_unit_id uuid,p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.id,'event_date',a.event_date,'title',a.title,'version',a.version,
 'attendees',coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','youth') order by x->>'display_name')
   from jsonb_array_elements(a.roster) x where x->>'status'='present'),'[]'::jsonb)
 ||coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','adult') order by x->>'display_name')
   from jsonb_array_elements(d.roster) x where x->>'status'='present'),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('display_name',x,'member_type','guest')) from jsonb_array_elements_text(gg.guests) x),'[]'::jsonb),
 'adult_attendance_recorded',d.attendance_id is not null)
 from public.toolbox_attendance a left join toolbox_private.attendance_adult_snapshots d on d.unit_id=a.unit_id and d.attendance_id=a.id
 left join toolbox_private.attendance_guest_snapshots gg on gg.unit_id=a.unit_id and gg.attendance_id=a.id
 where a.unit_id=p_unit_id and a.id=p_id;
$$;

create or replace function public.stage_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid,p_metadata jsonb,p_base_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if jsonb_typeof(p_metadata) is distinct from 'object' or octet_length(p_metadata::text)>64000 or
 exists(select 1 from jsonb_object_keys(p_metadata) k where k not in ('title','starts_at','ends_at','location','category','tags','album_links','attendance_id','attendance_version','attendance_unavailable','scout_count','adult_count','guest_count','status'))
 then raise exception 'Invalid history operation metadata';end if;
 if p_metadata->>'attendance_id' is not null and not exists(select 1 from public.toolbox_attendance where unit_id=p_unit_id and id=(p_metadata->>'attendance_id')::uuid) then raise exception 'Attendance not found in this unit';end if;
 update public.toolbox_historian_archive set pending_metadata=p_metadata,pending_base_revision=p_base_revision
 where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() and operation_kind in ('save','attendance');
 return found;
end;$$;

create or replace function public.finish_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid,p_google_revision text,p_metadata jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_historian_archive%rowtype; a public.toolbox_attendance%rowtype;
begin
 select * into r from public.toolbox_historian_archive where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() for update;
 if not found then raise exception 'History operation expired';end if;
 if r.operation_kind='trash' then
  update public.toolbox_historian_archive set state='trashed',version=version+1,pending_operation=null,pending_hash=null,pending_actor=null,pending_metadata=null,pending_base_revision=null,operation_expires=null,operation_kind=null,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_id returning * into r;
  return to_jsonb(r);
 end if;
 if r.file_id is null or nullif(p_google_revision,'') is null or jsonb_typeof(p_metadata) is distinct from 'object' or p_metadata is distinct from r.pending_metadata then raise exception 'Document save not confirmed';end if;
 if p_metadata->>'attendance_id' is not null then
  select * into a from public.toolbox_attendance where unit_id=p_unit_id and id=(p_metadata->>'attendance_id')::uuid;
  -- A linked attendance snapshot may have been removed after document writing.
  -- Preserve the historical name snapshot and mark it dirty, rather than losing history.
 end if;
 if p_metadata->>'status'='published' and p_metadata->>'attendance_id' is null and coalesce((p_metadata->>'attendance_unavailable')::boolean,false) is not true then raise exception 'Attendance is required before publishing';end if;
 update public.toolbox_historian_archive set
 title=p_metadata->>'title',starts_at=(p_metadata->>'starts_at')::timestamptz,ends_at=(p_metadata->>'ends_at')::timestamptz,
 location=coalesce(p_metadata->>'location',''),category=coalesce(p_metadata->>'category',''),
 tags=array(select jsonb_array_elements_text(coalesce(p_metadata->'tags','[]'))),
 album_links=array(select jsonb_array_elements_text(coalesce(p_metadata->'album_links','[]'))),
 attendance_id=(p_metadata->>'attendance_id')::uuid,attendance_version=(p_metadata->>'attendance_version')::integer,
 attendance_unavailable=coalesce((p_metadata->>'attendance_unavailable')::boolean,false),
 attendance_dirty=(p_metadata->>'attendance_id' is not null and (a.id is null or a.version is distinct from (p_metadata->>'attendance_version')::integer)),
 scout_count=(p_metadata->>'scout_count')::integer,adult_count=(p_metadata->>'adult_count')::integer,guest_count=case when p_metadata ? 'guest_count' then (p_metadata->>'guest_count')::integer else guest_count end,
 status=p_metadata->>'status',state='ready',google_revision=p_google_revision,version=version+1,
 pending_operation=null,pending_hash=null,pending_actor=null,pending_metadata=null,pending_base_revision=null,operation_expires=null,operation_kind=null,updated_at=clock_timestamp()
 where unit_id=p_unit_id and id=p_id returning * into r;
 return to_jsonb(r);
end;$$;
