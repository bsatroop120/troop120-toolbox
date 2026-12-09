-- Personal authenticated logo choice. The absent/default row keeps BASE C.A.M.P. unchanged.
create table public.toolbox_personal_logo_preference(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 logo_key text not null check (logo_key in ('campfire')),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_logo_preference enable row level security;
revoke all on public.toolbox_personal_logo_preference from public,anon,authenticated;
grant select on public.toolbox_personal_logo_preference to authenticated;
create policy personal_logo_preference_read_own on public.toolbox_personal_logo_preference for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_personal_logo_preference(p_unit_id uuid,p_logo_key text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
   raise exception 'Active troop membership required';
 end if;
 if p_logo_key is null or p_logo_key not in ('base-camp','campfire') then raise exception 'Invalid logo preference';end if;
 if p_logo_key='base-camp' then
   delete from public.toolbox_personal_logo_preference where unit_id=p_unit_id and profile_id=actor;
   return;
 end if;
 insert into public.toolbox_personal_logo_preference(unit_id,profile_id,logo_key,updated_at)
 values(p_unit_id,actor,p_logo_key,clock_timestamp())
 on conflict(unit_id,profile_id) do update set logo_key=excluded.logo_key,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_logo_preference(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_logo_preference(uuid,text) to authenticated;
