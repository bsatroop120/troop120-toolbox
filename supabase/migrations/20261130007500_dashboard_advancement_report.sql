-- 075: Dashboard-safe Scoutbook upload metadata only.
-- Reuse dashboard membership boundary. Arbitrary filenames may identify
-- individuals; only standard troop BIAR filenames are shown to non-admins.
create function public.get_toolbox_dashboard_advancement_report(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_id uuid; v_filename text; v_uploaded timestamptz; v_admin boolean;
 v_published boolean; v_has_published boolean;
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 v_admin:=coalesce(toolbox_private.has_staff_access(p_unit_id,true),false);
 select r.id,r.filename,r.uploaded_at into v_id,v_filename,v_uploaded
 from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id;
 if not v_admin and (v_filename is null or v_filename !~* '^Troop[0-9]{1,6}BIAR_[0-9]{8}[.]csv$') then v_filename:=null;end if;
 select exists(select 1 from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id and a.report_id=v_id),
        exists(select 1 from public.toolbox_scoutbook_advancement a where a.unit_id=p_unit_id)
 into v_published,v_has_published;
 return jsonb_build_object('has_report',v_id is not null,'filename',v_filename,'uploaded_at',v_uploaded,
 'current_published',v_published,'has_published_data',v_has_published);
end;
$$;
revoke all on function public.get_toolbox_dashboard_advancement_report(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_dashboard_advancement_report(uuid) to authenticated;
