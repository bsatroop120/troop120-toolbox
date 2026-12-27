-- Only archive metadata and operational state are kept in Postgres. Narratives
-- and attendee name snapshots live in the native Google document.
create table public.toolbox_historian_archive (
 unit_id uuid not null references public.units(id) on delete restrict,
 id uuid not null,
 folder_id text not null check(folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 calendar_event_key text check(length(calendar_event_key) between 1 and 2000),
 title text not null check(length(btrim(title)) between 1 and 200),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>=starts_at),
 location text not null default '' check(length(location)<=300),
 category text not null default '' check(length(category)<=100),
 tags text[] not null default '{}' check(cardinality(tags)<=40),
 album_links text[] not null default '{}' check(cardinality(album_links)<=20),
 attendance_id uuid,
 attendance_version integer check(attendance_version>0),
 attendance_unavailable boolean not null default false,
 attendance_dirty boolean not null default false,
 scout_count integer check(scout_count>=0),
 adult_count integer check(adult_count>=0),
 status text not null default 'draft' check(status in ('draft','published')),
 state text not null default 'pending' check(state in ('pending','ready','trashed')),
 version integer not null default 0 check(version>=0),
 file_id text unique check(file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 google_revision text,
 pending_operation uuid,
 pending_hash text check(pending_hash ~ '^[a-f0-9]{64}$'),
 pending_actor uuid references auth.users(id),
 pending_metadata jsonb check(pending_metadata is null or (jsonb_typeof(pending_metadata)='object' and octet_length(pending_metadata::text)<=64000)),
 pending_base_revision text,
 operation_expires timestamptz,
 operation_kind text check(operation_kind in ('save','trash','attendance')),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,id),
 constraint historian_archive_attendance_consistent check(not(attendance_id is not null and attendance_unavailable)),
 constraint historian_archive_ready_document check(state<>'ready' or (file_id is not null and google_revision is not null and version>0)),
 constraint historian_archive_pending_consistent check(
  (pending_operation is null and pending_hash is null and pending_actor is null and operation_expires is null and operation_kind is null and pending_metadata is null and pending_base_revision is null)
  or (pending_operation is not null and pending_hash is not null and pending_actor is not null and operation_expires is not null and operation_kind is not null))
);
create unique index historian_archive_calendar_unique on public.toolbox_historian_archive(unit_id,calendar_event_key) where calendar_event_key is not null and state<>'trashed';
create index historian_archive_list_idx on public.toolbox_historian_archive(unit_id,starts_at desc,id) where state<>'trashed';
create index historian_archive_attendance_idx on public.toolbox_historian_archive(unit_id,attendance_id) where attendance_id is not null and state<>'trashed';
alter table public.toolbox_historian_archive enable row level security;
revoke all on public.toolbox_historian_archive from public,anon,authenticated,service_role;
grant select,insert,update on public.toolbox_historian_archive to service_role;

-- Guard against clearing or redirecting an archive once a document reservation
-- exists. Re-verifying the same folder remains possible.
create function toolbox_private.guard_historian_folder()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.feature_code='historian' and (tg_op='DELETE' or new.folder_id is distinct from old.folder_id)
 and exists(select 1 from public.toolbox_historian_archive where unit_id=old.unit_id and state<>'trashed') then
  raise exception using errcode='23514',message='Historian archive contains records; move or resolve them before changing its folder';
 end if;
 return case when tg_op='DELETE' then old else new end;
end;$$;
revoke all on function toolbox_private.guard_historian_folder() from public,anon,authenticated,service_role;
create trigger guard_historian_folder before update or delete on public.toolbox_google_feature_folders for each row execute function toolbox_private.guard_historian_folder();

