-- 096: Store only a fixed button color palette identifier for the verified account.
create table public.toolbox_personal_button_colors(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 palette text not null check(palette in ('green-gold','gold-green')),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_button_colors enable row level security;
revoke all on public.toolbox_personal_button_colors from public,anon,authenticated;
grant select on public.toolbox_personal_button_colors to authenticated;
create policy personal_palette_read_own on public.toolbox_personal_button_colors for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_personal_button_colors(p_unit_id uuid,p_palette text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_palette is null or p_palette not in ('green-gold','gold-green')
 then raise exception 'Invalid button colors';end if;
 if p_palette='green-gold' then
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
