-- 068: Ephemeral account presence. No identities, device details or history exposed.
create table public.toolbox_presence(
  unit_id uuid not null references public.units(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  tab_id uuid not null,
  last_seen timestamptz not null default clock_timestamp(),
  primary key(unit_id,profile_id,tab_id)
);
create index toolbox_presence_unit_last_seen_idx on public.toolbox_presence(unit_id,last_seen);
alter table public.toolbox_presence enable row level security;
revoke all on public.toolbox_presence from public,anon,authenticated;

create function public.heartbeat_toolbox_presence(p_unit_id uuid,p_tab_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_now timestamptz:=clock_timestamp(); v_count integer;
begin
  if v_actor is null or p_tab_id is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Active troop membership required';end if;
  -- Remove expired rows; count each account once regardless of devices/tabs.
  delete from public.toolbox_presence where unit_id=p_unit_id and last_seen<v_now-interval '2 minutes';
  insert into public.toolbox_presence(unit_id,profile_id,tab_id,last_seen)
  values(p_unit_id,v_actor,p_tab_id,v_now)
  on conflict(unit_id,profile_id,tab_id) do update set last_seen=greatest(public.toolbox_presence.last_seen,excluded.last_seen);
  select count(distinct pr.profile_id)::integer into v_count
  from public.toolbox_presence pr
  where pr.unit_id=p_unit_id and pr.last_seen>=v_now-interval '2 minutes'
    and exists(
      select 1 from public.member_accounts ma
      join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active
      join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
      where ma.unit_id=pr.unit_id and ma.profile_id=pr.profile_id
        and ((m.member_type='adult' and ur.role_code in ('admin','leader','parent'))
          or (m.member_type='youth' and ur.role_code='scout'))
    );
  return v_count;
end;
$$;
create function public.leave_toolbox_presence(p_unit_id uuid,p_tab_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Sign-in required';end if;
  delete from public.toolbox_presence
    where unit_id=p_unit_id and profile_id=auth.uid() and tab_id=p_tab_id;
end;
$$;
revoke all on function public.heartbeat_toolbox_presence(uuid,uuid),public.leave_toolbox_presence(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.heartbeat_toolbox_presence(uuid,uuid),public.leave_toolbox_presence(uuid,uuid) to authenticated;
