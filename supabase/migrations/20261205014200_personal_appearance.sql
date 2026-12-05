create table public.toolbox_personal_appearance(
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  mode text not null check(mode in ('light','dark','system'))
);
alter table public.toolbox_personal_appearance enable row level security;
revoke all on public.toolbox_personal_appearance from public,anon,authenticated,service_role;
grant select on public.toolbox_personal_appearance to authenticated;
create policy personal_appearance_read_own on public.toolbox_personal_appearance
  for select to authenticated using(profile_id=(select auth.uid()));

create function public.save_toolbox_personal_appearance(p_expected_actor uuid,p_mode text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or actor is distinct from p_expected_actor
    or not exists(select 1 from public.profiles p where p.id=actor) then
    raise exception 'Signed-in member required';
  end if;
  if p_mode is null or p_mode not in ('light','dark','system') then
    raise exception 'Invalid appearance preference';
  end if;
  insert into public.toolbox_personal_appearance(profile_id,mode) values(actor,p_mode)
  on conflict(profile_id) do update set mode=excluded.mode;
end;
$$;
revoke all on function public.save_toolbox_personal_appearance(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_appearance(uuid,text) to authenticated;
