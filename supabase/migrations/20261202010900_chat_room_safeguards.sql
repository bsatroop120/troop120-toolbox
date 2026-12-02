-- 109: Administrator-managed, supervised text-only rooms and non-destructive post moderation.
begin;
create table toolbox_private.post_moderation(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 post_id bigint not null references toolbox_private.posts_chat_entries(id) on delete restrict,
 removed_by uuid not null,
 removed_at timestamptz not null default clock_timestamp(),
 reason text not null check(char_length(btrim(reason)) between 1 and 500),
 unique(unit_id,post_id)
);
create table toolbox_private.chat_rooms(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 name text not null check(char_length(btrim(name)) between 1 and 100),
 active boolean not null default true,
 female_required boolean not null default true,
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 unique(unit_id,id)
);
create table toolbox_private.chat_room_members(
 unit_id uuid not null,
 room_id uuid not null,
 member_id uuid not null,
 profile_id uuid not null,
 joined_at timestamptz not null default clock_timestamp(),
 verified_until date,
 female_supervisor boolean not null default false,
 verified_by uuid,
 primary key(unit_id,room_id,member_id),
 unique(unit_id,room_id,profile_id),
 foreign key(unit_id,room_id) references toolbox_private.chat_rooms(unit_id,id) on delete cascade,
 foreign key(unit_id,member_id) references public.members(unit_id,id) on delete cascade,
 check(not female_supervisor or verified_until is not null)
);
create table toolbox_private.chat_room_messages(
 id bigint generated always as identity primary key,
 unit_id uuid not null,
 room_id uuid not null,
 sender_id uuid,
 sender_name text not null,
 body text not null check(char_length(btrim(body)) between 1 and 2000 and octet_length(body)<=4000 and body ~ '[^[:space:]]'),
 request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 foreign key(unit_id,room_id) references toolbox_private.chat_rooms(unit_id,id) on delete restrict,
 unique(unit_id,room_id,sender_id,request_id)
);
create index chat_room_messages_room_idx on toolbox_private.chat_room_messages(unit_id,room_id,id desc);
create index chat_room_members_actor_idx on toolbox_private.chat_room_members(unit_id,profile_id);
alter table toolbox_private.post_moderation enable row level security;
alter table toolbox_private.chat_rooms enable row level security;
alter table toolbox_private.chat_room_members enable row level security;
alter table toolbox_private.chat_room_messages enable row level security;
revoke all on toolbox_private.post_moderation,toolbox_private.chat_rooms,toolbox_private.chat_room_members,toolbox_private.chat_room_messages from public,anon,authenticated,service_role;
revoke all on sequence toolbox_private.chat_room_messages_id_seq from public,anon,authenticated,service_role;

-- A qualified participant must retain exactly the approved member/account link.
create function toolbox_private.chat_eligible_accounts(p_unit_id uuid)
returns table(member_id uuid,profile_id uuid,name text,member_type text,staff boolean)
language sql stable security definer set search_path='' as $$
 select m.id,ma.profile_id,m.display_name,m.member_type,
 (m.member_type='adult' and exists(select 1 from public.user_roles r where r.unit_id=m.unit_id and r.profile_id=ma.profile_id and r.role_code in ('admin','leader')))
 from public.members m join public.member_accounts ma on ma.unit_id=m.unit_id and ma.member_id=m.id
 join auth.users a on a.id=ma.profile_id and a.email_confirmed_at is not null
 join public.units u on u.id=m.unit_id and u.slug='troop-120'
 where m.unit_id=p_unit_id and m.active and exists(select 1 from public.user_roles r where r.unit_id=m.unit_id and r.profile_id=ma.profile_id and r.role_code in ('admin','leader','parent','scout'));
$$;
create function toolbox_private.chat_admin(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.has_staff_access(p_unit_id,true) and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid() and a.staff);
$$;
create function toolbox_private.chat_room_safe(p_unit_id uuid,p_room_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select r.active and (select count(distinct a.member_id)>=2 and (not r.female_required or coalesce(bool_or(m.female_supervisor),false))
 from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
 where m.unit_id=p_unit_id and m.room_id=r.id and a.staff and m.verified_until>=(now() at time zone 'America/New_York')::date)
 from toolbox_private.chat_rooms r where r.unit_id=p_unit_id and r.id=p_room_id),false);
