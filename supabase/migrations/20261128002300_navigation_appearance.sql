-- 023: Unit-wide primary navigation appearance. Does not change permissions.
begin;

create table public.toolbox_navigation_order (
  unit_id uuid primary key references public.units(id) on delete restrict,
  item_order text[] not null check (cardinality(item_order) between 1 and 64),
  updated_at timestamptz not null default now()
);
alter table public.toolbox_navigation_order enable row level security;
revoke all on public.toolbox_navigation_order from public,anon,authenticated;
grant select on public.toolbox_navigation_order to authenticated;
create policy navigation_order_read_member on public.toolbox_navigation_order
  for select to authenticated using (toolbox_private.can_read_album_archive(unit_id));

create function public.save_toolbox_navigation_order(p_unit_id uuid,p_item_order text[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null
    or not toolbox_private.has_staff_access(p_unit_id,true)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not toolbox_private.has_staff_access(p_unit_id,true)
  then raise exception 'Administrator access required'; end if;

  -- Bounded, unique stable item keys; unknown keys cannot expose UI or data.
  -- The frontend only orders its already-authorized navigation buttons.
  if p_item_order is null or coalesce(array_ndims(p_item_order),0)<>1
    or cardinality(p_item_order) not between 1 and 64
    or exists(select 1 from unnest(p_item_order) as items(item)
       where item is null or item !~ '^[a-z][a-z0-9-]{0,49}$')
    or cardinality(p_item_order)<>(select count(distinct item) from unnest(p_item_order) as items(item))
  then raise exception 'Invalid navigation order'; end if;

  insert into public.toolbox_navigation_order(unit_id,item_order,updated_at)
    values(p_unit_id,p_item_order,clock_timestamp())
  on conflict(unit_id) do update set item_order=excluded.item_order,updated_at=excluded.updated_at;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'appearance.navigation_saved','navigation_order',p_unit_id);
end;
$$;
revoke all on function public.save_toolbox_navigation_order(uuid,text[]) from public,anon,authenticated;
grant execute on function public.save_toolbox_navigation_order(uuid,text[]) to authenticated;
commit;

select
  (select relrowsecurity from pg_catalog.pg_class
    where oid='public.toolbox_navigation_order'::regclass) as rls_enabled,
  has_table_privilege('authenticated','public.toolbox_navigation_order','SELECT') as member_read_grant,
  has_table_privilege('anon','public.toolbox_navigation_order','SELECT') as anonymous_read,
  has_table_privilege('authenticated','public.toolbox_navigation_order','INSERT,UPDATE,DELETE,TRUNCATE') as direct_write,
  has_function_privilege('anon','public.save_toolbox_navigation_order(uuid,text[])','EXECUTE') as anonymous_save,
  has_function_privilege('authenticated','public.save_toolbox_navigation_order(uuid,text[])','EXECUTE') as authenticated_save_rpc;
