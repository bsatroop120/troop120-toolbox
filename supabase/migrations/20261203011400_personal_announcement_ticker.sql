-- 114: Personal dashboard ticker visibility. The announcement list and its authorization remain unchanged.
create table public.toolbox_personal_announcement_ticker(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 show_ticker boolean not null default true,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_announcement_ticker enable row level security;
revoke all on public.toolbox_personal_announcement_ticker from public,anon,authenticated;
grant select on public.toolbox_personal_announcement_ticker to authenticated;
create policy personal_announcement_ticker_read_own on public.toolbox_personal_announcement_ticker for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_personal_announcement_ticker(p_unit_id uuid,p_show_ticker boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_show_ticker is null then raise exception 'Invalid ticker preference';end if;
 if p_show_ticker then
   delete from public.toolbox_personal_announcement_ticker where unit_id=p_unit_id and profile_id=actor;
   return;
 end if;
 insert into public.toolbox_personal_announcement_ticker(unit_id,profile_id,show_ticker,updated_at)
 values(p_unit_id,actor,false,clock_timestamp())
 on conflict(unit_id,profile_id) do update set show_ticker=excluded.show_ticker,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_announcement_ticker(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_announcement_ticker(uuid,boolean) to authenticated;