$$;
create function public.list_toolbox_chat_rooms(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid()) then raise exception 'Approved member access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'available',toolbox_private.chat_room_safe(p_unit_id,r.id)) order by lower(r.name),r.id)
 from toolbox_private.chat_rooms r join toolbox_private.chat_room_members m on m.unit_id=r.unit_id and m.room_id=r.id
 join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
 where r.unit_id=p_unit_id and r.active and a.profile_id=auth.uid()),'[]'::jsonb);
end;$$;
create function public.get_toolbox_chat_admin(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 return jsonb_build_object('accounts',coalesce((select jsonb_agg(to_jsonb(a) order by lower(a.name),a.member_id,a.profile_id) from toolbox_private.chat_eligible_accounts(p_unit_id) a),'[]'::jsonb),
 'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'active',r.active,'female_required',r.female_required,'version',r.version,'available',toolbox_private.chat_room_safe(p_unit_id,r.id),
 'members',coalesce((select jsonb_agg(jsonb_build_object('member_id',m.member_id,'profile_id',m.profile_id,'name',coalesce(p.display_name,'Former member'),'verified_until',m.verified_until,'female_supervisor',m.female_supervisor) order by p.display_name,m.member_id)
 from toolbox_private.chat_room_members m left join public.members p on p.unit_id=m.unit_id and p.id=m.member_id where m.unit_id=p_unit_id and m.room_id=r.id),'[]'::jsonb)) order by r.active desc,lower(r.name),r.id) from toolbox_private.chat_rooms r where r.unit_id=p_unit_id),'[]'::jsonb));
end;$$;
create function public.save_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_expected_version integer,p_name text,p_active boolean,p_female_required boolean,p_members jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid:=p_room_id; item jsonb; mid uuid; aid uuid; expiry date; female boolean; a record; old toolbox_private.chat_rooms%rowtype; today date:=(now() at time zone 'America/New_York')::date; n int:=0; f boolean:=false;
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 100 or p_active is null or p_female_required is null or p_expected_version is null or p_expected_version<0 or p_members is null or jsonb_typeof(p_members)<>'array' or jsonb_array_length(p_members)>150 then raise exception 'Invalid room settings';end if;
 if rid is null then
  if p_expected_version<>0 or (select count(*) from toolbox_private.chat_rooms where unit_id=p_unit_id)>=100 then raise exception 'Room limit or invalid version';end if;
 else
  select * into old from toolbox_private.chat_rooms where unit_id=p_unit_id and id=rid;
  if not found or old.version<>p_expected_version then raise exception 'Room changed; refresh before saving';end if;
 end if;
 -- Validate the entire replacement roster before changing the room.
 if exists(select 1 from jsonb_array_elements(p_members) x where jsonb_typeof(x)<>'object' or not (x ?& array['member_id','profile_id','verified_until','female_supervisor']) or x-array['member_id','profile_id','verified_until','female_supervisor']<>'{}'::jsonb or jsonb_typeof(x->'female_supervisor')<>'boolean') then raise exception 'Invalid room member';end if;
 if (select count(distinct x->>'member_id') from jsonb_array_elements(p_members) x)<>jsonb_array_length(p_members) or (select count(distinct x->>'profile_id') from jsonb_array_elements(p_members) x)<>jsonb_array_length(p_members) then raise exception 'Duplicate room member';end if;
 for item in select * from jsonb_array_elements(p_members) loop
  mid:=(item->>'member_id')::uuid;aid:=(item->>'profile_id')::uuid;expiry:=(item->>'verified_until')::date;female:=(item->>'female_supervisor')::boolean;
  select * into a from toolbox_private.chat_eligible_accounts(p_unit_id) x where x.member_id=mid and x.profile_id=aid;
  if not found then raise exception 'Every room participant must have an active approved account';end if;
  if expiry is not null then
   if not a.staff or expiry<today or expiry>today+365 then raise exception 'Verify current registered adult leadership, age 21+ and training (expiry within one year)';end if;
   n:=n+1;f:=f or female;
  elsif female then raise exception 'Female supervisor must be verified';end if;
 end loop;
 if p_active and (n<2 or (p_female_required and not f)) then raise exception 'Room requires two verified 21+ registered leaders and a verified female leader when required';end if;
 if rid is null then
  insert into toolbox_private.chat_rooms(unit_id,name,active,female_required) values(p_unit_id,btrim(p_name),p_active,p_female_required) returning id into rid;
 else
  update toolbox_private.chat_rooms set name=btrim(p_name),active=p_active,female_required=p_female_required,version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=rid;
 end if;
 delete from toolbox_private.chat_room_members m where m.unit_id=p_unit_id and m.room_id=rid and not exists(select 1 from jsonb_array_elements(p_members) x where (x->>'member_id')::uuid=m.member_id and (x->>'profile_id')::uuid=m.profile_id);
 for item in select * from jsonb_array_elements(p_members) loop
  insert into toolbox_private.chat_room_members(unit_id,room_id,member_id,profile_id,verified_until,female_supervisor,verified_by)
  values(p_unit_id,rid,(item->>'member_id')::uuid,(item->>'profile_id')::uuid,(item->>'verified_until')::date,(item->>'female_supervisor')::boolean,auth.uid())
  on conflict(unit_id,room_id,member_id) do update set verified_until=excluded.verified_until,female_supervisor=excluded.female_supervisor,verified_by=excluded.verified_by;
 end loop;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'chat_room.saved','chat_room',rid);
 return rid;
