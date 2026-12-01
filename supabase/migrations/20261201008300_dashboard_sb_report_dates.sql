-- 083: Dashboard-safe upload dates for both independently staged Scoutbook reports.
create function public.get_toolbox_dashboard_sb_report_dates(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 return jsonb_build_object(
  'advancement_uploaded_at',(select r.uploaded_at from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id),
  'merit_badge_uploaded_at',(select r.uploaded_at from public.toolbox_scoutbook_mb_reports r where r.unit_id=p_unit_id)
 );
end;
$$;
revoke all on function public.get_toolbox_dashboard_sb_report_dates(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_dashboard_sb_report_dates(uuid) to authenticated;
