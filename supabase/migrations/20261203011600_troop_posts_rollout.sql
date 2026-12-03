-- 116: Approved-member troop posts, with historical pilot messages isolated.
-- Managed chat membership, two-leader checks and moderator access stay unchanged.
begin;
alter table toolbox_private.posts_chat_entries add column troop_visible boolean not null default false;
alter table toolbox_private.posts_chat_entries add constraint posts_chat_troop_feed_kind check(not troop_visible or kind in ('post','comment'));
create index posts_chat_entries_troop_feed_idx on toolbox_private.posts_chat_entries(unit_id,kind,parent_id,id desc) where troop_visible;
alter table toolbox_private.posts_chat_read_state add column troop_post_through bigint not null default 0;
alter table toolbox_private.posts_chat_read_state add constraint posts_chat_troop_cursor_valid check(troop_post_through>=0);

create function toolbox_private.troop_posts_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid());
$$;
-- Public, signed-in, shared feed capability; frontend visibility is not authorization.
create function public.get_toolbox_communication_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('posts',toolbox_private.troop_posts_access(p_unit_id),'pilot_chat',toolbox_private.posts_chat_access(p_unit_id));
$$;

create or replace function public.list_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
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
create or replace function public.get_toolbox_removed_posts(p_unit_id uuid,p_ids bigint[])
returns bigint[] language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many post identifiers';end if;
 return coalesce((select array_agg(z.post_id) from toolbox_private.post_moderation z join toolbox_private.posts_chat_entries e on e.id=z.post_id and e.unit_id=z.unit_id where z.unit_id=p_unit_id and z.post_id=any(p_ids) and e.troop_visible=false),'{}'::bigint[]);
end;$$;
create function public.list_toolbox_troop_posts(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_kind is null or p_kind not in ('post','comment') or ((p_kind='comment')<>(p_parent_id is not null)) or (p_before is not null and p_after is not null) then raise exception 'Invalid conversation';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and troop_visible=true and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,'mine',coalesce(e.sender_id=auth.uid(),false),
  'comments',case when e.kind='post' then (select count(*) from toolbox_private.posts_chat_entries c where c.unit_id=p_unit_id and c.kind='comment' and c.troop_visible=true and c.parent_id=e.id) else 0 end) order by e.id desc),'[]'::jsonb)
 into result from (
  select * from toolbox_private.posts_chat_entries t
  where t.unit_id=p_unit_id and t.troop_visible=true and t.kind=p_kind and t.parent_id is not distinct from p_parent_id
  and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=t.unit_id and z.post_id=t.id)
  and (p_before is null or t.id<p_before) and (p_after is null or t.id>p_after)
  order by case when p_after is not null then t.id end asc,t.id desc limit 50
 ) e;
 return result;
end;
$$;
create function public.send_toolbox_troop_posts(p_unit_id uuid,p_kind text,p_body text,p_request_id uuid,p_parent_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); author text; entry_id bigint; prior toolbox_private.posts_chat_entries%rowtype; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_kind is null or p_kind not in ('post','comment') or ((p_kind='comment')<>(p_parent_id is not null)) or p_request_id is null then raise exception 'Invalid conversation';end if;
 if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' then raise exception 'Message must contain 1 to 2000 characters and at most 4000 bytes';end if;
 -- Serialize the shared stream, including retries and its conservative storage guard.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and troop_visible=true and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select * into prior from toolbox_private.posts_chat_entries where unit_id=p_unit_id and sender_id=actor and request_id=p_request_id;
 if found then
  if prior.troop_visible<>true or prior.kind<>p_kind or prior.parent_id is distinct from p_parent_id or prior.body<>cleaned then raise exception 'Conflicting message retry';end if;
  return prior.id;
 end if;
 if (select count(*) from toolbox_private.posts_chat_entries where unit_id=p_unit_id)>=10000 then raise exception 'Posts storage limit reached';end if;
 select m.display_name into strict author from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id where ma.profile_id=actor and ma.unit_id=p_unit_id and m.active;
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,parent_id,body,request_id,troop_visible)
 values(p_unit_id,actor,author,p_kind,p_parent_id,cleaned,p_request_id,true) returning id into entry_id;
 return entry_id;
end;
$$;
create function public.get_toolbox_troop_removed_posts(p_unit_id uuid,p_ids bigint[])
returns bigint[] language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many post identifiers';end if;
 return coalesce((select array_agg(z.post_id) from toolbox_private.post_moderation z join toolbox_private.posts_chat_entries e on e.id=z.post_id and e.unit_id=z.unit_id where z.unit_id=p_unit_id and z.post_id=any(p_ids) and e.troop_visible=true),'{}'::bigint[]);
end;$$;

create function public.get_toolbox_troop_post_unread(p_unit_id uuid,p_kind text default null,p_through bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cursor_id bigint:=0; post_count bigint; chat_count bigint:=0; legacy jsonb;
begin
 if not toolbox_private.troop_posts_access(p_unit_id) then raise exception 'Approved member access required';end if;
 if (p_kind is null)<>(p_through is null) or (p_kind is not null and p_kind not in ('post','chat')) then raise exception 'Invalid read cursor';end if;
 if p_kind='chat' and not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Invalid read cursor';end if;
 if p_kind='post' then
  if not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=p_unit_id and kind='post' and troop_visible and id=p_through) then raise exception 'Invalid read cursor';end if;
  insert into toolbox_private.posts_chat_read_state as state(unit_id,profile_id,troop_post_through)
  values(p_unit_id,actor,p_through)
  on conflict(unit_id,profile_id) do update set troop_post_through=greatest(state.troop_post_through,excluded.troop_post_through);
 end if;
 if toolbox_private.posts_chat_access(p_unit_id) then
  if p_kind='chat' then legacy:=public.get_toolbox_posts_chat_unread(p_unit_id,'chat',p_through);
  else legacy:=public.get_toolbox_posts_chat_unread(p_unit_id);end if;
  chat_count:=coalesce((legacy->>'chat')::bigint,0);
 end if;
 select s.troop_post_through into cursor_id from toolbox_private.posts_chat_read_state s where s.unit_id=p_unit_id and s.profile_id=actor;
 select count(*) into post_count from toolbox_private.posts_chat_entries e
 where e.unit_id=p_unit_id and e.kind='post' and e.troop_visible and e.id>coalesce(cursor_id,0)
 and e.sender_id is distinct from actor and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=e.unit_id and z.post_id=e.id);
 return jsonb_build_object('post',post_count,'chat',chat_count);
end;
$$;
revoke all on function toolbox_private.troop_posts_access(uuid),public.get_toolbox_communication_access(uuid),public.list_toolbox_troop_posts(uuid,text,bigint,bigint,bigint),public.send_toolbox_troop_posts(uuid,text,text,uuid,bigint),public.get_toolbox_troop_removed_posts(uuid,bigint[]),public.get_toolbox_troop_post_unread(uuid,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_communication_access(uuid),public.list_toolbox_troop_posts(uuid,text,bigint,bigint,bigint),public.send_toolbox_troop_posts(uuid,text,text,uuid,bigint),public.get_toolbox_troop_removed_posts(uuid,bigint[]),public.get_toolbox_troop_post_unread(uuid,text,bigint) to authenticated;
commit;
