-- 148: Author/administrator actions on individual troop posts and room messages.
-- Author identity is always auth.uid(); clients cannot grant themselves ownership.
-- Original text stays in a private revision record, never in public audit details.
alter table toolbox_private.posts_chat_entries add column version integer not null default 1;
alter table toolbox_private.posts_chat_entries add column edited_at timestamptz;
alter table toolbox_private.posts_chat_entries add constraint posts_chat_entry_version_valid check(version>0);
alter table toolbox_private.chat_room_messages add column version integer not null default 1;
alter table toolbox_private.chat_room_messages add column edited_at timestamptz;
alter table toolbox_private.chat_room_messages add constraint chat_message_version_valid check(version>0);

create table toolbox_private.communication_entry_revisions(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 entry_kind text not null check(entry_kind in ('post','comment','room')),
 entry_id bigint not null,
 room_id uuid,
 action text not null check(action in ('edit','delete')),
 actor_id uuid not null,
 sender_id uuid,
 request_id uuid not null,
 previous_body text not null,
 previous_version integer not null check(previous_version>0),
 changed_at timestamptz not null default clock_timestamp(),
 foreign key(unit_id,room_id) references toolbox_private.chat_rooms(unit_id,id) on delete cascade,
 check((entry_kind='room')=(room_id is not null))
);
create index communication_entry_revisions_entry_idx on toolbox_private.communication_entry_revisions(unit_id,entry_kind,entry_id,changed_at);
create index communication_entry_revisions_deleted_request_idx on toolbox_private.communication_entry_revisions(unit_id,room_id,sender_id,request_id) where entry_kind='room' and action='delete';
alter table toolbox_private.communication_entry_revisions enable row level security;
revoke all on toolbox_private.communication_entry_revisions from public,anon,authenticated,service_role;

-- Reconcile already loaded IDs, including older pages, without reopening hidden
-- posts or granting access to a room's history from before a member joined.
-- Omitted IDs are unavailable/deleted; no data about those records is returned.
create function public.sync_toolbox_troop_posts(p_unit_id uuid,p_ids bigint[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare is_admin boolean;
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many post identifiers';end if;
 is_admin:=toolbox_private.chat_admin(p_unit_id);
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,
  'kind',e.kind,'parent_id',e.parent_id,'mine',coalesce(e.sender_id=auth.uid(),false),
  'can_manage',is_admin or coalesce(e.sender_id=auth.uid(),false),'version',e.version,'edited_at',e.edited_at,
  'comments',case when e.kind='post' then (
   select count(*) from toolbox_private.posts_chat_entries c
   where c.unit_id=p_unit_id and c.kind='comment' and c.troop_visible and c.parent_id=e.id
   and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=c.unit_id and z.post_id=c.id)
  ) else 0 end) order by e.id desc)
 from toolbox_private.posts_chat_entries e
 where e.unit_id=p_unit_id and e.troop_visible and e.kind in ('post','comment') and e.id=any(p_ids)
 and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id)
 and (e.parent_id is null or exists(
  select 1 from toolbox_private.posts_chat_entries p
  where p.unit_id=e.unit_id and p.id=e.parent_id and p.troop_visible and p.kind='post'
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p.unit_id and z.post_id=p.id)
 ))),'[]'::jsonb);
end;$$;

create or replace function public.list_toolbox_troop_posts(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ids bigint[];
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_kind is null or p_kind not in ('post','comment') or ((p_kind='comment')<>(p_parent_id is not null)) or (p_before is not null and p_after is not null) then raise exception 'Invalid conversation';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and troop_visible=true and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select array_agg(e.id) into ids from (
  select t.id from toolbox_private.posts_chat_entries t
  where t.unit_id=p_unit_id and t.troop_visible=true and t.kind=p_kind and t.parent_id is not distinct from p_parent_id
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=t.unit_id and z.post_id=t.id)
  and (p_before is null or t.id<p_before) and (p_after is null or t.id>p_after)
  order by case when p_after is not null then t.id end asc,t.id desc limit 50
 ) e;
 return public.sync_toolbox_troop_posts(p_unit_id,ids);
end;$$;

