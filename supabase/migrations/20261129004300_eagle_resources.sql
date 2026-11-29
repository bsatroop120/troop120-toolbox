-- 043: publish explicitly approved direct-child Drive document metadata only.
-- Never copy document bodies, seed real IDs, or traverse private subfolders.
create table public.toolbox_eagle_resource_source(
  unit_id uuid primary key references public.units(id) on delete restrict,
  folder_id text not null check(folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  resource_key text check(resource_key is null or resource_key ~ '^[A-Za-z0-9_-]{1,200}$')
);
alter table public.toolbox_eagle_resource_source enable row level security;
revoke all on public.toolbox_eagle_resource_source from public,anon,authenticated,service_role;
grant select on public.toolbox_eagle_resource_source to authenticated;
create policy eagle_resource_source_admin_read on public.toolbox_eagle_resource_source for select to authenticated
 using(toolbox_private.has_staff_access(unit_id,true));

create table public.toolbox_eagle_resources(
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  source_id text not null check(source_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  mime_type text not null check(mime_type in ('application/vnd.google-apps.document','application/pdf')),
  title text not null check(char_length(title) between 1 and 240 and title=btrim(title) and title !~ '[[:cntrl:]]' and title ~ '[^[:space:]]'),
  source_modified_at timestamptz not null,
  refreshed_at timestamptz not null default clock_timestamp(),
  version integer not null default 1 check(version>0),
  unique(unit_id,source_id)
);
create index toolbox_eagle_resources_title_idx on public.toolbox_eagle_resources(unit_id,title,id);
alter table public.toolbox_eagle_resources enable row level security;
revoke all on public.toolbox_eagle_resources from public,anon,authenticated,service_role;
grant select on public.toolbox_eagle_resources to authenticated;
create policy eagle_resources_read_member on public.toolbox_eagle_resources for select to authenticated
 using(toolbox_private.can_read_album_archive(unit_id));

create function public.set_toolbox_eagle_resource_source(p_unit_id uuid,p_folder_id text,p_resource_key text)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  if exists(select 1 from public.toolbox_eagle_resource_source where unit_id=p_unit_id and folder_id is distinct from p_folder_id)
     and exists(select 1 from public.toolbox_eagle_resources where unit_id=p_unit_id)
    then raise exception 'Remove imported Eagle resources before changing folders';end if;
  insert into public.toolbox_eagle_resource_source(unit_id,folder_id,resource_key)
    values(p_unit_id,p_folder_id,nullif(p_resource_key,''))
    on conflict(unit_id) do update set folder_id=excluded.folder_id,resource_key=excluded.resource_key;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'eagle_resources.source_configured','eagle_resource_source',p_unit_id);
  return true;
end;
$$;

create function public.save_toolbox_eagle_resource_snapshot(p_unit_id uuid,p_actor_id uuid,p_folder_id text,p_resource_key text,p_source_id text,
  p_mime_type text,p_title text,p_source_modified_at timestamptz,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_eagle_resources%rowtype;
begin
  if p_actor_id is null or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
    then raise exception 'Administrator access required';end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not exists(select 1 from public.member_accounts ma
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
    where ma.profile_id=p_actor_id and ma.unit_id=p_unit_id and m.active and m.member_type='adult' and ur.role_code='admin')
    then raise exception 'Administrator access required';end if;
  if not exists(select 1 from public.toolbox_eagle_resource_source where unit_id=p_unit_id and folder_id=p_folder_id and resource_key is not distinct from p_resource_key)
    then raise exception 'Eagle resource source changed';end if;
  select * into v_row from public.toolbox_eagle_resources where unit_id=p_unit_id and source_id=p_source_id;
  if coalesce(v_row.version,0) is distinct from p_expected_version then raise exception 'Eagle resource changed; refresh before syncing';end if;
  if v_row.id is null then
    if (select count(*) from public.toolbox_eagle_resources where unit_id=p_unit_id)>=100 then raise exception 'Eagle resource capacity reached';end if;
    insert into public.toolbox_eagle_resources(unit_id,source_id,mime_type,title,source_modified_at)
      values(p_unit_id,p_source_id,p_mime_type,btrim(p_title),p_source_modified_at) returning * into v_row;
  else
    if p_source_modified_at<v_row.source_modified_at then raise exception 'A newer source is already imported';end if;
    update public.toolbox_eagle_resources set mime_type=p_mime_type,title=btrim(p_title),
      source_modified_at=p_source_modified_at,refreshed_at=clock_timestamp(),version=version+1
      where id=v_row.id returning * into v_row;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,p_actor_id,'eagle_resources.synced','eagle_resource',v_row.id);
  return to_jsonb(v_row);
end;
$$;

create function public.remove_toolbox_eagle_resource(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then raise exception 'Administrator access required';end if;
  delete from public.toolbox_eagle_resources where unit_id=p_unit_id and id=p_id and version=p_expected_version;
  if not found then raise exception 'Eagle resource changed; refresh before removing';end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'eagle_resources.removed','eagle_resource',p_id);
  return true;
end;
$$;

revoke all on function public.set_toolbox_eagle_resource_source(uuid,text,text),public.remove_toolbox_eagle_resource(uuid,uuid,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.set_toolbox_eagle_resource_source(uuid,text,text),public.remove_toolbox_eagle_resource(uuid,uuid,integer) to authenticated;
revoke all on function public.save_toolbox_eagle_resource_snapshot(uuid,uuid,text,text,text,text,text,timestamptz,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_eagle_resource_snapshot(uuid,uuid,text,text,text,text,text,timestamptz,integer) to service_role;

-- Display-only resource names remain independent of Drive.
alter table public.toolbox_eagle_resources
  add column display_title text
  constraint toolbox_eagle_resources_display_title_check
    check(display_title is null or
      (char_length(display_title) between 1 and 240 and display_title=btrim(display_title)
       and display_title !~ '[[:cntrl:]]' and display_title ~ '[^[:space:]]'));

create function public.rename_toolbox_eagle_resource(p_unit_id uuid,p_id uuid,p_expected_version integer,p_display_title text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_eagle_resources%rowtype;
        v_title text:=nullif(btrim(p_display_title),'');
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not toolbox_private.has_staff_access(p_unit_id,true)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
    then raise exception 'Administrator access required';end if;
  select * into v_row from public.toolbox_eagle_resources where unit_id=p_unit_id and id=p_id;
  if not found or v_row.version is distinct from p_expected_version
    then raise exception 'Eagle resource changed; refresh before renaming';end if;
  if v_title=v_row.title then v_title:=null;end if;
  if v_row.display_title is distinct from v_title then
    update public.toolbox_eagle_resources
      set display_title=v_title,version=version+1
      where unit_id=p_unit_id and id=p_id and version=p_expected_version
      returning * into v_row;
    if not found then raise exception 'Eagle resource changed; refresh before renaming';end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'eagle_resources.renamed','eagle_resource',p_id);
  end if;
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.rename_toolbox_eagle_resource(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.rename_toolbox_eagle_resource(uuid,uuid,integer,text) to authenticated;