end;$$;
create function public.pause_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 update toolbox_private.chat_rooms set active=false,version=version+1,updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_room_id and version=p_expected_version;
 if not found then raise exception 'Room changed; refresh before saving';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'chat_room.paused','chat_room',p_room_id);
 return true;
end;$$;
create function public.read_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_before bigint default null,p_review boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare joined timestamptz; members jsonb; result jsonb;
begin
 if p_review is true then
  if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
  if not exists(select 1 from toolbox_private.chat_rooms where unit_id=p_unit_id and id=p_room_id) then raise exception 'Room unavailable';end if;
  joined:='-infinity'::timestamptz;
 else
  select m.joined_at into joined from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=auth.uid();
  if not found or not toolbox_private.chat_room_safe(p_unit_id,p_room_id) then raise exception 'Room unavailable or supervision requirement not met';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',a.name,'supervisor',a.staff and coalesce(m.verified_until>=(now() at time zone 'America/New_York')::date,false)) order by a.name),'[]'::jsonb) into members from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.sender_name,'body',q.body,'created_at',q.created_at,'mine',coalesce(q.sender_id=auth.uid(),false)) order by q.id desc),'[]'::jsonb) into result from (select * from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and created_at>=joined and (p_before is null or id<p_before) order by id desc limit 50) q;
 return jsonb_build_object('messages',result,'members',members,'review',p_review is true);
end;$$;
create function public.send_toolbox_chat_room(p_unit_id uuid,p_room_id uuid,p_body text,p_request_id uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); author text; prior toolbox_private.chat_room_messages%rowtype; result bigint; cleaned text:=btrim(p_body);
begin
 if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' or p_request_id is null then raise exception 'Invalid message';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 select a.name into author from toolbox_private.chat_room_members m join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id where m.unit_id=p_unit_id and m.room_id=p_room_id and a.profile_id=actor;
 if not found or not toolbox_private.chat_room_safe(p_unit_id,p_room_id) then raise exception 'Room unavailable or supervision requirement not met';end if;
 select * into prior from toolbox_private.chat_room_messages where unit_id=p_unit_id and room_id=p_room_id and sender_id=actor and request_id=p_request_id;
 if found then if prior.body<>cleaned then raise exception 'Conflicting message retry';end if;return prior.id;end if;
 if (select count(*) from toolbox_private.chat_room_messages where unit_id=p_unit_id)>=20000 then raise exception 'Chat storage limit reached; contact administrator';end if;
 insert into toolbox_private.chat_room_messages(unit_id,room_id,sender_id,sender_name,body,request_id) values(p_unit_id,p_room_id,actor,author,cleaned,p_request_id) returning id into result;
 return result;
end;$$;
-- Post removal is a moderation action, not destruction of a potential safeguarding record.
create function public.list_toolbox_post_moderation(p_unit_id uuid,p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.sender_name,'body',p.body,'created_at',p.created_at,'removed_at',z.removed_at,'reason',z.reason) order by p.id desc)
 from (select * from toolbox_private.posts_chat_entries where unit_id=p_unit_id and kind='post' and (p_before is null or id<p_before) order by id desc limit 50) p left join toolbox_private.post_moderation z on z.unit_id=p.unit_id and z.post_id=p.id),'[]'::jsonb);
