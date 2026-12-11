-- Add a dedicated Denim with Linen palette and use absence of a row as the new default.
-- Existing stored palette choices remain intact; Green with Gold can now be saved explicitly.
alter table public.toolbox_personal_button_colors drop constraint toolbox_personal_button_colors_palette_check;
alter table public.toolbox_personal_button_colors add constraint toolbox_personal_button_colors_palette_check check(palette in ('green-gold','gold-green','navy-cream','sage-forest','slate-white','burgundy-cream','teal-white','sand-brown','plum-lavender','ice-navy','denim-linen'));
create or replace function public.save_toolbox_personal_button_colors(p_unit_id uuid,p_palette text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_palette is null or p_palette not in ('green-gold','gold-green','navy-cream','sage-forest','slate-white','burgundy-cream','teal-white','sand-brown','plum-lavender','ice-navy','denim-linen')
 then raise exception 'Invalid button colors';end if;
 if p_palette='denim-linen' then
   delete from public.toolbox_personal_button_colors where unit_id=p_unit_id and profile_id=actor;
   return;
 end if;
 insert into public.toolbox_personal_button_colors(unit_id,profile_id,palette,updated_at)
 values(p_unit_id,actor,p_palette,clock_timestamp())
 on conflict(unit_id,profile_id) do update set palette=excluded.palette,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_button_colors(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_button_colors(uuid,text) to authenticated;
