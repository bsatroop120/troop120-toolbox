-- 100: Closed adult-account pilot; text-only posts, comments and one shared group chat.
-- No media, direct messages, publication to the troop, or public table access.
create table toolbox_private.posts_chat_entries(
 id bigint generated always as identity primary key,
 unit_id uuid not null references public.units(id) on delete restrict,
 sender_id uuid references public.profiles(id) on delete set null,
 sender_name text not null,
 kind text not null check(kind in ('post','comment','chat')),
 parent_id bigint references toolbox_private.posts_chat_entries(id) on delete restrict,
 body text not null check(char_length(btrim(body)) between 1 and 2000 and octet_length(body)<=4000 and body ~ '[^[:space:]]'),
 request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 check((kind='comment')=(parent_id is not null)),
 unique(unit_id,sender_id,request_id)
);
create index posts_chat_entries_stream_idx on toolbox_private.posts_chat_entries(unit_id,kind,parent_id,id desc);
alter table toolbox_private.posts_chat_entries enable row level security;
revoke all on toolbox_private.posts_chat_entries from public,anon,authenticated,service_role;
revoke all on sequence toolbox_private.posts_chat_entries_id_seq from public,anon,authenticated,service_role;

create function toolbox_private.posts_chat_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from auth.users a
  join public.member_accounts ma on ma.profile_id=a.id and ma.unit_id=p_unit_id
  join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join public.units u on u.id=ma.unit_id
  where a.id=auth.uid() and a.email_confirmed_at is not null
  and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(lower(btrim(a.email)),'UTF8')),'hex') in (
   'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095',
   'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383',
   '2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782'
  )
  and u.slug='troop-120' and m.active and m.member_type='adult'
  and exists(select 1 from public.user_roles r where r.unit_id=ma.unit_id and r.profile_id=a.id and r.role_code in ('admin','leader','parent'))
 );
$$;
create function public.list_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind is null or p_kind not in ('post','comment','chat') or ((p_kind='comment')<>(p_parent_id is not null)) or (p_before is not null and p_after is not null) then raise exception 'Invalid conversation';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post') then raise exception 'Invalid conversation';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,'mine',coalesce(e.sender_id=auth.uid(),false),
  'comments',case when e.kind='post' then (select count(*) from toolbox_private.posts_chat_entries c where c.unit_id=p_unit_id and c.kind='comment' and c.parent_id=e.id) else 0 end) order by e.id desc),'[]'::jsonb)
 into result from (
  select * from toolbox_private.posts_chat_entries t
  where t.unit_id=p_unit_id and t.kind=p_kind and t.parent_id is not distinct from p_parent_id
  and (p_before is null or t.id<p_before) and (p_after is null or t.id>p_after)
  order by case when p_after is not null then t.id end asc,t.id desc limit 50
 ) e;
 return result;
end;
$$;
create function public.send_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_body text,p_request_id uuid,p_parent_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); author text; entry_id bigint; prior toolbox_private.posts_chat_entries%rowtype; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind is null or p_kind not in ('post','comment','chat') or ((p_kind='comment')<>(p_parent_id is not null)) or p_request_id is null then raise exception 'Invalid conversation';end if;
 if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' then raise exception 'Message must contain 1 to 2000 characters and at most 4000 bytes';end if;
 -- Serialize only this pilot stream, including retries and its conservative storage guard.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post') then raise exception 'Invalid conversation';end if;
 select * into prior from toolbox_private.posts_chat_entries where unit_id=p_unit_id and sender_id=actor and request_id=p_request_id;
 if found then
  if prior.kind<>p_kind or prior.parent_id is distinct from p_parent_id or prior.body<>cleaned then raise exception 'Conflicting message retry';end if;
  return prior.id;
 end if;
 if (select count(*) from toolbox_private.posts_chat_entries where unit_id=p_unit_id)>=10000 then raise exception 'Pilot storage limit reached';end if;
 select m.display_name into strict author from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id where ma.profile_id=actor and ma.unit_id=p_unit_id and m.active;
 insert into toolbox_private.posts_chat_entries(unit_id,sender_id,sender_name,kind,parent_id,body,request_id)
 values(p_unit_id,actor,author,p_kind,p_parent_id,cleaned,p_request_id) returning id into entry_id;
 return entry_id;
end;
$$;
revoke all on function toolbox_private.posts_chat_access(uuid) from public,anon,authenticated,service_role;
revoke all on function public.list_toolbox_posts_chat(uuid,text,bigint,bigint,bigint),public.send_toolbox_posts_chat(uuid,text,text,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_posts_chat(uuid,text,bigint,bigint,bigint),public.send_toolbox_posts_chat(uuid,text,text,uuid,bigint) to authenticated;
