-- Administrator-only cleanup of one structured PLC meeting and its dependent test records.
-- Original Google Drive agendas, archived PDFs, attendance, members and inventory are never deleted.
create function public.list_admin_plc_minutes(p_unit_id uuid,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Invalid offset';end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',d.id,'meeting_date',d.meeting_date,'status',d.status,'version',d.version,'created_at',d.created_at,
  'report_count',(select count(*) from toolbox_private.plc_reports r where r.unit_id=d.unit_id and r.minutes_id=d.id),
  'archive_count',(select count(*) from toolbox_private.plc_drive_jobs j where j.unit_id=d.unit_id and j.minutes_id=d.id),
  'archive_busy',exists(select 1 from toolbox_private.plc_drive_jobs j where j.unit_id=d.unit_id and j.minutes_id=d.id and j.lease_id is not null),
  'archive_files',coalesce((select jsonb_agg(distinct j.file_id) from toolbox_private.plc_drive_jobs j where j.unit_id=d.unit_id and j.minutes_id=d.id and j.file_id is not null),'[]'::jsonb)
 ) order by d.meeting_date desc,d.created_at desc,d.id)
 from (select * from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and deleted_at is null
 order by meeting_date desc,created_at desc,id offset p_offset limit 51) d),'[]'::jsonb);
end;$$;

create function public.delete_admin_plc_minutes(p_unit_id uuid,p_id uuid,p_expected_version integer,p_confirmation text,p_archive_ack boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype;
begin
 if auth.uid() is null or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 -- Serialize with minutes/report creation and transitions and with the archive worker.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 perform 1 from toolbox_private.plc_drive_settings where unit_id=p_unit_id for update;
 select * into d from toolbox_private.plc_minutes_documents where id=p_id and unit_id=p_unit_id and deleted_at is null for update;
 if not found or p_expected_version is null or d.version<>p_expected_version then raise exception 'Minutes changed or not found; refresh the list';end if;
 if p_confirmation is distinct from ('DELETE '||to_char(d.meeting_date,'YYYY-MM-DD')) then raise exception 'Deletion confirmation required';end if;
 perform 1 from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and minutes_id=d.id for update;
 if exists(select 1 from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and minutes_id=d.id and lease_id is not null) then raise exception 'Archive job is claimed; resolve it before deleting';end if;
 if exists(select 1 from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and minutes_id=d.id) and p_archive_ack is distinct from true then raise exception 'Google Drive archive confirmation required';end if;
 -- Explicitly remove only dependencies of the selected meeting, in FK order.
 delete from toolbox_private.plc_drive_jobs where unit_id=p_unit_id and minutes_id=d.id;
 delete from toolbox_private.plc_report_snapshots where unit_id=p_unit_id and minutes_id=d.id;
 delete from toolbox_private.plc_reports where unit_id=p_unit_id and minutes_id=d.id;
 delete from toolbox_private.plc_report_meeting_config where unit_id=p_unit_id and minutes_id=d.id;
 delete from toolbox_private.plc_minutes_revisions where unit_id=p_unit_id and minutes_id=d.id;
 delete from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=d.id;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'plc_minutes.admin_delete','plc_minutes',d.id);
 return true;
end;$$;
revoke all on function public.list_admin_plc_minutes(uuid,integer),public.delete_admin_plc_minutes(uuid,uuid,integer,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.list_admin_plc_minutes(uuid,integer),public.delete_admin_plc_minutes(uuid,uuid,integer,text,boolean) to authenticated;