end;$$;
create function public.remove_toolbox_post(p_unit_id uuid,p_post_id bigint,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform pg_advisory_xact_lock(hashtextextended('toolbox-posts-chat:'||p_unit_id::text,0));
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 or not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=p_unit_id and id=p_post_id and kind='post') then raise exception 'Invalid post removal';end if;
 insert into toolbox_private.post_moderation(unit_id,post_id,removed_by,reason) values(p_unit_id,p_post_id,auth.uid(),btrim(p_reason)) on conflict(unit_id,post_id) do nothing returning id into rid;
 if rid is not null then insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'post.removed','post_moderation',rid);end if;
 return true;
end;$$;
create function public.get_toolbox_removed_posts(p_unit_id uuid,p_ids bigint[])
returns bigint[] language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if coalesce(cardinality(p_ids),0)>1000 then raise exception 'Too many post identifiers';end if;
 return coalesce((select array_agg(post_id) from toolbox_private.post_moderation where unit_id=p_unit_id and post_id=any(p_ids)),'{}'::bigint[]);
end;$$;
create or replace function public.list_toolbox_posts_chat(p_unit_id uuid,p_kind text,p_parent_id bigint default null,p_before bigint default null,p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.posts_chat_access(p_unit_id) then raise exception 'Posts and Chats pilot access required';end if;
 if p_kind is null or p_kind not in ('post','comment','chat') or ((p_kind='comment')<>(p_parent_id is not null)) or (p_before is not null and p_after is not null) then raise exception 'Invalid conversation';end if;
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'name',e.sender_name,'body',e.body,'created_at',e.created_at,'mine',coalesce(e.sender_id=auth.uid(),false),
  'comments',case when e.kind='post' then (select count(*) from toolbox_private.posts_chat_entries c where c.unit_id=p_unit_id and c.kind='comment' and c.parent_id=e.id) else 0 end) order by e.id desc),'[]'::jsonb)
 into result from (
  select * from toolbox_private.posts_chat_entries t
  where t.unit_id=p_unit_id and t.kind=p_kind and t.parent_id is not distinct from p_parent_id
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
 if p_parent_id is not null and not exists(select 1 from toolbox_private.posts_chat_entries where id=p_parent_id and unit_id=p_unit_id and kind='post' and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=p_parent_id)) then raise exception 'Invalid conversation';end if;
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
create or replace function public.get_toolbox_posts_chat_unread(p_unit_id uuid,p_kind text default null,p_through bigint default null)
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
 where unit_id=p_unit_id and kind in ('post','chat') and sender_id is distinct from actor
 and not exists(select 1 from toolbox_private.post_moderation z where z.unit_id=p_unit_id and z.post_id=posts_chat_entries.id);
 return counts;
end;
$$;
revoke all on function toolbox_private.chat_eligible_accounts(uuid),toolbox_private.chat_admin(uuid),toolbox_private.chat_room_safe(uuid,uuid),public.list_toolbox_chat_rooms(uuid),public.get_toolbox_chat_admin(uuid),public.save_toolbox_chat_room(uuid,uuid,integer,text,boolean,boolean,jsonb),public.pause_toolbox_chat_room(uuid,uuid,integer),public.read_toolbox_chat_room(uuid,uuid,bigint,boolean),public.send_toolbox_chat_room(uuid,uuid,text,uuid),public.list_toolbox_post_moderation(uuid,bigint),public.remove_toolbox_post(uuid,bigint,text),public.get_toolbox_removed_posts(uuid,bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_chat_rooms(uuid),public.get_toolbox_chat_admin(uuid),public.save_toolbox_chat_room(uuid,uuid,integer,text,boolean,boolean,jsonb),public.pause_toolbox_chat_room(uuid,uuid,integer),public.read_toolbox_chat_room(uuid,uuid,bigint,boolean),public.send_toolbox_chat_room(uuid,uuid,text,uuid),public.list_toolbox_post_moderation(uuid,bigint),public.remove_toolbox_post(uuid,bigint,text),public.get_toolbox_removed_posts(uuid,bigint[]) to authenticated;
commit;
