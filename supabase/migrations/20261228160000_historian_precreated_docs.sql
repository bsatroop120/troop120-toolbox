-- A configured My Drive archive may reserve existing documents. The trusted
-- Edge adapter alone validates the ancestry, edit access and file ID. Creation
-- remains Shared Drive only. Existing file_id uniqueness protects all units.
create or replace function public.reserve_toolbox_historian_operation(
 p_unit_id uuid,p_id uuid,p_actor uuid,p_operation uuid,p_hash text,p_kind text,
 p_version integer,p_calendar_key text,p_title text,p_starts_at timestamptz,p_ends_at timestamptz
) returns jsonb language plpgsql set search_path='' as $$
declare f public.toolbox_google_feature_folders%rowtype; r public.toolbox_historian_archive%rowtype;
begin
 if p_kind not in ('save','trash','attendance') or p_id is null or p_actor is null or p_operation is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_version is null or p_version<0 then raise exception 'Invalid history operation';end if;
 select * into f from public.toolbox_google_feature_folders where unit_id=p_unit_id and feature_code='historian' for update;
 if not found or f.folder_id is null then raise exception 'Historian folder unavailable';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=p_unit_id and x.id<>p_id and x.pending_operation is not null and x.operation_expires>clock_timestamp()) then raise exception 'Another history save is in progress; try again shortly';end if;
 select * into r from public.toolbox_historian_archive where unit_id=p_unit_id and id=p_id for update;
 if not found then
  if p_version<>0 or p_kind<>'save' then raise exception 'History record not found';end if;
  insert into public.toolbox_historian_archive(unit_id,id,folder_id,calendar_event_key,title,starts_at,ends_at)
   values(p_unit_id,p_id,f.folder_id,p_calendar_key,p_title,p_starts_at,p_ends_at) returning * into r;
 end if;
 if r.folder_id<>f.folder_id or r.state='trashed' or r.version<>p_version or r.calendar_event_key is distinct from p_calendar_key then raise exception 'History record changed; reopen it';end if;
 if r.pending_operation is not null then
  if r.pending_operation<>p_operation or r.pending_actor<>p_actor or r.pending_hash<>p_hash or r.operation_kind<>p_kind then raise exception 'A previous history operation must be recovered before editing';end if;
  if r.operation_expires>clock_timestamp() then raise exception 'History operation already running; retry after its lease expires';end if;
 end if;
 if p_kind='trash' and r.state not in ('ready','pending') then raise exception 'Only an active history record can be trashed';end if;
 update public.toolbox_historian_archive set pending_operation=p_operation,pending_hash=p_hash,pending_actor=p_actor,operation_kind=p_kind,operation_expires=clock_timestamp()+interval '5 minutes'
 where unit_id=p_unit_id and id=p_id returning * into r;
 return to_jsonb(r);
end;$$;

create or replace function public.claim_toolbox_historian_recovery(p_unit_id uuid,p_id uuid,p_operation uuid,p_version integer)
returns jsonb language plpgsql set search_path='' as $$
declare f public.toolbox_google_feature_folders%rowtype; r public.toolbox_historian_archive%rowtype;
begin
 select * into f from public.toolbox_google_feature_folders where unit_id=p_unit_id and feature_code='historian' for update;
 if not found or f.folder_id is null then raise exception 'Historian folder unavailable';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=p_unit_id and x.id<>p_id and x.pending_operation is not null and x.operation_expires>clock_timestamp()) then raise exception 'Another history save is in progress';end if;
 update public.toolbox_historian_archive set operation_expires=clock_timestamp()+interval '5 minutes'
 where unit_id=p_unit_id and id=p_id and version=p_version and folder_id=f.folder_id and pending_operation=p_operation and operation_expires<=clock_timestamp() and state<>'trashed'
 returning * into r;
 if not found then raise exception 'Previous operation is still running or changed';end if;
 return to_jsonb(r);
end;$$;

create or replace function public.get_historian_attendance_snapshot(p_unit_id uuid,p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.id,'event_date',a.event_date,'title',a.title,'version',a.version,
 'attendees',coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','youth') order by x->>'display_name')
   from jsonb_array_elements(a.roster) x where x->>'status'='present'),'[]'::jsonb)
 ||coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','adult') order by x->>'display_name')
   from jsonb_array_elements(d.roster) x where x->>'status'='present'),'[]'::jsonb)||coalesce((select jsonb_agg(jsonb_build_object('display_name',x,'member_type','guest')) from jsonb_array_elements_text(gg.guests) x),'[]'::jsonb),
 'adult_attendance_recorded',d.attendance_id is not null,'guest_attendance_recorded',gg.attendance_id is not null)
 from public.toolbox_attendance a left join toolbox_private.attendance_adult_snapshots d on d.unit_id=a.unit_id and d.attendance_id=a.id
 left join toolbox_private.attendance_guest_snapshots gg on gg.unit_id=a.unit_id and gg.attendance_id=a.id
 where a.unit_id=p_unit_id and a.id=p_id;
$$;
