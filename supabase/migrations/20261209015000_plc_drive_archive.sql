-- A narrow revocable pairing key authorizes only the archive worker's jobs.
create table toolbox_private.plc_drive_settings(
 unit_id uuid primary key references public.units(id) on delete restrict,
 folder_id text check(folder_id is null or folder_id ~ '^[A-Za-z0-9_-]{10,150}$'),
 enabled boolean not null default false,
 token_hash bytea check(token_hash is null or octet_length(token_hash)=32),
 version integer not null default 1,
 heartbeat timestamptz,
 last_success timestamptz
);
create table toolbox_private.plc_drive_jobs(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 minutes_id uuid not null references toolbox_private.plc_minutes_documents(id) on delete restrict,
 revision integer not null,
 kind text not null check(kind in ('minutes','report')),
 report_id uuid references toolbox_private.plc_reports(id) on delete restrict,
 meeting_date date not null,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 file_id text,
 state text not null default 'pending' check(state in ('pending','complete','error')),
 attempt_at timestamptz,
 lease_id uuid,
 lease_until timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 unique nulls not distinct(minutes_id,revision,kind,report_id)
);
alter table toolbox_private.plc_drive_settings enable row level security;
alter table toolbox_private.plc_drive_jobs enable row level security;
revoke all on toolbox_private.plc_drive_settings,toolbox_private.plc_drive_jobs from public,anon,authenticated,service_role;

create function toolbox_private.enqueue_plc_approval_archive()
returns trigger language plpgsql security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype;
begin
 if new.action<>'approve' then return new;end if;
 select * into strict d from toolbox_private.plc_minutes_documents where id=new.minutes_id and unit_id=new.unit_id;
 insert into toolbox_private.plc_drive_jobs(unit_id,minutes_id,revision,kind,meeting_date,payload)
 values(new.unit_id,new.minutes_id,new.version,'minutes',d.meeting_date,new.snapshot||jsonb_build_object('linked_reports',
  coalesce((select jsonb_agg(jsonb_build_object('id',s.report_id,'owner_name',s.snapshot->>'owner_name','position_code',s.snapshot->>'position_code')) from toolbox_private.plc_report_snapshots s where s.unit_id=new.unit_id and s.minutes_id=new.minutes_id and s.minutes_version=new.version),'[]'::jsonb))) on conflict do nothing;
 insert into toolbox_private.plc_drive_jobs(unit_id,minutes_id,revision,kind,report_id,meeting_date,payload)
 select s.unit_id,s.minutes_id,s.minutes_version,'report',s.report_id,d.meeting_date,s.snapshot
 from toolbox_private.plc_report_snapshots s where s.unit_id=new.unit_id and s.minutes_id=new.minutes_id and s.minutes_version=new.version
 on conflict do nothing;
 return new;
end;$$;
revoke all on function toolbox_private.enqueue_plc_approval_archive() from public,anon,authenticated,service_role;
-- The report snapshot trigger sorts first; jobs then use immutable snapshots.
create trigger zz_plc_archive_approval after insert on toolbox_private.plc_minutes_revisions for each row execute function toolbox_private.enqueue_plc_approval_archive();

create function toolbox_private.enqueue_late_plc_report_archive()
returns trigger language plpgsql security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype; owner_name text;
begin
 if not new.late or not new.submitted then return new;end if;
 if tg_op='UPDATE' and old.submitted then return new;end if;
 select * into strict d from toolbox_private.plc_minutes_documents where id=new.minutes_id and unit_id=new.unit_id;
 select m.display_name into strict owner_name from public.members m where m.id=new.owner_member_id and m.unit_id=new.unit_id;
 insert into toolbox_private.plc_drive_jobs(unit_id,minutes_id,revision,kind,report_id,meeting_date,payload)
  values(new.unit_id,new.minutes_id,d.version,'report',new.id,d.meeting_date,to_jsonb(new)||jsonb_build_object('owner_name',owner_name,
   'equipment_data',case when new.position_code='quartermaster' then toolbox_private.plc_equipment_data(new.unit_id,new.minutes_id) else null end)) on conflict do nothing;
 return new;
