-- Unit-wide Color Scheme; retire only explicitly approved personal customizations.
-- RESTRICT rejects unexpected dependencies; no CASCADE.
begin;
create table public.toolbox_unit_theme (
  unit_id uuid primary key references public.units(id) on delete restrict,
  theme text not null check(theme in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather','denim-linen')),
  updated_at timestamptz not null default now()
);
alter table public.toolbox_unit_theme enable row level security;
revoke all on public.toolbox_unit_theme from public,anon,authenticated,service_role;
grant select on public.toolbox_unit_theme to authenticated;
create policy unit_theme_read_member on public.toolbox_unit_theme
  for select to authenticated using (toolbox_private.can_read_album_archive(unit_id));

create function toolbox_private.save_unit_theme(p_unit_id uuid,p_theme text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'settings');
  if not toolbox_private.can_manage_unit_permission(p_unit_id,'settings')
  then raise exception 'Administrator access required'; end if;
  if p_theme is null or p_theme not in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather','denim-linen')
  then raise exception 'Invalid color scheme'; end if;
  insert into public.toolbox_unit_theme(unit_id,theme,updated_at)
    values(p_unit_id,p_theme,clock_timestamp())
    on conflict(unit_id) do update set theme=excluded.theme,updated_at=excluded.updated_at;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'appearance.unit_theme_saved','unit_theme',p_unit_id);
end $$;
revoke all on function toolbox_private.save_unit_theme(uuid,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.save_unit_theme(uuid,text) to authenticated;
create function public.save_toolbox_unit_theme(p_unit_id uuid,p_theme text)
returns void language sql security invoker set search_path = '' as $$
  select toolbox_private.save_unit_theme(p_unit_id,p_theme);
$$;
revoke all on function public.save_toolbox_unit_theme(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_unit_theme(uuid,text) to authenticated;

-- Prior account choices deliberately reset to standard app colors. No personal
-- choice is promoted to a unit-wide setting automatically.
drop function public.save_toolbox_personal_navigation(uuid,text[]);
drop function public.save_toolbox_personal_theme(uuid,text);
drop function public.save_toolbox_personal_button_colors(uuid,text);
drop table public.toolbox_personal_navigation;
drop table public.toolbox_personal_theme;
drop table public.toolbox_personal_button_colors;
commit;
