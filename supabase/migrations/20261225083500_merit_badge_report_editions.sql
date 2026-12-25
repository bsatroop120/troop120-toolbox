-- Aggregate report editions for comparison to the Git-managed catalog.
-- No Scout identifiers, workbook contents or per-unit catalog copies.
create function public.get_toolbox_mb_report_editions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not (
  coalesce(toolbox_private.has_site_admin_access(p_unit_id),false)
  or coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'advancement'),false)
 ) then raise exception 'Advancement administration required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(m) order by m.badge_key,m.edition_year) from (
  select toolbox_private.mb_library_key(q->>'badge_name') badge_key,
    q->>'edition_year' edition_year,count(*) affected
  from public.toolbox_scoutbook_advancement a
  cross join lateral jsonb_array_elements(case when jsonb_typeof(a.snapshot->'mb_progress')='array'
   then a.snapshot->'mb_progress' else '[]'::jsonb end) q
  where a.unit_id=p_unit_id and nullif(a.snapshot->>'mb_report_id','') is not null
  group by 1,2
 ) m),'[]'::jsonb);
end;$$;
revoke all on function public.get_toolbox_mb_report_editions(uuid) from public,anon,service_role;
grant execute on function public.get_toolbox_mb_report_editions(uuid) to authenticated;