end;$$;
revoke all on function toolbox_private.enqueue_late_plc_report_archive() from public,anon,authenticated,service_role;
create trigger plc_archive_late_report after insert or update on toolbox_private.plc_reports for each row execute function toolbox_private.enqueue_late_plc_report_archive();

create function public.get_plc_drive_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.plc_drive_settings%rowtype;
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into s from toolbox_private.plc_drive_settings where unit_id=p_unit_id;
 return jsonb_build_object('folder_id',s.folder_id,'enabled',coalesce(s.enabled,false),'paired',s.token_hash is not null,
  'heartbeat',s.heartbeat,'last_success',s.last_success,'version',coalesce(s.version,0));
end;$$;
create function public.save_plc_drive_settings(p_unit_id uuid,p_expected_version integer,p_folder_id text,p_enabled boolean,p_rotate boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.plc_drive_settings%rowtype; token text; h bytea;
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or p_expected_version<0 or p_enabled is null or p_rotate is null
  or (p_folder_id is not null and p_folder_id !~ '^[A-Za-z0-9_-]{10,150}$') or (p_enabled and p_folder_id is null) then raise exception 'Invalid Drive settings';end if;
 select * into s from toolbox_private.plc_drive_settings where unit_id=p_unit_id for update;
 if coalesce(s.version,0)<>p_expected_version then raise exception 'Drive settings changed; reload';end if;
 if s.folder_id is not null and s.folder_id is distinct from p_folder_id and exists(select 1 from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and (file_id is not null or lease_id is not null)) then raise exception 'Existing archive jobs use the current folder';end if;
 h:=s.token_hash;
 if p_rotate then token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');h:=sha256(convert_to(token,'UTF8'));end if;
 if p_enabled and h is null then raise exception 'Generate a connection key first';end if;
 insert into toolbox_private.plc_drive_settings(unit_id,folder_id,enabled,token_hash) values(p_unit_id,p_folder_id,p_enabled,h)
 on conflict(unit_id) do update set folder_id=excluded.folder_id,enabled=excluded.enabled,token_hash=excluded.token_hash,
   heartbeat=case when p_rotate or not p_enabled then null else toolbox_private.plc_drive_settings.heartbeat end,version=toolbox_private.plc_drive_settings.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'plc_drive.settings_saved','plc_drive_settings',p_unit_id);
 return public.get_plc_drive_settings(p_unit_id)||jsonb_build_object('connection_key',token);
end;$$;

create function toolbox_private.plc_drive_unit(p_token text)
returns uuid language sql stable security definer set search_path='' as $$
 select s.unit_id from toolbox_private.plc_drive_settings s join public.units u on u.id=s.unit_id and u.slug='troop-120'
 where s.enabled and s.folder_id is not null and s.token_hash is not null and p_token ~ '^[a-f0-9]{64}$' and s.token_hash=sha256(convert_to(p_token,'UTF8'));