create function public.sync_toolbox_chat_messages(p_unit_id uuid,p_room_id uuid,p_ids bigint[],p_review boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare joined timestamptz; is_admin boolean;
begin
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many message identifiers';end if;
 is_admin:=toolbox_private.chat_admin(p_unit_id);
 if p_review is true then
  if not is_admin then raise exception 'Administrator access required';end if;
  if not exists(select 1 from toolbox_private.chat_rooms where unit_id=p_unit_id and id=p_room_id) then raise exception 'Room unavailable';end if;
  joined:='-infinity'::timestamptz;
 else
  select m.joined_at into joined from toolbox_private.chat_room_members m
  join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
  where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=auth.uid();
  if not found or not toolbox_private.chat_room_safe(p_unit_id,p_room_id) then raise exception 'Room unavailable or supervision requirement not met';end if;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',q.id,'name',q.sender_name,'body',q.body,'created_at',q.created_at,'mine',coalesce(q.sender_id=auth.uid(),false),
  'can_manage',is_admin or coalesce(q.sender_id=auth.uid(),false),'version',q.version,'edited_at',q.edited_at) order by q.id desc)
 from toolbox_private.chat_room_messages q
 where q.unit_id=p_unit_id and q.room_id=p_room_id and q.created_at>=joined and q.id=any(p_ids)),'[]'::jsonb);
end;$$;

create or replace function public.read_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_before bigint default null,p_review boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare joined timestamptz; members jsonb; ids bigint[]; result jsonb;
begin
 if p_review is true then
  if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
  if not exists(select 1 from toolbox_private.chat_rooms where unit_id=p_unit_id and id=p_room_id) then raise exception 'Room unavailable';end if;
  joined:='-infinity'::timestamptz;
 else
  select m.joined_at into joined from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=auth.uid();
  if not found or not toolbox_private.chat_room_safe(p_unit_id,p_room_id) then raise exception 'Room unavailable or supervision requirement not met';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',a.name,'supervisor',a.staff and coalesce(m.verified_until>=(now() at time zone 'America/New_York')::date,false)) order by a.name),'[]'::jsonb)
 into members from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id;
 select array_agg(q.id) into ids from (select id from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and created_at>=joined and (p_before is null or id<p_before) order by id desc limit 50) q;
 result:=public.sync_toolbox_chat_messages(p_unit_id,p_room_id,ids,p_review);
 return jsonb_build_object('messages',result,'members',members,'review',p_review is true);
end;$$;

create function toolbox_private.change_toolbox_post(p_unit_id uuid,p_post_id bigint,p_expected_version integer,p_action text,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare entry toolbox_private.posts_chat_entries%rowtype; actor uuid:=auth.uid(); is_admin boolean; revision_id uuid; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 -- The unit lock serializes account/role changes; the stream lock matches sends
 -- and moderation so a deleted parent cannot gain a new comment concurrently.
 perform 1 from public.units where id=p_unit_id for no key update;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 select * into entry from toolbox_private.posts_chat_entries
 where unit_id=p_unit_id and id=p_post_id and troop_visible and kind in ('post','comment') for update;
 is_admin:=toolbox_private.chat_admin(p_unit_id);
 if entry.id is null or not (is_admin or coalesce(entry.sender_id=actor,false)) then raise exception 'Only the author or an administrator can change this post';end if;
 if exists(select 1 from toolbox_private.post_moderation where unit_id=p_unit_id and post_id=entry.id)
 or (entry.parent_id is not null and exists(select 1 from toolbox_private.post_moderation where unit_id=p_unit_id and post_id=entry.parent_id)) then raise exception 'Post removed; refresh before continuing';end if;
 if p_expected_version is null or entry.version<>p_expected_version then raise exception 'Post changed; refresh before continuing';end if;
 if p_action is null or p_action not in ('edit','delete') then raise exception 'Invalid post action';end if;
 if p_action='edit' and (cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]') then raise exception 'Message must contain 1 to 2000 characters and at most 4000 bytes';end if;
 if p_action='edit' and entry.body=cleaned then return public.sync_toolbox_troop_posts(p_unit_id,array[entry.id])->0;end if;
 insert into toolbox_private.communication_entry_revisions(unit_id,entry_kind,entry_id,action,actor_id,sender_id,request_id,previous_body,previous_version)
 values(p_unit_id,entry.kind,entry.id,p_action,actor,entry.sender_id,entry.request_id,entry.body,entry.version) returning id into revision_id;
 if p_action='edit' then
  update toolbox_private.posts_chat_entries set body=cleaned,version=version+1,edited_at=clock_timestamp() where unit_id=p_unit_id and id=entry.id;
 else
  insert into toolbox_private.post_moderation(unit_id,post_id,removed_by,reason)
  values(p_unit_id,entry.id,actor,case when entry.sender_id=actor then 'Deleted by author' else 'Deleted by administrator' end);
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,actor,case when p_action='edit' then 'communication.post_edited' else 'communication.post_deleted' end,'communication_entry_revision',revision_id,jsonb_build_object('entry_id',entry.id,'entry_kind',entry.kind,'previous_version',entry.version));
 if p_action='delete' then return 'true'::jsonb;end if;
 return public.sync_toolbox_troop_posts(p_unit_id,array[entry.id])->0;