-- Record-ID and exact-version reservation. The unit's folder row serializes
-- competing reservations, including annual folder creation. An uncertain
-- operation is recoverable only by the same actor with the same content hash.
create function public.reserve_toolbox_historian_operation(
 p_unit_id uuid,p_id uuid,p_actor uuid,p_operation uuid,p_hash text,p_kind text,
 p_version integer,p_calendar_key text,p_title text,p_starts_at timestamptz,p_ends_at timestamptz
) returns jsonb language plpgsql set search_path='' as $$
declare f public.toolbox_google_feature_folders%rowtype; r public.toolbox_historian_archive%rowtype;
begin
 if p_kind not in ('save','trash','attendance') or p_id is null or p_actor is null or p_operation is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_version is null or p_version<0 then raise exception 'Invalid history operation';end if;
 select * into f from public.toolbox_google_feature_folders where unit_id=p_unit_id and feature_code='historian' for update;
 if not found or f.folder_id is null or f.shared_drive is not true then raise exception 'Historian requires a compatible Google Shared Drive folder';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=p_unit_id and x.id<>p_id and x.pending_operation is not null and x.operation_expires>clock_timestamp()) then raise exception 'Another history save is in progress; try again shortly';end if;
 select * into r from public.toolbox_historian_archive where unit_id=p_unit_id and id=p_id for update;
 if not found then
  if p_version<>0 or p_kind<>'save' then raise exception 'History record not found';end if;
  insert into public.toolbox_historian_archive(unit_id,id,folder_id,calendar_event_key,title,starts_at,ends_at)
   values(p_unit_id,p_id,f.folder_id,p_calendar_key,p_title,p_starts_at,p_ends_at) returning * into r;
 end if;
 if r.folder_id<>f.folder_id or r.state='trashed' or r.version<>p_version or r.calendar_event_key is distinct from p_calendar_key then raise exception 'History record changed; reopen it';end if;
 if r.pending_operation is not null then
  if r.pending_operation<>p_operation or r.pending_actor<>p_actor or r.pending_hash<>p_hash or r.operation_kind<>p_kind then raise exception 'A previous history operation must be recovered before editing';end if;
  if r.operation_expires>clock_timestamp() then raise exception 'History operation already running; retry after its lease expires';end if;
 end if;
 if p_kind='trash' and r.state not in ('ready','pending') then raise exception 'Only an active history record can be trashed';end if;
 update public.toolbox_historian_archive set pending_operation=p_operation,pending_hash=p_hash,pending_actor=p_actor,operation_kind=p_kind,operation_expires=clock_timestamp()+interval '5 minutes'
 where unit_id=p_unit_id and id=p_id returning * into r;
 return to_jsonb(r);
