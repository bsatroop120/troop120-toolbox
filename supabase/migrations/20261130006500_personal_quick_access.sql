-- 065: Account-scoped ordered Quick Access shortcuts; no permission changes.
create table public.toolbox_personal_quick_access(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 shortcuts text[] not null check(cardinality(shortcuts) between 0 and 6),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_quick_access enable row level security;
revoke all on public.toolbox_personal_quick_access from public,anon,authenticated;
grant select on public.toolbox_personal_quick_access to authenticated;
create policy personal_quick_access_read_own on public.toolbox_personal_quick_access for select to authenticated
 using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));
create function public.save_toolbox_personal_quick_access(p_unit_id uuid,p_shortcuts text[])
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
  or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Active troop membership required';end if;
 if p_shortcuts is null then
  delete from public.toolbox_personal_quick_access where unit_id=p_unit_id and profile_id=actor;
  return;
 end if;
 if cardinality(p_shortcuts)>6 or (cardinality(p_shortcuts)>0 and array_ndims(p_shortcuts)<>1)
  or exists(select 1 from unnest(p_shortcuts) as items(item) where item is null or item not in ('band','troop-website','venmo','packing','scoutbook','minutes','events','calendar','photos','advancement','my-scouts','meetings','plc','reports','quartermaster','eagles','trail-eagle','bylaws','electronic-policy','camping-gear','uniform','welcome','handbook','orientation','first-campout','certificate','profile'))
  or cardinality(p_shortcuts)<>(select count(distinct item) from unnest(p_shortcuts) as items(item))
 then raise exception 'Invalid Quick Access shortcuts';end if;
 insert into public.toolbox_personal_quick_access(unit_id,profile_id,shortcuts,updated_at)
 values(p_unit_id,actor,p_shortcuts,clock_timestamp())
 on conflict(unit_id,profile_id) do update set shortcuts=excluded.shortcuts,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_quick_access(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_quick_access(uuid,text[]) to authenticated;
