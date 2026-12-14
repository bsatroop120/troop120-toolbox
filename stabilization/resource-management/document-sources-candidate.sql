-- CANDIDATE ONLY. Generate the migration with the pinned Supabase CLI,
-- test against real Storage and register the exact forward-manifest first.
-- Do not execute against production or replay old migrations to prepare staging.
create or replace function toolbox_private.valid_resource_card(
 p_type text,p_url text,p_body text,p_description text,p_icon text,p_items jsonb
)
returns boolean language plpgsql immutable security invoker set search_path='' as $$
begin
  if p_body is null or p_description is null or char_length(p_description)>500
    or p_description ~ '[[:cntrl:]]' or char_length(p_body)>30000
    or (p_icon is not null and p_icon not in ('link','book','document','video','checklist','info','pack'))
    or not toolbox_private.valid_resource_checklist(p_items) then return false;end if;
  if p_type is null then return p_description='' and p_icon is null and p_items='[]'::jsonb;end if;
  if p_type not in ('link','google-doc','written','video','checklist','native-upload','connected-folder') then return false;end if;
  if p_type='checklist' then return p_url is null and jsonb_array_length(p_items)>0;end if;
  if p_items<>'[]'::jsonb then return false;end if;
  if p_type='native-upload' then return p_url is null and p_body ~ '[^[:space:]]';end if;
  if p_type='connected-folder' then
    return coalesce(p_url ~ '^https://drive[.]google[.]com/drive/(u/[0-9]+/)?folders/[A-Za-z0-9_-]{10,200}/?([?]resourcekey=[A-Za-z0-9_-]{1,200})? return p_url is null and p_body ~ '[^[:space:]]';end if;
  if p_type='google-doc' then
    return coalesce(p_url ~ '^https://docs[.]google[.]com/document/(u/[0-9]+/)?d/[A-Za-z0-9_-]{10,200}(/(edit|view|preview))?/?([?#][^[:space:]]*)?$',false);
  end if;
  return p_url is not null;
end;$$;
,false);
  end if;
  if p_type='written' then return p_url is null and p_body ~ '[^[:space:]]';end if;
  if p_type='google-doc' then
    return coalesce(p_url ~ '^https://docs[.]google[.]com/document/(u/[0-9]+/)?d/[A-Za-z0-9_-]{10,200}(/(edit|view|preview))?/?([?#][^[:space:]]*)?$',false);
  end if;
  return p_url is not null;
end;$$;

create table public.toolbox_resource_files (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  resource_id uuid not null references public.toolbox_resources(id) on delete restrict,
  file_name text not null check(char_length(file_name) between 1 and 160
    and file_name=btrim(file_name) and file_name !~ '[[:cntrl:]/\\]'),
  mime_type text not null check(mime_type in (
    'application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg','image/png','text/plain')),
  size_bytes bigint not null check(size_bytes between 1 and 5000000),
  state text not null default 'pending' check(state in ('pending','ready','deleting')),
  created_by uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  object_name text generated always as (unit_id::text||'/'||resource_id::text||'/'||id::text) stored unique
);
create index toolbox_resource_files_resource_idx on public.toolbox_resource_files(unit_id,resource_id);
alter table public.toolbox_resource_files enable row level security;
revoke all on public.toolbox_resource_files from public,anon,authenticated,service_role;
grant select on public.toolbox_resource_files to authenticated;
create policy resource_files_read on public.toolbox_resource_files for select to authenticated
using (exists(select 1 from public.toolbox_resources r where r.id=resource_id
  and r.unit_id=toolbox_resource_files.unit_id and r.card_type='native-upload')
  and (state='ready' or toolbox_private.can_manage_unit_permission(unit_id,'resources')));

-- Storage itself rejects oversized bodies and unsupported MIME types. No
-- public bucket, signed-link issuance, overwrites, or direct SQL object writes.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('basecamp-resource-files','basecamp-resource-files',false,5000000,
array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
'application/vnd.openxmlformats-officedocument.presentationml.presentation','image/jpeg','image/png','text/plain']);

