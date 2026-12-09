-- 147: Permanently retire the original adult-only Basecamp Testing Group.
-- Keep all normal managed chat rooms, troop posts, historical private posts,
-- comments, membership records and both post-read cursors.
begin;
lock table toolbox_private.posts_chat_entries in share row exclusive mode;
delete from toolbox_private.posts_chat_entries e using public.units u
where e.unit_id=u.id and u.slug='troop-120' and e.kind='chat' and not e.troop_visible;
update toolbox_private.posts_chat_read_state s set chat_through=0
from public.units u where u.id=s.unit_id and u.slug='troop-120' and s.chat_through<>0;
-- This stream was only authorized for troop-120. Fail and roll back if
-- unexpected legacy chat data remains in another unit; never delete it.
alter table toolbox_private.posts_chat_entries add constraint legacy_testing_chat_retired check(kind<>'chat');

create or replace function public.get_toolbox_communication_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('posts',toolbox_private.troop_posts_access(p_unit_id),'pilot_chat',false);
$$;

create or replace function public.list_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind='chat' then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind is null or p_kind not in ('post','comment','chat') or ((p_kind='comment')<>(p_parent_id is not null)) or (p_before is not null and p_after is not null) then raise exception 'Invalid conversation';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and troop_visible=false and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,'mine',coalesce(e.sender_id=auth.uid(),false),
  'comments',case when e.kind='post' then (select count(*) from toolbox_private.posts_chat_entries c where c.unit_id=p_unit_id and c.kind='comment' and c.troop_visible=false and c.parent_id=e.id) else 0 end) order by e.id desc),'[]'::jsonb)
 into result from (
  select * from toolbox_private.posts_chat_entries t
  where t.unit_id=p_unit_id and t.troop_visible=false and t.kind=p_kind and t.parent_id is not distinct from p_parent_id
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=t.unit_id and z.post_id=t.id)
  and (p_before is null or t.id<p_before) and (p_after is null or t.id>p_after)
  order by case when p_after is not null then t.id end asc,t.id desc limit 50
 ) e;
 return result;
end;
$$;

create or replace function public.send_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_body text,p_request_id uuid,p_parent_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); author text; entry_id bigint; prior toolbox_private.posts_chat_entries%rowtype; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind='chat' then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind is null or p_kind not in ('post','comment','chat') or ((p_kind='comment')<>(p_parent_id is not null)) or p_request_id is null then raise exception 'Invalid conversation';end if;
 if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' then raise exception 'Message must contain 1 to 2000 characters and at most 4000 bytes';end if;
 -- Serialize only this pilot stream, including retries and its conservative storage guard.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and troop_visible=false and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select * into prior from toolbox_private.posts_chat_entries where unit_id=p_unit_id and sender_id=actor and request_id=p_request_id;
 if found then
  if prior.troop_visible<>false or prior.kind<>p_kind or prior.parent_id is distinct from p_parent_id or prior.body<>cleaned then raise exception 'Conflicting message retry';end if;
  return prior.id;
 end if;
 if (select count(*) from toolbox_private.posts_chat_entries where unit_id=p_unit_id)>=10000 then raise exception 'Pilot storage limit reached';end if;
 select m.display_name into strict author from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id where ma.profile_id=actor and ma.unit_id=p_unit_id and m.active;
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,parent_id,body,request_id,troop_visible)
 values(p_unit_id,actor,author,p_kind,p_parent_id,cleaned,p_request_id,false) returning id into entry_id;
 return entry_id;
end;
$$;

create or replace function public.get_toolbox_posts_chat_unread(p_unit_id uuid,p_kind text default null,p_through bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); post_cursor bigint:=0; chat_cursor bigint:=0; counts jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if (p_kind is null)<>(p_through is null) or (p_kind is not null and p_kind not in ('post','chat')) then raise exception 'Invalid read cursor';end if;
 -- Cached clients may acknowledge a deleted test message. Treat this as a no-op.
 if p_kind='chat' and p_through>0 then p_kind:=null;p_through:=null;end if;
 if p_kind is not null then
  if not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=p_unit_id and troop_visible=false and kind=p_kind and id=p_through) then raise exception 'Invalid read cursor';end if;
  insert into toolbox_private.posts_chat_read_state as state(unit_id,profile_id,post_through,chat_through)
  values(p_unit_id,actor,case when p_kind='post' then p_through else 0 end,case when p_kind='chat' then p_through else 0 end)
  on conflict(unit_id,profile_id) do update set post_through=greatest(state.post_through,excluded.post_through),chat_through=greatest(state.chat_through,excluded.chat_through);
 end if;
 select coalesce(s.post_through,0),coalesce(s.chat_through,0) into post_cursor,chat_cursor
 from toolbox_private.posts_chat_read_state s where s.unit_id=p_unit_id and s.profile_id=actor;
 select jsonb_build_object(
  'post',count(*) filter(where kind='post' and id>coalesce(post_cursor,0)),
  'chat',count(*) filter(where kind='chat' and id>coalesce(chat_cursor,0)))
 into counts from toolbox_private.posts_chat_entries
 where unit_id=p_unit_id and troop_visible=false and kind in ('post','chat') and sender_id is distinct from actor
 and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=posts_chat_entries.id);
 return counts;
end;
$$;
commit;
