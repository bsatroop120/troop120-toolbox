-- 060: Personal navigation order. The troop default remains unchanged.
create table public.toolbox_personal_navigation(
  unit_id uuid not null references public.units(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  item_order text[] not null check(cardinality(item_order) between 1 and 64),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(unit_id,profile_id)
);
alter table public.toolbox_personal_navigation enable row level security;
revoke all on public.toolbox_personal_navigation from public,anon,authenticated;
grant select on public.toolbox_personal_navigation to authenticated;
create policy personal_navigation_read_own on public.toolbox_personal_navigation for select to authenticated
  using(profile_id=auth.uid() and toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_personal_navigation(p_unit_id uuid,p_item_order text[])
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or not toolbox_private.can_read_album_archive(p_unit_id)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Active troop membership required';end if;
  if p_item_order is null then
    delete from public.toolbox_personal_navigation where unit_id=p_unit_id and profile_id=actor;
    return;
  end if;
  if coalesce(array_ndims(p_item_order),0)<>1 or cardinality(p_item_order) not between 1 and 64
    or exists(select 1 from unnest(p_item_order) as items(item) where item is null or item !~ '^[a-z][a-z0-9-]{0,49}$')
    or cardinality(p_item_order)<>(select count(distinct item) from unnest(p_item_order) as items(item))
  then raise exception 'Invalid navigation order';end if;
  insert into public.toolbox_personal_navigation(unit_id,profile_id,item_order,updated_at)
    values(p_unit_id,actor,p_item_order,clock_timestamp())
    on conflict(unit_id,profile_id) do update set item_order=excluded.item_order,updated_at=excluded.updated_at;
end;
$$;
revoke all on function public.save_toolbox_personal_navigation(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_personal_navigation(uuid,text[]) to authenticated;
