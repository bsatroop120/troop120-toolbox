-- Add the fixed Denim & Linen palette without changing defaults, rows or RLS.
alter table public.toolbox_personal_theme drop constraint toolbox_personal_theme_theme_check;
alter table public.toolbox_personal_theme add constraint toolbox_personal_theme_theme_check check(theme in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather','campfire','denim-linen'));
create or replace function public.save_toolbox_personal_theme(p_unit_id uuid,p_theme text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_theme is null or p_theme not in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather','campfire','denim-linen')
 then raise exception 'Invalid color scheme';end if;
 if p_theme='forest' then
   delete from public.toolbox_personal_theme where unit_id=p_unit_id and profile_id=actor;
   return;
 end if;
 insert into public.toolbox_personal_theme(unit_id,profile_id,theme,updated_at)
 values(p_unit_id,actor,p_theme,clock_timestamp())
 on conflict(unit_id,profile_id) do update set theme=excluded.theme,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_theme(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_theme(uuid,text) to authenticated;
