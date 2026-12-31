begin;
alter table public.toolbox_unit_theme add column show_pdf_navigation boolean not null default false;
create function toolbox_private.save_unit_pdf_navigation(p_unit_id uuid,p_show boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
  if not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  if p_show is null then raise exception 'Invalid PDF navigation setting'; end if;
  insert into public.toolbox_unit_theme(unit_id,theme,show_pdf_navigation,updated_at)
    values(p_unit_id,'denim-linen',p_show,clock_timestamp())
    on conflict(unit_id) do update set show_pdf_navigation=excluded.show_pdf_navigation,updated_at=excluded.updated_at;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'appearance.unit_pdf_navigation_saved','unit_theme',p_unit_id);
end $$;
revoke all on function toolbox_private.save_unit_pdf_navigation(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_unit_pdf_navigation(uuid,boolean) to authenticated;
create function public.save_toolbox_unit_pdf_navigation(p_unit_id uuid,p_show boolean)
returns void language sql security invoker set search_path='' as $$
  select toolbox_private.save_unit_pdf_navigation(p_unit_id,p_show);
$$;
revoke all on function public.save_toolbox_unit_pdf_navigation(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_unit_pdf_navigation(uuid,boolean) to authenticated;
commit;
