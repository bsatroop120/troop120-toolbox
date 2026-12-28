-- Preserve the original calendar filename in durable first-save intent; no narrative storage.
create or replace function public.stage_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid,p_metadata jsonb,p_base_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if jsonb_typeof(p_metadata) is distinct from 'object' or octet_length(p_metadata::text)>64000 or
 exists(select 1 from jsonb_object_keys(p_metadata) k where k not in ('title','starts_at','ends_at','location','category','tags','album_links','attendance_id','attendance_version','attendance_unavailable','scout_count','adult_count','guest_count','status','document_name'))
 then raise exception 'Invalid history operation metadata';end if;
 if p_metadata ? 'document_name' and (jsonb_typeof(p_metadata->'document_name') is distinct from 'string' or length(p_metadata->>'document_name') not between 1 and 200 or (p_metadata->>'document_name') ~ '[[:cntrl:]]') then raise exception 'Invalid history document name';end if;
 if p_metadata->>'attendance_id' is not null and not exists(select 1 from public.toolbox_attendance where unit_id=p_unit_id and id=(p_metadata->>'attendance_id')::uuid) then raise exception 'Attendance not found in this unit';end if;
 update public.toolbox_historian_archive set pending_metadata=p_metadata,pending_base_revision=p_base_revision
 where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() and operation_kind in ('save','attendance');
 return found;
end;$$;