end;$$;

create function public.edit_toolbox_post(p_unit_id uuid,p_post_id bigint,p_expected_version integer,p_body text)
returns jsonb language sql security definer set search_path='' as $$
 select toolbox_private.change_toolbox_post(p_unit_id,p_post_id,p_expected_version,'edit',p_body);
$$;
create function public.delete_toolbox_post(p_unit_id uuid,p_post_id bigint,p_expected_version integer)
returns boolean language sql security definer set search_path='' as $$
 select toolbox_private.change_toolbox_post(p_unit_id,p_post_id,p_expected_version,'delete',null)='true'::jsonb;
$$;

create function toolbox_private.change_toolbox_chat_message(p_unit_id uuid,p_room_id uuid,p_message_id bigint,p_expected_version integer,p_action text,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare entry toolbox_private.chat_room_messages%rowtype; actor uuid:=auth.uid(); is_admin boolean; revision_id uuid; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 -- Matches room sends, roster changes and room deletion.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 select * into entry from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and id=p_message_id for update;
 is_admin:=toolbox_private.chat_admin(p_unit_id);
 if entry.id is null or not (is_admin or coalesce(entry.sender_id=actor,false)) then raise exception 'Only the author or an administrator can change this message';end if;
 if not is_admin and (not toolbox_private.chat_room_safe(p_unit_id,p_room_id) or not exists(
  select 1 from toolbox_private.chat_room_members m
  join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
  where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=actor and entry.created_at>=m.joined_at
 )) then raise exception 'Room unavailable or supervision requirement not met';end if;
 if p_expected_version is null or entry.version<>p_expected_version then raise exception 'Message changed; refresh before continuing';end if;
 if p_action is null or p_action not in ('edit','delete') then raise exception 'Invalid message action';end if;
 if p_action='edit' and (cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]') then raise exception 'Message must contain 1 to 2000 characters and at most 4000 bytes';end if;
 if p_action='edit' and entry.body=cleaned then return public.sync_toolbox_chat_messages(p_unit_id,p_room_id,array[entry.id],is_admin)->0;end if;
 insert into toolbox_private.communication_entry_revisions(unit_id,entry_kind,entry_id,room_id,action,actor_id,sender_id,request_id,previous_body,previous_version)
 values(p_unit_id,'room',entry.id,p_room_id,p_action,actor,entry.sender_id,entry.request_id,entry.body,entry.version) returning id into revision_id;
 if p_action='edit' then
  update toolbox_private.chat_room_messages set body=cleaned,version=version+1,edited_at=clock_timestamp() where unit_id=p_unit_id and room_id=p_room_id and id=entry.id;
 else
  delete from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and id=entry.id;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,actor,case when p_action='edit' then 'communication.message_edited' else 'communication.message_deleted' end,'communication_entry_revision',revision_id,jsonb_build_object('entry_id',entry.id,'room_id',p_room_id,'previous_version',entry.version));
 if p_action='delete' then return 'true'::jsonb;end if;
 return public.sync_toolbox_chat_messages(p_unit_id,p_room_id,array[entry.id],is_admin)->0;
end;$$;

create function public.edit_toolbox_chat_message(p_unit_id uuid,p_room_id uuid,p_message_id bigint,p_expected_version integer,p_body text)
returns jsonb language sql security definer set search_path='' as $$
 select toolbox_private.change_toolbox_chat_message(p_unit_id,p_room_id,p_message_id,p_expected_version,'edit',p_body);
$$;
create function public.delete_toolbox_chat_message(p_unit_id uuid,p_room_id uuid,p_message_id bigint,p_expected_version integer)
returns boolean language sql security definer set search_path='' as $$
 select toolbox_private.change_toolbox_chat_message(p_unit_id,p_room_id,p_message_id,p_expected_version,'delete',null)='true'::jsonb;
$$;