end;$$;
revoke all on function public.reserve_toolbox_historian_operation(uuid,uuid,uuid,uuid,text,text,integer,text,text,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.reserve_toolbox_historian_operation(uuid,uuid,uuid,uuid,text,text,integer,text,text,timestamptz,timestamptz) to service_role;


-- Persist only the validated index fields and original Google revision before external writes.
-- No narrative text or attendee names are stored here.
create function public.stage_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid,p_metadata jsonb,p_base_revision text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if jsonb_typeof(p_metadata) is distinct from 'object' or octet_length(p_metadata::text)>64000 or
 exists(select 1 from jsonb_object_keys(p_metadata) k where k not in ('title','starts_at','ends_at','location','category','tags','album_links','attendance_id','attendance_version','attendance_unavailable','scout_count','adult_count','status'))
 then raise exception 'Invalid history operation metadata';end if;
 if p_metadata->>'attendance_id' is not null and not exists(select 1 from public.toolbox_attendance where unit_id=p_unit_id and id=(p_metadata->>'attendance_id')::uuid) then raise exception 'Attendance not found in this unit';end if;
 update public.toolbox_historian_archive set pending_metadata=p_metadata,pending_base_revision=p_base_revision
 where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() and operation_kind in ('save','attendance');
 return found;
end;$$;
revoke all on function public.stage_toolbox_historian_operation(uuid,uuid,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.stage_toolbox_historian_operation(uuid,uuid,uuid,jsonb,text) to service_role;

-- The Edge handler checks the caller's current rights before claiming an expired
-- operation. Lock the configured folder first, just like the ordinary reservation.
create function public.claim_toolbox_historian_recovery(p_unit_id uuid,p_id uuid,p_operation uuid,p_version integer)
returns jsonb language plpgsql set search_path='' as $$
declare f public.toolbox_google_feature_folders%rowtype; r public.toolbox_historian_archive%rowtype;
begin
 select * into f from public.toolbox_google_feature_folders where unit_id=p_unit_id and feature_code='historian' for update;
 if not found or f.folder_id is null or f.shared_drive is not true then raise exception 'Historian folder unavailable';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=p_unit_id and x.id<>p_id and x.pending_operation is not null and x.operation_expires>clock_timestamp()) then raise exception 'Another history save is in progress';end if;
 update public.toolbox_historian_archive set operation_expires=clock_timestamp()+interval '5 minutes'
 where unit_id=p_unit_id and id=p_id and version=p_version and folder_id=f.folder_id and pending_operation=p_operation and operation_expires<=clock_timestamp() and state<>'trashed'
 returning * into r;
 if not found then raise exception 'Previous operation is still running or changed';end if;
 return to_jsonb(r);
end;$$;
revoke all on function public.claim_toolbox_historian_recovery(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.claim_toolbox_historian_recovery(uuid,uuid,uuid,integer) to service_role;

-- Only after the Edge service proves an existing document was unchanged, or a
-- new document does not yet contain any history, release the reservation.
-- New unfinished drafts keep their record ID and any blank Google document;
-- recovering an Edit operation never deletes files.
create function public.release_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid)
returns jsonb language plpgsql set search_path='' as $$
declare r public.toolbox_historian_archive%rowtype;
begin
 select * into r from public.toolbox_historian_archive where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() and operation_kind='save' for update;
 if not found then raise exception 'History operation expired';end if;
 update public.toolbox_historian_archive set
 title=case when version=0 then coalesce(pending_metadata->>'title',title) else title end,
 starts_at=case when version=0 then coalesce((pending_metadata->>'starts_at')::timestamptz,starts_at) else starts_at end,
 ends_at=case when version=0 then coalesce((pending_metadata->>'ends_at')::timestamptz,ends_at) else ends_at end,
 location=case when version=0 then coalesce(pending_metadata->>'location',location) else location end,
 category=case when version=0 then coalesce(pending_metadata->>'category',category) else category end,
 tags=case when version=0 and pending_metadata ? 'tags' then array(select jsonb_array_elements_text(pending_metadata->'tags')) else tags end,
 album_links=case when version=0 and pending_metadata ? 'album_links' then array(select jsonb_array_elements_text(pending_metadata->'album_links')) else album_links end,
 attendance_id=case when version=0 then (pending_metadata->>'attendance_id')::uuid else attendance_id end,
 attendance_unavailable=case when version=0 then coalesce((pending_metadata->>'attendance_unavailable')::boolean,false) else attendance_unavailable end,
 pending_operation=null,pending_hash=null,pending_actor=null,pending_metadata=null,pending_base_revision=null,operation_expires=null,operation_kind=null,updated_at=clock_timestamp()
 where unit_id=p_unit_id and id=p_id returning * into r;
 return to_jsonb(r);
end;$$;
revoke all on function public.release_toolbox_historian_operation(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.release_toolbox_historian_operation(uuid,uuid,uuid) to service_role;

-- Trusted service operations only; attachment uses exact operation and root.
create function public.attach_toolbox_historian_document(p_unit_id uuid,p_id uuid,p_operation uuid,p_file_id text)
returns boolean language plpgsql set search_path='' as $$
begin
 update public.toolbox_historian_archive set file_id=p_file_id
 where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() and (file_id is null or file_id=p_file_id);
 return found;
end;$$;
revoke all on function public.attach_toolbox_historian_document(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.attach_toolbox_historian_document(uuid,uuid,uuid,text) to service_role;

-- Read only the selected attendance record in the same unit, through the
-- authenticated Historian edge operation; never expose broader attendance APIs.
create function public.get_historian_attendance_snapshot(p_unit_id uuid,p_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',a.id,'event_date',a.event_date,'title',a.title,'version',a.version,
 'attendees',coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','youth') order by x->>'display_name')
   from jsonb_array_elements(a.roster) x where x->>'status'='present'),'[]'::jsonb),
 'adult_attendance_recorded',false)
 from public.toolbox_attendance a where a.unit_id=p_unit_id and a.id=p_id;
$$;
revoke all on function public.get_historian_attendance_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
-- SECURITY DEFINER is required for this one narrow service-only projection
-- because the existing attendance table is intentionally not granted to service_role.
alter function public.get_historian_attendance_snapshot(uuid,uuid) security definer;
grant execute on function public.get_historian_attendance_snapshot(uuid,uuid) to service_role;

create function public.finish_toolbox_historian_operation(p_unit_id uuid,p_id uuid,p_operation uuid,p_google_revision text,p_metadata jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare r public.toolbox_historian_archive%rowtype; a public.toolbox_attendance%rowtype;
begin
 select * into r from public.toolbox_historian_archive where unit_id=p_unit_id and id=p_id and pending_operation=p_operation and operation_expires>clock_timestamp() for update;
 if not found then raise exception 'History operation expired';end if;
 if r.operation_kind='trash' then
  update public.toolbox_historian_archive set state='trashed',version=version+1,pending_operation=null,pending_hash=null,pending_actor=null,pending_metadata=null,pending_base_revision=null,operation_expires=null,operation_kind=null,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_id returning * into r;
  return to_jsonb(r);
 end if;
 if r.file_id is null or nullif(p_google_revision,'') is null or jsonb_typeof(p_metadata) is distinct from 'object' or p_metadata is distinct from r.pending_metadata then raise exception 'Document save not confirmed';end if;
 if p_metadata->>'attendance_id' is not null then
  select * into a from public.toolbox_attendance where unit_id=p_unit_id and id=(p_metadata->>'attendance_id')::uuid;
  -- A linked attendance snapshot may have been removed after document writing.
  -- Preserve the historical name snapshot and mark it dirty, rather than losing history.
 end if;
 if p_metadata->>'status'='published' and p_metadata->>'attendance_id' is null and coalesce((p_metadata->>'attendance_unavailable')::boolean,false) is not true then raise exception 'Attendance is required before publishing';end if;
 update public.toolbox_historian_archive set
 title=p_metadata->>'title',starts_at=(p_metadata->>'starts_at')::timestamptz,ends_at=(p_metadata->>'ends_at')::timestamptz,
 location=coalesce(p_metadata->>'location',''),category=coalesce(p_metadata->>'category',''),
 tags=array(select jsonb_array_elements_text(coalesce(p_metadata->'tags','[]'))),
 album_links=array(select jsonb_array_elements_text(coalesce(p_metadata->'album_links','[]'))),
 attendance_id=(p_metadata->>'attendance_id')::uuid,attendance_version=(p_metadata->>'attendance_version')::integer,
 attendance_unavailable=coalesce((p_metadata->>'attendance_unavailable')::boolean,false),
 attendance_dirty=(p_metadata->>'attendance_id' is not null and (a.id is null or a.version is distinct from (p_metadata->>'attendance_version')::integer)),
 scout_count=(p_metadata->>'scout_count')::integer,adult_count=(p_metadata->>'adult_count')::integer,
 status=p_metadata->>'status',state='ready',google_revision=p_google_revision,version=version+1,
 pending_operation=null,pending_hash=null,pending_actor=null,pending_metadata=null,pending_base_revision=null,operation_expires=null,operation_kind=null,updated_at=clock_timestamp()
 where unit_id=p_unit_id and id=p_id returning * into r;
 return to_jsonb(r);
end;$$;
alter function public.finish_toolbox_historian_operation(uuid,uuid,uuid,text,jsonb) security definer;
revoke all on function public.finish_toolbox_historian_operation(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.finish_toolbox_historian_operation(uuid,uuid,uuid,text,jsonb) to service_role;

create function toolbox_private.mark_historian_attendance_dirty()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.toolbox_historian_archive set attendance_dirty=true where unit_id=old.unit_id and attendance_id=old.id and state<>'trashed';
 return case when tg_op='DELETE' then old else new end;
end;$$;
revoke all on function toolbox_private.mark_historian_attendance_dirty() from public,anon,authenticated,service_role;
create trigger mark_historian_attendance_dirty after update of version or delete on public.toolbox_attendance for each row execute function toolbox_private.mark_historian_attendance_dirty();

create function public.list_toolbox_historian_attendance(p_unit_id uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Invalid attendance date range';end if;
 return coalesce((select jsonb_agg(to_jsonb(a) order by a.event_date desc,a.title,a.id) from
 (select id,event_date,title,event_type from public.toolbox_attendance where unit_id=p_unit_id and event_date between p_from and p_to order by event_date desc,title,id limit 200) a),'[]'::jsonb);
end;$$;
revoke all on function public.list_toolbox_historian_attendance(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_historian_attendance(uuid,date,date) to service_role;

-- Add Historian to the existing protected native tool catalog, without changing previous destinations.
create or replace function toolbox_private.admin_layout_entry_valid(p_entry jsonb,p_allowed text[])
returns boolean language sql immutable security invoker set search_path='' as $$
  select coalesce(
    jsonb_typeof(p_entry)='object'
    and (p_entry - (p_allowed || case when 'buttons'=any(p_allowed) or 'kind'=any(p_allowed) then case when 'buttons'=any(p_allowed) then array['display','roles','builtin'] else array['display','structured','native'] end else array[]::text[] end
      || case when 'kind'=any(p_allowed) then array['dashboardOpenBehavior','dashboardShowFilename','dashboardIncludeSubfolders','dashboardExcludedFolders'] else array[]::text[] end))='{}'
    and (not (p_entry ? 'display') or (
      ('buttons'=any(p_allowed) or 'kind'=any(p_allowed))
      and jsonb_typeof(p_entry->'display')='string'
      and p_entry->>'display' in ('page','nav','both')
    ))
    and (not (p_entry ? 'native') or (
      'kind'=any(p_allowed) and p_entry->>'kind'='tool'
      and p_entry->>'native'=p_entry->>'target'
      and p_entry->>'native' in ('annual-calendar','eagles-nest','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','plc-minutes','reports','attendance','quartermaster','committee-minutes','meeting-plans','advancement-planning','themed-modules','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box','packing-lists','historian')
    ))
    and (not (p_entry ? 'structured') or (p_entry->'structured'='true'::jsonb and p_entry->>'kind' in ('resource','google-document','website')))
    and (not (p_entry ? 'dashboard') or ('kind'=any(p_allowed) and p_entry->'dashboard'='true'::jsonb))
    and (not (p_entry ? 'dashboardOrder') or ('kind'=any(p_allowed) and jsonb_typeof(p_entry->'dashboardOrder')='number' and p_entry->>'dashboardOrder' ~ '^[1-4]$'))
    and (not (p_entry ? 'dashboardOpenBehavior') or (
      'kind'=any(p_allowed) and p_entry->'dashboard'='true'::jsonb
      and jsonb_typeof(p_entry->'dashboardOpenBehavior')='string'
      and p_entry->>'dashboardOpenBehavior' in ('original','newest-file')
      and (p_entry->>'dashboardOpenBehavior'<>'newest-file' or p_entry->>'kind'='google-folder')
    ))
    and (not (p_entry ? 'dashboardShowFilename') or (p_entry->>'dashboardOpenBehavior'='newest-file' and jsonb_typeof(p_entry->'dashboardShowFilename')='boolean'))
    and (not (p_entry ? 'dashboardIncludeSubfolders') or (p_entry->>'dashboardOpenBehavior'='newest-file' and jsonb_typeof(p_entry->'dashboardIncludeSubfolders')='boolean'))
    and (not (p_entry ? 'dashboardExcludedFolders') or (
      p_entry->>'dashboardOpenBehavior'='newest-file'
      and jsonb_typeof(p_entry->'dashboardIncludeSubfolders')='boolean'
      and jsonb_typeof(p_entry->'dashboardExcludedFolders')='array'
      and jsonb_array_length(p_entry->'dashboardExcludedFolders')<=200
      and (
        p_entry->'dashboardIncludeSubfolders'='false'::jsonb and jsonb_array_length(p_entry->'dashboardExcludedFolders')=0
        or p_entry->'dashboardIncludeSubfolders'='true'::jsonb
        and not exists (
          select 1 from jsonb_array_elements(p_entry->'dashboardExcludedFolders') as excluded(value)
          where jsonb_typeof(excluded.value)<>'string' or excluded.value #>> '{}' !~ '^[A-Za-z0-9_-]{10,200}$'
        )
        and (select count(*)=count(distinct value) from jsonb_array_elements(p_entry->'dashboardExcludedFolders') as excluded(value))
      )
    ))
    and (p_entry->>'dashboardOpenBehavior' is distinct from 'newest-file' or (p_entry ? 'dashboardShowFilename' and p_entry ? 'dashboardIncludeSubfolders' and p_entry ? 'dashboardExcludedFolders'))
    and (not (p_entry ? 'roles') or jsonb_typeof(p_entry->'roles')='array')
    and (not (p_entry ? 'builtin') or jsonb_typeof(p_entry->'builtin')='string')
    and jsonb_typeof(p_entry->'label')='string'
    and char_length(p_entry->>'label') between 1 and 80
    and p_entry->>'label'=btrim(p_entry->>'label')
    and p_entry->>'label' !~ '[[:cntrl:]]'
    and p_entry->>'id' ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',
    false
  );
$$;

CREATE OR REPLACE FUNCTION toolbox_private.validate_admin_layout(p_unit_id uuid, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare item jsonb; section jsonb; button jsonb; kind text; target text; anchor text; slot text; slots text[]; canonical_label text; native_keys text[]:='{}'; dashboard_count integer:=0; dashboard_positions integer[]:='{}';
        seen text[]:='{}'; anchors text[]:='{}';
        icons constant text[]:=array['home','calendar','image','people','pack','list','award','book','settings','file','video','link','checklist','star'];
        tools constant text[]:=array['annual-calendar','eagles-nest','trip-planner','bylaws','electronic-use-policy','camping-gear','trail-to-eagle','venmo','reports','attendance','quartermaster','plc-agendas','plc-minutes','committee-minutes','position-of-responsibility','meeting-plans','themed-modules','packing-lists','welcome','orientation','first-campout','advancement-planning','trip-archive','certificate-builder','patrol-menu','patrol-roster','patrol-chuck-box','historian'];
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or pg_column_size(p_items)>200000
     or jsonb_array_length(p_items)>35
  then raise invalid_parameter_value using message='Invalid Nav Items'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    if not toolbox_private.admin_layout_entry_valid(item,array['id','label','icon','roles','hidden','sections','anchor'])
       or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(item))
       or not coalesce(item->>'icon'=any(icons),false)
       or item->>'id'=any(seen)
       or jsonb_typeof(item->'sections') is distinct from 'array'
       or jsonb_array_length(item->'sections')>60
       or (select count(*) from jsonb_array_elements(item->'sections') s where coalesce(s->>'builtin','') !~ '^(resource-[a-f0-9-]{36})$')>25
    then raise invalid_parameter_value using message='Invalid or duplicate Nav Item'; end if;
    seen:=array_append(seen,item->>'id');
    anchor:=item->>'anchor'; slots:='{}';
    if item ? 'anchor' then
      if not coalesce(anchor in ('patrols','packing','leadership','advancement','desk','new','dashboard','communications','admin','settings'),false)
         or anchor=any(anchors)
      then raise invalid_parameter_value using message='Invalid or duplicate built-in Nav Item'; end if;
      if anchor not in ('packing','desk') and (
         item->>'label' is distinct from case anchor when 'patrols' then 'Patrols'
           when 'leadership' then 'PLC & Leadership' when 'advancement' then 'My Advancement'
           when 'new' then 'New Scouts & Parents' when 'dashboard' then 'Dashboard'
           when 'communications' then 'Posts & Chats' when 'admin' then 'Administration' when 'settings' then 'My Settings' end
         or item->'roles' is distinct from '["everyone"]'::jsonb or (item->>'hidden')::boolean
      ) then raise invalid_parameter_value using message='Protected Nav Item'; end if;
      anchors:=array_append(anchors,anchor);
    end if;
    for section in select value from jsonb_array_elements(item->'sections') loop
      if not toolbox_private.admin_layout_entry_valid(section,array['id','label','hidden','buttons'])
         or (section ? 'roles' and not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(section)))
         or section->>'id'=any(seen)
         or jsonb_typeof(section->'buttons') is distinct from 'array'
         or jsonb_array_length(section->'buttons')>50
      then raise invalid_parameter_value using message='Invalid or duplicate Section'; end if;
      if section ? 'builtin' then
        slot:=section->>'builtin';
        canonical_label:=case anchor||'/'||slot
          when 'dashboard/announcements' then 'Announcements'
          when 'dashboard/quick-access' then 'Quick Access'
          when 'patrols/patrol-tools' then 'Patrol Tools'
          when 'packing/directory' then 'Packing List Directory'
          when 'leadership/plc' then 'Patrol Leaders’ Council'
          when 'leadership/operations' then 'Troop Operations'
          when 'leadership/planning' then 'Program Planning'
          when 'advancement/rank' then 'Rank'
          when 'advancement/badges' then 'Merit Badges'
          when 'advancement/playbook' then 'Playbook'
          when 'desk/information' then 'Troop Information'
          when 'desk/planning' then 'Planning & Preparation'
          when 'desk/services' then 'Troop Services'
          when 'new/welcome' then 'Welcome'
          when 'new/orientation' then 'Orientation Slideshow'
          when 'new/campout' then 'First Campout Gear'
          when 'communications/communication' then 'Posts & Chats'
          when 'admin/tools' then 'Administration Tools'
          when 'settings/preferences' then 'Settings'
          when 'dashboard/upcoming-card' then 'Upcoming Events'
          when 'dashboard/meeting-plans' then 'Meeting Plans'
          when 'dashboard/plc-minutes' then 'PLC Minutes'
          when 'dashboard/scoutbook-reports' then 'Scoutbook Reports'
          when 'settings/scrolling-announcements' then 'Scrolling Announcements'
          when 'settings/appearance' then 'Appearance'
          when 'settings/color-scheme' then 'Color Scheme'
          when 'settings/button-colors' then 'Button Colors'
          when 'settings/quick-access' then 'Quick Access'
          when 'settings/notifications' then 'Notifications'
          when 'settings/navigation-order' then 'Navigation Order'
          when 'new/handbook' then 'Parent & Scout Handbook'
        end;
        -- Legacy resource sections keep their original permission and content store.
        -- A stale saved color may remain after a legacy resource section is removed.
        if slot ~ '^resource-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' then
          if exists(select 1 from public.toolbox_resource_sections r where r.unit_id=p_unit_id and r.id::text=substring(slot from 10) and r.area=case anchor when 'desk' then 'troop-desk' when 'packing' then 'packing-lists' when 'leadership' then 'plc-leadership' when 'advancement' then 'advancement' when 'new' then 'new-scouts-parents' end)
             or exists(select 1 from toolbox_private.admin_navigation_layout l, jsonb_array_elements(l.items) i, jsonb_array_elements(i->'sections') s where l.unit_id=p_unit_id and i->>'anchor'=anchor and s->>'builtin'=slot) then
            canonical_label:=section->>'label';
          end if;
        end if;
        if (slot like 'resource-%') and jsonb_array_length(section->'buttons')<>0 then
          raise invalid_parameter_value using message='Existing resource section is color-only';
        end if;
        if canonical_label is null or slot=any(slots)
           or section->>'display' is distinct from 'both'
        then raise invalid_parameter_value using message='Invalid protected Section attachment'; end if;
        slots:=array_append(slots,slot);
      end if;
      seen:=array_append(seen,section->>'id');
      for button in select value from jsonb_array_elements(section->'buttons') loop
        if not toolbox_private.admin_layout_entry_valid(button,array['id','label','icon','roles','hidden','kind','target','dashboard','dashboardOrder'])
           or not toolbox_private.valid_resource_audience(toolbox_private.admin_layout_roles(button))
           or not coalesce(button->>'icon'=any(icons),false)
           or (coalesce(section->>'display','page')<>'both' and coalesce(button->>'display','page')<>coalesce(section->>'display','page'))
           or button->>'id'=any(seen)
           or jsonb_typeof(button->'target') is distinct from 'string'
        then raise invalid_parameter_value using message='Invalid or duplicate Button'; end if;
        if anchor='packing' and button->>'kind'='tool' and button->>'target'='packing-lists' then raise invalid_parameter_value using message='Packing Lists cannot link to itself'; end if;
        if button ? 'native' then
          if button->>'native'=any(native_keys) then raise invalid_parameter_value using message='Duplicate native tool'; end if;
          if button->>'native' in ('patrol-menu','patrol-roster','patrol-chuck-box') and anchor is distinct from 'patrols' then raise invalid_parameter_value using message='Patrol context required'; end if;
          native_keys:=array_append(native_keys,button->>'native');
        end if;
        if button ? 'dashboard' then
          if button->'dashboard' is distinct from 'true'::jsonb
             or jsonb_typeof(button->'dashboardOrder') is distinct from 'number'
             or (button->>'dashboardOrder') !~ '^[1-4]$'
          then raise invalid_parameter_value using message='Invalid Dashboard card setting'; end if;
          dashboard_count:=dashboard_count+1;
          if dashboard_count>4 or (button->>'dashboardOrder')::integer=any(dashboard_positions)
          then raise invalid_parameter_value using message='A unit can show up to four uniquely ordered Dashboard buttons'; end if;
          dashboard_positions:=array_append(dashboard_positions,(button->>'dashboardOrder')::integer);
        elsif button ? 'dashboardOrder' then
          raise invalid_parameter_value using message='Dashboard position requires Show on Dashboard';
        end if;
        seen:=array_append(seen,button->>'id');
        kind:=button->>'kind'; target:=button->>'target';
        if kind='tool' and target=any(tools) then continue; end if;
        if kind in ('website','video') and char_length(target)<=2048
           and target ~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#]|$)' and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind='google-document' and target ~ '^https://docs\.google\.com/document/d/[A-Za-z0-9_-]+'
           and char_length(target)<=2048 and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind='google-folder' and target ~ '^https://drive\.google\.com/drive/folders/[A-Za-z0-9_-]+'
           and char_length(target)<=2048 and target !~ '[[:space:][:cntrl:]\\]'
        then continue; end if;
        if kind in ('resource','uploaded-documents','written','checklist')
           and target ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
           and exists(select 1 from public.toolbox_resources r where r.unit_id=p_unit_id and r.id=target::uuid
             and (kind='resource' or (kind='uploaded-documents' and r.card_type='native-upload')
               or (kind='written' and (r.card_type='written' or r.url is null and r.card_type is null))
               or (kind='checklist' and r.card_type='checklist')))
        then continue; end if;
        raise invalid_parameter_value using message='Invalid or unavailable Destination';
      end loop;
    end loop;
  end loop;
  if exists(
    select 1 from toolbox_private.admin_navigation_layout old,
      jsonb_array_elements(old.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where old.unit_id=p_unit_id and b ? 'native' and not (b->>'native'=any(native_keys))
  ) then raise invalid_parameter_value using message='Protected native tool cannot be deleted'; end if;
end;
$function$;

-- Optional adult attendance is part of the existing attendance record. Legacy
-- records have no adult roster and must never be interpreted as zero adults.
create table toolbox_private.attendance_adult_snapshots (
 attendance_id uuid primary key references public.toolbox_attendance(id) on delete cascade,
 unit_id uuid not null references public.units(id) on delete restrict,
 roster jsonb not null check(jsonb_typeof(roster)='array' and jsonb_array_length(roster)<=500)
);
alter table toolbox_private.attendance_adult_snapshots enable row level security;
revoke all on toolbox_private.attendance_adult_snapshots from public,anon,authenticated,service_role;

create function toolbox_private.attendance_adult_roster(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if p_id is not null and not exists(select 1 from public.toolbox_attendance where unit_id=p_unit_id and id=p_id) then raise exception 'Attendance unavailable';end if;
 select roster into r from toolbox_private.attendance_adult_snapshots where attendance_id=p_id and unit_id=p_unit_id;
 if r is not null then return jsonb_build_object('recorded',true,'roster',r);end if;
 select coalesce(jsonb_agg(jsonb_build_object('member_id',m.id,'display_name',m.display_name,'status','unmarked') order by lower(m.display_name),m.id),'[]'::jsonb)
 into r from public.members m where m.unit_id=p_unit_id and m.member_type='adult' and m.active and not toolbox_private.is_system_member(p_unit_id,m.id);
 if jsonb_array_length(r)>500 then raise exception 'Adult attendance roster capacity reached';end if;
 return jsonb_build_object('recorded',false,'roster',r);
end;$$;
revoke all on function toolbox_private.attendance_adult_roster(uuid,uuid) from public,anon,authenticated,service_role;

create function public.get_toolbox_attendance_adults(p_unit_id uuid,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not toolbox_private.lp_attendance_unit(toolbox_private.lp_attendance_grants(p_unit_id),true) then raise exception 'Unit attendance editing required';end if;
 return toolbox_private.attendance_adult_roster(p_unit_id,p_id);
end;$$;
revoke all on function public.get_toolbox_attendance_adults(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_attendance_adults(uuid,uuid) to authenticated;

create function public.save_toolbox_attendance_with_adults(p_unit_id uuid,p_id uuid,p_event_date date,p_event_type text,p_title text,p_statuses jsonb,p_expected_version integer,p_adult_statuses jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; a jsonb; v_id uuid; next_roster jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if auth.uid() is null or not toolbox_private.lp_attendance_unit(toolbox_private.lp_attendance_grants(p_unit_id),true) then raise exception 'Unit attendance editing required';end if;
 a:=toolbox_private.attendance_adult_roster(p_unit_id,p_id)->'roster';
 if jsonb_typeof(p_adult_statuses) is distinct from 'object' or octet_length(p_adult_statuses::text)>50000 or
 (select count(*) from jsonb_object_keys(p_adult_statuses))<>jsonb_array_length(a) or exists(select 1 from jsonb_array_elements(a) x where coalesce(p_adult_statuses->>(x->>'member_id'),'') not in ('present','absent','excused')) then raise exception 'Mark each adult before saving attendance';end if;
 select coalesce(jsonb_agg(jsonb_set(x.value,'{status}',to_jsonb(p_adult_statuses->>(x.value->>'member_id'))) order by x.ord),'[]'::jsonb)
 into next_roster from jsonb_array_elements(a) with ordinality x(value,ord);
 r:=public.save_toolbox_attendance(p_unit_id,p_id,p_event_date,p_event_type,p_title,p_statuses,p_expected_version);
 v_id:=(r->>'id')::uuid;
 if v_id is null then raise exception 'Attendance not saved';end if;
 insert into toolbox_private.attendance_adult_snapshots(attendance_id,unit_id,roster) values(v_id,p_unit_id,next_roster)
 on conflict(attendance_id) do update set roster=excluded.roster where toolbox_private.attendance_adult_snapshots.unit_id=excluded.unit_id;
 return r||jsonb_build_object('adult_attendance',jsonb_build_object('recorded',true,'roster',next_roster));
end;$$;
revoke all on function public.save_toolbox_attendance_with_adults(uuid,uuid,date,text,text,jsonb,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_attendance_with_adults(uuid,uuid,date,text,text,jsonb,integer,jsonb) to authenticated;

create or replace function public.get_historian_attendance_snapshot(p_unit_id uuid,p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',a.id,'event_date',a.event_date,'title',a.title,'version',a.version,
 'attendees',coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','youth') order by x->>'display_name')
   from jsonb_array_elements(a.roster) x where x->>'status'='present'),'[]'::jsonb)
 ||coalesce((select jsonb_agg(jsonb_build_object('display_name',x->>'display_name','member_type','adult') order by x->>'display_name')
   from jsonb_array_elements(d.roster) x where x->>'status'='present'),'[]'::jsonb),
 'adult_attendance_recorded',d.attendance_id is not null)
 from public.toolbox_attendance a left join toolbox_private.attendance_adult_snapshots d on d.unit_id=a.unit_id and d.attendance_id=a.id
 where a.unit_id=p_unit_id and a.id=p_id;
$$;

-- Calendar links are checked against the existing scoped source catalog.
-- Exact cross-source aliases cannot be attached to different active records.
create function toolbox_private.check_historian_calendar_link()
returns trigger language plpgsql security definer set search_path='' as $$
declare event_row record;
begin
 if new.calendar_event_key is null then return new;end if;
 select * into event_row from toolbox_private.trip_details_groups(new.unit_id) where event_key=new.calendar_event_key;
 if not found or event_row.ends_at>clock_timestamp() or lower(event_row.title)~'\m(cancelled|canceled)\M' then raise exception 'Select a past, non-canceled event from this unit';end if;
 if exists(select 1 from public.toolbox_historian_archive x where x.unit_id=new.unit_id and x.state<>'trashed' and x.calendar_event_key=any(event_row.keys)) then raise exception 'A history record already references this calendar event';end if;
 return new;
end;$$;
revoke all on function toolbox_private.check_historian_calendar_link() from public,anon,authenticated,service_role;
create trigger check_historian_calendar_link before insert on public.toolbox_historian_archive for each row execute function toolbox_private.check_historian_calendar_link();