-- Only a pre-reserved object path may be created. Take a share lock so
-- cancellation cannot remove a reservation while Storage is inserting it.
create function toolbox_private.resource_file_can_upload(p_name text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare f public.toolbox_resource_files%rowtype;
begin
  if auth.uid() is null then return false;end if;
  select * into f from public.toolbox_resource_files where object_name=p_name for share;
  return found and f.state='pending' and f.created_by=auth.uid()
    and f.created_at>clock_timestamp()-interval '10 minutes'
    and toolbox_private.can_manage_unit_permission(f.unit_id,'resources')
    and exists(select 1 from public.toolbox_resources r where r.id=f.resource_id
      and r.unit_id=f.unit_id and r.card_type='native-upload');
end;$$;
revoke all on function toolbox_private.resource_file_can_upload(text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.resource_file_can_upload(text) to authenticated;

-- Restrictive policies also prevent an existing broad Storage policy from
-- accidentally allowing access to this new bucket.
create policy resource_files_storage_read_guard on storage.objects as restrictive for select to authenticated
using (bucket_id<>'basecamp-resource-files' or exists(select 1 from public.toolbox_resource_files f where f.object_name=name));
create policy resource_files_storage_read on storage.objects for select to authenticated
using (bucket_id='basecamp-resource-files' and exists(select 1 from public.toolbox_resource_files f where f.object_name=name));
create policy resource_files_storage_insert_guard on storage.objects as restrictive for insert to authenticated
with check (bucket_id<>'basecamp-resource-files' or (auth.uid() is not null and toolbox_private.resource_file_can_upload(name)));
create policy resource_files_storage_insert on storage.objects for insert to authenticated
with check (bucket_id='basecamp-resource-files' and toolbox_private.resource_file_can_upload(name));
create policy resource_files_storage_no_update on storage.objects as restrictive for update to authenticated
using (bucket_id<>'basecamp-resource-files') with check (bucket_id<>'basecamp-resource-files');
create policy resource_files_storage_delete_guard on storage.objects as restrictive for delete to authenticated
using (bucket_id<>'basecamp-resource-files' or exists(select 1 from public.toolbox_resource_files f
  where f.object_name=name and f.state='deleting' and toolbox_private.can_manage_unit_permission(f.unit_id,'resources')));
create policy resource_files_storage_delete on storage.objects for delete to authenticated
using (bucket_id='basecamp-resource-files' and exists(select 1 from public.toolbox_resource_files f
  where f.object_name=name and f.state='deleting' and toolbox_private.can_manage_unit_permission(f.unit_id,'resources')));

create function toolbox_private.resource_file_reserve(p_unit_id uuid,p_card_id uuid,p_name text,p_mime text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.toolbox_resource_files%rowtype;
  used bigint; other_used bigint; unit_used bigint;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  -- Serialize quota reservations project-wide. Reserve the full possible
  -- upload size even when the browser reports a smaller file.
  perform pg_catalog.pg_advisory_xact_lock(867342091::bigint);
  if not exists(select 1 from public.toolbox_resources where unit_id=p_unit_id and id=p_card_id and card_type='native-upload')
    then raise exception 'Upload resource unavailable';end if;
  if p_name is null or p_mime is null or not (
    (p_mime='application/pdf' and lower(p_name) like '%.pdf') or
    (p_mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document' and lower(p_name) like '%.docx') or
    (p_mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' and lower(p_name) like '%.xlsx') or
    (p_mime='application/vnd.openxmlformats-officedocument.presentationml.presentation' and lower(p_name) like '%.pptx') or
    (p_mime='image/jpeg' and (lower(p_name) like '%.jpg' or lower(p_name) like '%.jpeg')) or
    (p_mime='image/png' and lower(p_name) like '%.png') or
    (p_mime='text/plain' and lower(p_name) like '%.txt'))
    then raise exception 'Unsupported file type';end if;
  select coalesce(sum(size_bytes),0),coalesce(sum(size_bytes) filter(where unit_id=p_unit_id),0)
    into used,unit_used from public.toolbox_resource_files;
  -- Existing other buckets consume the same organization allowance.
  -- Fail closed if an existing object has no verifiable size.
  if exists(select 1 from storage.objects where bucket_id<>'basecamp-resource-files'
    and coalesce(metadata->>'size','') !~ '^[0-9]{1,15}$') then
    raise exception 'Storage usage unavailable';end if;
  select coalesce(sum((metadata->>'size')::bigint),0) into other_used
    from storage.objects where bucket_id<>'basecamp-resource-files';
  if used+other_used+5000000>800000000 or unit_used+5000000>250000000
    then raise exception 'Document storage allowance reached';end if;
  if (select count(*) from public.toolbox_resource_files where resource_id=p_card_id)>=100
    then raise exception 'Resource file count limit reached';end if;
  insert into public.toolbox_resource_files(unit_id,resource_id,file_name,mime_type,size_bytes,created_by)
    values(p_unit_id,p_card_id,p_name,p_mime,5000000,auth.uid()) returning * into f;
  return to_jsonb(f);
end;$$;

create function toolbox_private.resource_file_finish(p_unit_id uuid,p_file_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.toolbox_resource_files%rowtype; m jsonb; n bigint;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  select * into f from public.toolbox_resource_files where unit_id=p_unit_id and id=p_file_id for update;
  if not found or f.state<>'pending' or f.created_by<>auth.uid() then raise exception 'Upload unavailable';end if;
  select metadata into m from storage.objects where bucket_id='basecamp-resource-files' and name=f.object_name;
  if not found or coalesce(m->>'size','') !~ '^[0-9]{1,7}$' or m->>'mimetype' is distinct from f.mime_type then raise exception 'Upload not verified';end if;
  n:=(m->>'size')::bigint;
  if n<1 or n>5000000 then raise exception 'Upload exceeds limit';end if;
  update public.toolbox_resource_files set state='ready',size_bytes=n where id=f.id returning * into f;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'resource.file_uploaded','resource',f.resource_id);
  return to_jsonb(f);
end;$$;

create function toolbox_private.resource_file_delete(p_unit_id uuid,p_file_id uuid,p_complete boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.toolbox_resource_files%rowtype;
begin
  if auth.uid() is null or p_complete is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  select * into f from public.toolbox_resource_files where unit_id=p_unit_id and id=p_file_id for update;
  if not found then raise exception 'File unavailable';end if;
  if p_complete then
    if f.state<>'deleting' or exists(select 1 from storage.objects where bucket_id='basecamp-resource-files' and name=f.object_name)
      then raise exception 'Storage removal not verified';end if;
    delete from public.toolbox_resource_files where id=f.id;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'resource.file_removed','resource',f.resource_id);
    return jsonb_build_object('removed',true);
  end if;
  if f.state='pending' and f.created_at>clock_timestamp()-interval '15 minutes'
    then raise exception 'Upload still pending; retry cleanup after 15 minutes';end if;
  update public.toolbox_resource_files set state='deleting' where id=f.id returning * into f;
  return to_jsonb(f);
end;$$;

-- Existing resources with files cannot silently be changed into other types.
-- Move uses the existing safe transfer RPC; actual file deletion must use
-- Storage API and complete before the resource can be removed.
create function toolbox_private.resource_file_type_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.card_type='native-upload' and new.card_type is distinct from old.card_type and
    exists(select 1 from public.toolbox_resource_files where resource_id=old.id)
    then raise exception 'Remove uploaded files before changing the resource type';end if;
  return new;
end;$$;
revoke all on function toolbox_private.resource_file_type_guard() from public,anon,authenticated,service_role;
create trigger resource_file_type_guard before update of card_type on public.toolbox_resources
for each row execute function toolbox_private.resource_file_type_guard();

create function public.reserve_toolbox_resource_file(p_unit_id uuid,p_card_id uuid,p_name text,p_mime text)
returns jsonb language sql security invoker set search_path='' as $$
select toolbox_private.resource_file_reserve(p_unit_id,p_card_id,p_name,p_mime);$$;
create function public.finish_toolbox_resource_file(p_unit_id uuid,p_file_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
select toolbox_private.resource_file_finish(p_unit_id,p_file_id);$$;
create function public.delete_toolbox_resource_file(p_unit_id uuid,p_file_id uuid,p_complete boolean)
returns jsonb language sql security invoker set search_path='' as $$
select toolbox_private.resource_file_delete(p_unit_id,p_file_id,p_complete);$$;
revoke all on function toolbox_private.resource_file_reserve(uuid,uuid,text,text),toolbox_private.resource_file_finish(uuid,uuid),
toolbox_private.resource_file_delete(uuid,uuid,boolean),public.reserve_toolbox_resource_file(uuid,uuid,text,text),
public.finish_toolbox_resource_file(uuid,uuid),public.delete_toolbox_resource_file(uuid,uuid,boolean)
from public,anon,authenticated,service_role;
grant execute on function toolbox_private.resource_file_reserve(uuid,uuid,text,text),toolbox_private.resource_file_finish(uuid,uuid),
toolbox_private.resource_file_delete(uuid,uuid,boolean),public.reserve_toolbox_resource_file(uuid,uuid,text,text),
public.finish_toolbox_resource_file(uuid,uuid),public.delete_toolbox_resource_file(uuid,uuid,boolean) to authenticated;

create function public.get_toolbox_document_source_capabilities(p_unit_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('native_upload',true,'connected_folder',true)
  where auth.uid() is not null and toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
$$;
revoke all on function public.get_toolbox_document_source_capabilities(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_document_source_capabilities(uuid) to authenticated;

create policy resource_files_anon_read on storage.objects as restrictive for select to anon using(bucket_id<>'basecamp-resource-files');
create policy resource_files_anon_insert on storage.objects as restrictive for insert to anon with check(bucket_id<>'basecamp-resource-files');
create policy resource_files_anon_update on storage.objects as restrictive for update to anon using(bucket_id<>'basecamp-resource-files') with check(bucket_id<>'basecamp-resource-files');
create policy resource_files_anon_delete on storage.objects as restrictive for delete to anon using(bucket_id<>'basecamp-resource-files');
create or replace function toolbox_private.transfer_resource(
  p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_destination text,p_copy boolean
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare source public.toolbox_resources%rowtype; result public.toolbox_resources%rowtype;
begin
  if auth.uid() is null then raise exception 'Administrator access required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_copy is null then raise exception 'Invalid resource transfer';end if;
  select * into source from public.toolbox_resources
    where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version;
  if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  perform toolbox_private.require_safe_resource_transfer(p_unit_id,source.category,p_destination,source.visible_roles,source.hidden);
  if p_copy and source.card_type='native-upload' then raise exception 'Create a new upload resource instead of copying files';end if;
  if p_copy then
    if (select count(*) from public.toolbox_resources where unit_id=p_unit_id)>=200 then raise exception 'Resource capacity reached';end if;
    insert into public.toolbox_resources(unit_id,category,title,url,body,visible_roles,hidden,card_type,description,card_icon,checklist_items,sort_order)
      values(p_unit_id,p_destination,source.title,source.url,source.body,source.visible_roles,source.hidden,source.card_type,source.description,source.card_icon,source.checklist_items,toolbox_private.next_resource_order(p_unit_id,p_destination))
      returning * into result;
  else
    update public.toolbox_resources set category=p_destination,sort_order=toolbox_private.next_resource_order(p_unit_id,p_destination),version=version+1,updated_at=clock_timestamp()
      where unit_id=p_unit_id and id=p_resource_id and version=p_expected_version returning * into result;
    if not found then raise exception 'Resource changed or unavailable; refresh before saving';end if;
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),case when p_copy then 'resource.copied' else 'resource.moved' end,'resource',result.id);
  return to_jsonb(result);
end;$$;