-- A delayed retry of the original send must not recreate a deleted message.
-- The private deletion record preserves idempotency until its room is removed.
create or replace function public.send_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_body text,p_request_id uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); author text; prior toolbox_private.chat_room_messages%rowtype; result bigint; cleaned text:=btrim(p_body);
begin
 if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' or p_request_id is null then raise exception 'Invalid message';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 select a.name into author from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=actor;
 if not found or not toolbox_private.chat_room_safe(p_unit_id,p_room_id) then raise exception 'Room unavailable or supervision requirement not met';end if;
 if exists(select 1 from toolbox_private.communication_entry_revisions
  where unit_id=p_unit_id and room_id=p_room_id and entry_kind='room' and action='delete' and sender_id=actor and request_id=p_request_id)
 then raise exception 'Message was deleted; do not retry this send';end if;
 select * into prior from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and sender_id=actor and request_id=p_request_id;
 if found then if prior.body<>cleaned then raise exception 'Conflicting message retry';end if;return prior.id;end if;
 if (select count(*) from toolbox_private.chat_room_messages where unit_id=p_unit_id)>=20000 then raise exception 'Chat storage limit reached; contact administrator';end if;
 insert into toolbox_private.chat_room_messages(unit_id,room_id,sender_id,sender_name,body,request_id) values(p_unit_id,p_room_id,actor,author,cleaned,p_request_id) returning id into result;
 return result;
end;$$;

-- Edits/deletions reuse the existing opaque per-recipient realtime signal.
-- A deleted room message uses OLD solely to find current eligible recipients.
create or replace function toolbox_private.signal_communication_change()
returns trigger language plpgsql security definer set search_path='' as $$
declare recipients uuid[]; is_troop_post boolean; entry record;
begin
 if tg_op='DELETE' then entry:=old;else entry:=new;end if;
 case tg_table_name
  when 'chat_room_messages' then
   if not toolbox_private.chat_room_safe(entry.unit_id,entry.room_id) then return null;end if;
   select array_agg(a.profile_id) into recipients
   from toolbox_private.chat_room_members m
   join toolbox_private.chat_eligible_accounts(entry.unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
   where m.unit_id=entry.unit_id and m.room_id=entry.room_id and entry.created_at>=m.joined_at;
  when 'chat_room_members' then
   if new.read_through<=old.read_through then return null;end if;
   recipients:=array[new.profile_id];
  when 'posts_chat_read_state' then
   if tg_op='UPDATE' and (new.post_through,new.chat_through,new.troop_post_through) is not distinct from (old.post_through,old.chat_through,old.troop_post_through) then return null;end if;
   recipients:=array[new.profile_id];
  else
   if tg_table_name='post_moderation' then
    select p.troop_visible into is_troop_post from toolbox_private.posts_chat_entries p where p.unit_id=entry.unit_id and p.id=entry.post_id;
   else
    is_troop_post:=entry.troop_visible;
   end if;
   select array_agg(a.profile_id) into recipients from toolbox_private.chat_eligible_accounts(entry.unit_id) a
   where is_troop_post or toolbox_private.posts_chat_actor_allowed(entry.unit_id,a.profile_id);
 end case;
 insert into public.toolbox_communication_signal as signal(unit_id,profile_id)
 select distinct entry.unit_id,p from unnest(recipients) p order by p
 on conflict(unit_id,profile_id) do update set revision=signal.revision+1;
 return null;
end;$$;
drop trigger communication_room_message_signal on toolbox_private.chat_room_messages;
create trigger communication_room_message_signal after insert or update or delete on toolbox_private.chat_room_messages
 for each row execute function toolbox_private.signal_communication_change();
drop trigger communication_post_signal on toolbox_private.posts_chat_entries;
create trigger communication_post_signal after insert or update of body on toolbox_private.posts_chat_entries
 for each row execute function toolbox_private.signal_communication_change();

revoke all on function toolbox_private.change_toolbox_post(uuid,bigint,integer,text,text),toolbox_private.change_toolbox_chat_message(uuid,uuid,bigint,integer,text,text) from public,anon,authenticated,service_role;
revoke all on function public.sync_toolbox_troop_posts(uuid,bigint[]),public.sync_toolbox_chat_messages(uuid,uuid,bigint[],boolean),public.edit_toolbox_post(uuid,bigint,integer,text),public.delete_toolbox_post(uuid,bigint,integer),public.edit_toolbox_chat_message(uuid,uuid,bigint,integer,text),public.delete_toolbox_chat_message(uuid,uuid,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.sync_toolbox_troop_posts(uuid,bigint[]),public.sync_toolbox_chat_messages(uuid,uuid,bigint[],boolean),public.edit_toolbox_post(uuid,bigint,integer,text),public.delete_toolbox_post(uuid,bigint,integer),public.edit_toolbox_chat_message(uuid,uuid,bigint,integer,text),public.delete_toolbox_chat_message(uuid,uuid,bigint,integer) to authenticated;
