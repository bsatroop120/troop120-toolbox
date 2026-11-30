-- 062: Store only a fixed palette identifier for the verified account.
create table public.toolbox_personal_theme(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 theme text not null check(theme in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather')),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_theme enable row level security;
revoke all on public.toolbox_personal_theme from public,anon,authenticated;
grant select on public.toolbox_personal_theme to authenticated;
create policy personal_theme_read_own on public.toolbox_personal_theme for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_personal_theme(p_unit_id uuid,p_theme text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_theme is null or p_theme not in ('forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather')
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
