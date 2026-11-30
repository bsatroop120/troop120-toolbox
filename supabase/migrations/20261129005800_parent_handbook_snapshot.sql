-- 058: searchable parent handbook snapshot, analogous to the existing private bylaws reader.
-- No source IDs or handbook content in this migration.
create table public.toolbox_parent_handbook(
  unit_id uuid primary key references public.units(id) on delete restrict,
  source_url text not null check (source_url ~ '^https://docs[.]google[.]com/document/d/[A-Za-z0-9_-]{10,200}/edit([?]resourcekey=[A-Za-z0-9_-]{1,200})?$'),
  title text not null check (length(btrim(title)) between 1 and 240),
  body_text text not null check (length(btrim(body_text)) between 100 and 250000),
  source_modified_at timestamptz not null,
  refreshed_at timestamptz not null default clock_timestamp()
);
alter table public.toolbox_parent_handbook enable row level security;
revoke all on public.toolbox_parent_handbook from public,anon,authenticated,service_role;
grant select on public.toolbox_parent_handbook to authenticated,service_role;
create policy parent_handbook_read_member on public.toolbox_parent_handbook
  for select to authenticated using (toolbox_private.can_read_album_archive(unit_id));

create function public.can_refresh_toolbox_parent_handbook(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and toolbox_private.has_staff_access(p_unit_id,true)
    and exists(select 1 from public.units where id=p_unit_id and slug='troop-120');
$$;
revoke all on function public.can_refresh_toolbox_parent_handbook(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_refresh_toolbox_parent_handbook(uuid) to authenticated;

-- Atomically publish only after a successful fetch. Compare the snapshot
-- revision observed before the fetch, and recheck caller's admin status.
create function public.save_toolbox_parent_handbook_snapshot(
  p_unit_id uuid,p_actor_id uuid,p_source_url text,p_title text,
  p_body_text text,p_source_modified_at timestamptz,p_expected_refreshed_at timestamptz
)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare v_previous public.toolbox_parent_handbook%rowtype; v_refreshed timestamptz;
begin
  if p_actor_id is null or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
    raise exception 'Administrator access required';
  end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not exists(
    select 1 from public.member_accounts ma
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
    where ma.profile_id=p_actor_id and ma.unit_id=p_unit_id and m.active
      and m.member_type='adult' and ur.role_code='admin'
  ) then raise exception 'Administrator access required';end if;
  select * into v_previous from public.toolbox_parent_handbook where unit_id=p_unit_id;
  if v_previous.refreshed_at is distinct from p_expected_refreshed_at then raise exception 'Handbook changed; refresh before syncing';end if;
  if v_previous.source_url=p_source_url and p_source_modified_at<v_previous.source_modified_at then
    raise exception 'A newer document has already been imported';
  end if;
  if p_title is null or p_title !~* 'parent.*scout.*(handbook|information.*booklet)'
     or p_body_text is null or p_body_text !~* 'parent.*scout.*(handbook|information.*booklet)' then
    raise exception 'Invalid parent and scout handbook document';
  end if;
  insert into public.toolbox_parent_handbook(unit_id,source_url,title,body_text,source_modified_at,refreshed_at)
  values(p_unit_id,p_source_url,btrim(p_title),p_body_text,p_source_modified_at,clock_timestamp())
  on conflict(unit_id) do update set source_url=excluded.source_url,title=excluded.title,
    body_text=excluded.body_text,source_modified_at=excluded.source_modified_at,refreshed_at=excluded.refreshed_at
  returning refreshed_at into v_refreshed;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,p_actor_id,'parent_handbook.refreshed','parent_handbook',p_unit_id);
  return v_refreshed;
end;
$$;
revoke all on function public.save_toolbox_parent_handbook_snapshot(uuid,uuid,text,text,text,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_parent_handbook_snapshot(uuid,uuid,text,text,text,timestamptz,timestamptz) to service_role;
