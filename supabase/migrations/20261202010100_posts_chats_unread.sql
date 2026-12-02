-- 101: Independent per-account unread cursors for the closed Posts & Chats pilot.
-- One tiny row per account; no per-message receipts and no public table access.
create table toolbox_private.posts_chat_read_state(
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 post_through bigint not null default 0 check(post_through>=0),
 chat_through bigint not null default 0 check(chat_through>=0),
 primary key(unit_id,profile_id)
);
alter table toolbox_private.posts_chat_read_state enable row level security;
revoke all on toolbox_private.posts_chat_read_state from public,anon,authenticated,service_role;

create function public.get_toolbox_posts_chat_unread(p_unit_id uuid,p_kind text default null,p_through bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); post_cursor bigint:=0; chat_cursor bigint:=0; counts jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if (p_kind is null)<>(p_through is null) or (p_kind is not null and p_kind not in ('post','chat')) then raise exception 'Invalid read cursor';end if;
 if p_kind is not null then
  if not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=p_unit_id and kind=p_kind and id=p_through) then raise exception 'Invalid read cursor';end if;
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
 where unit_id=p_unit_id and kind in ('post','chat') and sender_id is distinct from actor;
 return counts;
end;
$$;
revoke all on function public.get_toolbox_posts_chat_unread(uuid,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_posts_chat_unread(uuid,text,bigint) to authenticated;