$$;
revoke all on function toolbox_private.plc_drive_unit(text) from public,anon,authenticated,service_role;
create function public.claim_plc_drive_job(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; s toolbox_private.plc_drive_settings%rowtype; j toolbox_private.plc_drive_jobs%rowtype; lease uuid:=gen_random_uuid();
begin
 u:=toolbox_private.plc_drive_unit(p_token);if u is null then raise exception 'Drive connection unavailable';end if;
 select * into s from toolbox_private.plc_drive_settings where unit_id=u for update;
 if toolbox_private.plc_drive_unit(p_token) is distinct from u then raise exception 'Drive connection unavailable';end if;
 update toolbox_private.plc_drive_settings set heartbeat=clock_timestamp() where unit_id=u;
 select * into j from toolbox_private.plc_drive_jobs where unit_id=u and state<>'complete'
  and (lease_until is null or lease_until<clock_timestamp()) and (attempt_at is null or attempt_at<clock_timestamp()-interval '4 minutes')
  order by attempt_at nulls first,created_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 update toolbox_private.plc_drive_jobs set lease_id=lease,lease_until=clock_timestamp()+interval '5 minutes',attempt_at=clock_timestamp() where id=j.id;
 return to_jsonb(j)||jsonb_build_object('lease_id',lease,'folder_id',s.folder_id);
end;$$;
create function public.finish_plc_drive_job(p_token text,p_id uuid,p_lease uuid,p_file_id text,p_success boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid; j toolbox_private.plc_drive_jobs%rowtype;
begin
 u:=toolbox_private.plc_drive_unit(p_token);if u is null then raise exception 'Drive connection unavailable';end if;
 perform 1 from toolbox_private.plc_drive_settings where unit_id=u for update;
 if toolbox_private.plc_drive_unit(p_token) is distinct from u then raise exception 'Drive connection unavailable';end if;
 select * into j from toolbox_private.plc_drive_jobs where unit_id=u and id=p_id for update;
 if not found or j.lease_id is distinct from p_lease or j.lease_until<clock_timestamp() or p_success is null then return false;end if;
 if p_success and (p_file_id is null or p_file_id !~ '^[A-Za-z0-9_-]{10,150}$' or (j.file_id is not null and j.file_id<>p_file_id)) then return false;end if;
 update toolbox_private.plc_drive_jobs set state=case when p_success then 'complete' else 'error' end,file_id=case when p_success then p_file_id else file_id end,lease_id=null,lease_until=null where id=j.id;
 if p_success then update toolbox_private.plc_drive_settings set last_success=clock_timestamp() where unit_id=u;end if;
 return true;
end;$$;
create function public.get_plc_archive_status(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not(a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm) then raise exception 'PLC minutes access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'kind',j.kind,'report_id',j.report_id,'revision',j.revision,'state',j.state,'file_id',j.file_id,'attempt_at',j.attempt_at) order by j.created_at desc)
  from toolbox_private.plc_drive_jobs j join toolbox_private.plc_minutes_documents d on d.id=j.minutes_id and d.unit_id=j.unit_id
  where j.unit_id=p_unit_id and j.minutes_id=p_minutes_id and d.deleted_at is null),'[]'::jsonb);
end;$$;
create function public.retry_plc_archive_job(p_unit_id uuid,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 update toolbox_private.plc_drive_jobs set state='pending',attempt_at=null,lease_id=null,lease_until=null
  where unit_id=p_unit_id and id=p_id and state='error' and (lease_until is null or lease_until<clock_timestamp());
 return found;
end;$$;
create function public.list_plc_archive_errors(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'kind',j.kind,'meeting_date',j.meeting_date,'attempt_at',j.attempt_at) order by j.attempt_at desc)
  from (select * from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and state='error' order by attempt_at desc limit 100) j),'[]'::jsonb);
end;$$;
revoke all on function public.get_plc_drive_settings(uuid),public.save_plc_drive_settings(uuid,integer,text,boolean,boolean),public.claim_plc_drive_job(text),public.finish_plc_drive_job(text,uuid,uuid,text,boolean),public.get_plc_archive_status(uuid,uuid),public.retry_plc_archive_job(uuid,uuid),public.list_plc_archive_errors(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_drive_settings(uuid),public.save_plc_drive_settings(uuid,integer,text,boolean,boolean),public.get_plc_archive_status(uuid,uuid),public.retry_plc_archive_job(uuid,uuid),public.list_plc_archive_errors(uuid) to authenticated;
grant execute on function public.claim_plc_drive_job(text),public.finish_plc_drive_job(text,uuid,uuid,text,boolean) to anon;
