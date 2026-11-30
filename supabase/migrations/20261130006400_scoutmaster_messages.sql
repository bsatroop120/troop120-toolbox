-- 064: Participant-scoped Scoutmaster conversations.
-- No direct client table access. All routing and read/write authorization are server-side.
-- A youth thread cannot be created or replied to without an eligible, distinct family adult.
create table public.toolbox_message_threads(
 unit_id uuid not null references public.units(id) on delete restrict,
 id uuid not null default gen_random_uuid(),
 origin_member_id uuid not null,
 category text not null check(category in ('conference','merit-badge','service-hours','event-idea','issues','other')),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,id),
 foreign key(unit_id,origin_member_id) references public.members(unit_id,id) on delete restrict
);
create table public.toolbox_message_participants(
 unit_id uuid not null,
 thread_id uuid not null,
 -- Preserve the original account binding even if that account is later unlinked/deleted.
 profile_id uuid not null,
 member_id uuid not null,
 kind text not null check(kind in ('origin','scoutmaster','guardian')),
 display_name text not null,
 last_read_id bigint not null default 0 check(last_read_id>=0),
 primary key(unit_id,thread_id,profile_id),
 unique(unit_id,thread_id,member_id),
 foreign key(unit_id,thread_id) references public.toolbox_message_threads(unit_id,id) on delete restrict,
 foreign key(unit_id,member_id) references public.members(unit_id,id) on delete restrict
);
create table public.toolbox_messages(
 id bigint generated always as identity primary key,
 unit_id uuid not null,
 thread_id uuid not null,
 author_profile_id uuid not null,
 author_name text not null,
 body text not null check(char_length(btrim(body)) between 1 and 4000 and char_length(body)<=4000),
 request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(unit_id,author_profile_id,request_id),
 foreign key(unit_id,thread_id,author_profile_id)
 references public.toolbox_message_participants(unit_id,thread_id,profile_id) on delete restrict
);
create index toolbox_message_participants_inbox_idx on public.toolbox_message_participants(unit_id,profile_id,thread_id);
create index toolbox_messages_thread_idx on public.toolbox_messages(unit_id,thread_id,id);
create index toolbox_messages_rate_idx on public.toolbox_messages(unit_id,author_profile_id,created_at);
alter table public.toolbox_message_threads enable row level security;
alter table public.toolbox_message_participants enable row level security;
alter table public.toolbox_messages enable row level security;
revoke all on public.toolbox_message_threads,public.toolbox_message_participants,public.toolbox_messages from public,anon,authenticated;
revoke all on sequence public.toolbox_messages_id_seq from public,anon,authenticated;

-- Approved active accounts only. Role codes never originate from the client.
create function toolbox_private.message_accounts(p_unit_id uuid)
returns table(profile_id uuid,member_id uuid,member_type text,display_name text)
language sql stable security definer set search_path='' as $$
 select ma.profile_id,m.id,m.member_type,m.display_name
 from public.member_accounts ma
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
 join public.units u on u.id=m.unit_id
 where ma.unit_id=p_unit_id and u.slug='troop-120' and m.active
 and exists(select 1 from public.user_roles ur where ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
   and ((m.member_type='youth' and ur.role_code='scout') or (m.member_type='adult' and ur.role_code in ('parent','leader','admin'))));
$$;
create function toolbox_private.message_is_scoutmaster(p_unit_id uuid,p_profile_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.message_accounts(p_unit_id) a
 join public.toolbox_adult_positions ap on ap.unit_id=p_unit_id and ap.member_id=a.member_id and ap.unit_position='scoutmaster'
 where a.profile_id=p_profile_id and a.member_id=p_member_id and a.member_type='adult'
 and exists(select 1 from public.user_roles ur where ur.unit_id=p_unit_id and ur.profile_id=a.profile_id and ur.role_code in ('leader','admin')));
$$;

-- Route construction is internal, not a recipient picker. All currently eligible family accounts
-- receive copies. An active guardian who lacks an account is not silently claimed as a recipient.
create function toolbox_private.message_route(p_unit_id uuid,p_origin_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare origin record; sm record; sm_count bigint; v_people jsonb; v_family jsonb; missing_family bigint:=0;
begin
 select * into origin from toolbox_private.message_accounts(p_unit_id) where member_id=p_origin_member_id;
 if not found then return jsonb_build_object('reason','Active approved account required');end if;
 select count(*) into sm_count from public.toolbox_adult_positions ap join public.members m on m.unit_id=ap.unit_id and m.id=ap.member_id
 where ap.unit_id=p_unit_id and ap.unit_position='scoutmaster' and m.active and m.member_type='adult';
 if sm_count<>1 then return jsonb_build_object('reason','An administrator must assign exactly one active Scoutmaster in Adult Positions.');end if;
 select a.* into sm from toolbox_private.message_accounts(p_unit_id) a
 where toolbox_private.message_is_scoutmaster(p_unit_id,a.profile_id,a.member_id);
 if not found then return jsonb_build_object('reason','The Scoutmaster needs an active linked adult leader or administrator account.');end if;
 if origin.profile_id=sm.profile_id then return jsonb_build_object('reason','You are the Scoutmaster. Use Read Messages to reply.');end if;
 v_people:=jsonb_build_array(jsonb_build_object('profile_id',origin.profile_id,'member_id',origin.member_id,'kind','origin','name',origin.display_name),
 jsonb_build_object('profile_id',sm.profile_id,'member_id',sm.member_id,'kind','scoutmaster','name',sm.display_name));
 if origin.member_type='youth' then
  select coalesce(jsonb_agg(jsonb_build_object('profile_id',a.profile_id,'member_id',a.member_id,'kind','guardian','name',a.display_name) order by a.member_id),'[]'::jsonb)
  into v_family
  from public.family_relationships f join toolbox_private.message_accounts(p_unit_id) a on a.member_id=f.adult_member_id and a.member_type='adult'
  where f.unit_id=p_unit_id and f.scout_member_id=origin.member_id and a.profile_id<>sm.profile_id;
  if jsonb_array_length(v_family)=0 then return jsonb_build_object('reason','A Scout message requires at least one active linked parent or guardian account other than the Scoutmaster. Ask an administrator to set up family access.');end if;
  select count(*) into missing_family from public.family_relationships f
  join public.members m on m.unit_id=f.unit_id and m.id=f.adult_member_id and m.active
  where f.unit_id=p_unit_id and f.scout_member_id=origin.member_id
  and not exists(select 1 from toolbox_private.message_accounts(p_unit_id) a where a.member_id=f.adult_member_id);
  v_people:=v_people||v_family;
 end if;
 return jsonb_build_object('people',v_people,'missing_family_accounts',missing_family,'reason',null);
end;
$$;

-- Read access requires BOTH original participation and the current approved account/family/SM link.
-- New guardians and newly assigned Scoutmasters never inherit existing private history.
create function toolbox_private.message_visible(p_unit_id uuid)
returns table(thread_id uuid,kind text,last_read_id bigint)
language sql stable security definer set search_path='' as $$
 select p.thread_id,p.kind,p.last_read_id
 from public.toolbox_message_participants p
 join public.toolbox_message_threads t on t.unit_id=p.unit_id and t.id=p.thread_id
 join toolbox_private.message_accounts(p_unit_id) a on a.profile_id=p.profile_id and a.member_id=p.member_id
 where p.unit_id=p_unit_id and p.profile_id=auth.uid()
 and (p.kind='origin'
   or (p.kind='scoutmaster' and toolbox_private.message_is_scoutmaster(p_unit_id,p.profile_id,p.member_id))
   or (p.kind='guardian' and exists(select 1 from public.family_relationships f
      join public.members child on child.unit_id=f.unit_id and child.id=f.scout_member_id and child.active
      where f.unit_id=p_unit_id and f.scout_member_id=t.origin_member_id and f.adult_member_id=p.member_id)));
$$;
create function toolbox_private.message_route_matches(p_unit_id uuid,p_thread_id uuid,p_route jsonb)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_typeof(p_route->'people')='array',false)
 and (select count(*) from public.toolbox_message_participants p where p.unit_id=p_unit_id and p.thread_id=p_thread_id)
    =jsonb_array_length(coalesce(p_route->'people','[]'::jsonb))
 and not exists(select 1 from jsonb_array_elements(coalesce(p_route->'people','[]'::jsonb)) x
  where not exists(select 1 from public.toolbox_message_participants p where p.unit_id=p_unit_id and p.thread_id=p_thread_id
   and p.profile_id=(x->>'profile_id')::uuid and p.member_id=(x->>'member_id')::uuid and p.kind=x->>'kind'));
$$;
create function toolbox_private.message_unread(p_unit_id uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select count(*) from toolbox_private.message_visible(p_unit_id) v join public.toolbox_messages m on m.unit_id=p_unit_id and m.thread_id=v.thread_id
 where m.id>v.last_read_id and m.author_profile_id<>auth.uid();
$$;
create function toolbox_private.message_lock(p_unit_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid())
 then raise exception 'Active approved account required';end if;
 -- Same unit lock as membership/family/position lifecycle changes.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not exists(select 1 from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid())
 then raise exception 'Active approved account required';end if;
end;
$$;
create function toolbox_private.message_validate(p_unit_id uuid,p_body text,p_request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_request_id is null or p_body is null or char_length(btrim(p_body)) not between 1 and 4000 or char_length(p_body)>4000
 then raise exception 'Enter a message from 1 to 4000 characters';end if;
 if (select count(*) from public.toolbox_messages where unit_id=p_unit_id and author_profile_id=auth.uid() and created_at>now()-interval '1 hour')>=60
 then raise exception 'Message limit reached; try again later';end if;
end;
$$;

create function public.get_toolbox_message_context(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor record; route jsonb; people jsonb;
begin
 select * into actor from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid();
 if not found then raise exception 'Active approved account required';end if;
 route:=toolbox_private.message_route(p_unit_id,actor.member_id);
 select coalesce(jsonb_agg(jsonb_build_object('name',x->>'name','kind',x->>'kind')),'[]'::jsonb) into people
 from jsonb_array_elements(coalesce(route->'people','[]'::jsonb)) x where x->>'kind'<>'origin';
 return jsonb_build_object('is_scoutmaster',toolbox_private.message_is_scoutmaster(p_unit_id,actor.profile_id,actor.member_id),
  'is_scout',actor.member_type='youth','can_send',route->'people' is not null,'reason',route->>'reason',
  'recipients',people,'missing_family_accounts',coalesce((route->>'missing_family_accounts')::bigint,0),
  'unread',toolbox_private.message_unread(p_unit_id));
end;
$$;

create function public.get_toolbox_message_inbox(p_unit_id uuid,p_offset integer default 0,p_unread_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_threads jsonb; v_total bigint;
begin
 if not exists(select 1 from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid())
 then raise exception 'Active approved account required';end if;
 if p_offset is null or p_offset<0 or p_offset>100000 or p_unread_only is null then raise exception 'Invalid inbox page';end if;
 with rows as (
  select t.id,t.category,t.updated_at,origin.display_name as sender_name,
   last_message.author_name as last_sender,left(last_message.body,180) as preview,
   (select count(*) from public.toolbox_messages m where m.unit_id=t.unit_id and m.thread_id=t.id and m.id>v.last_read_id and m.author_profile_id<>auth.uid()) as unread
  from toolbox_private.message_visible(p_unit_id) v
  join public.toolbox_message_threads t on t.unit_id=p_unit_id and t.id=v.thread_id
  join public.toolbox_message_participants origin on origin.unit_id=t.unit_id and origin.thread_id=t.id and origin.kind='origin'
  join lateral(select m.author_name,m.body from public.toolbox_messages m where m.unit_id=t.unit_id and m.thread_id=t.id order by m.id desc limit 1) last_message on true
 ), filtered as (
  select * from rows where not p_unread_only or unread>0
 ), page as (
  select * from filtered order by updated_at desc,id limit 30 offset p_offset
 )
 select coalesce((select jsonb_agg(to_jsonb(page) order by updated_at desc,id) from page),'[]'::jsonb),(select count(*) from filtered)
 into v_threads,v_total;
 return jsonb_build_object('threads',v_threads,'total',v_total,'unread',toolbox_private.message_unread(p_unit_id));
end;
$$;

create function public.get_toolbox_message_thread(p_unit_id uuid,p_thread_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.toolbox_message_threads%rowtype; v_route jsonb; v_messages jsonb; v_people jsonb; v_max bigint; v_count bigint; v_reply boolean;
begin
 if not exists(select 1 from toolbox_private.message_visible(p_unit_id) where thread_id=p_thread_id)
 then raise exception 'Conversation unavailable';end if;
 select * into strict t from public.toolbox_message_threads where unit_id=p_unit_id and id=p_thread_id;
 v_route:=toolbox_private.message_route(p_unit_id,t.origin_member_id);
 select jsonb_agg(jsonb_build_object('author',author_name,'body',body,'created_at',created_at,'mine',author_profile_id=auth.uid()) order by id),max(id),count(*)
 into v_messages,v_max,v_count from public.toolbox_messages where unit_id=p_unit_id and thread_id=p_thread_id;
 select jsonb_agg(jsonb_build_object('name',display_name,'kind',kind) order by case kind when 'origin' then 0 when 'scoutmaster' then 1 else 2 end,member_id)
 into v_people from public.toolbox_message_participants where unit_id=p_unit_id and thread_id=p_thread_id;
 update public.toolbox_message_participants set last_read_id=greatest(last_read_id,coalesce(v_max,0)) where unit_id=p_unit_id and thread_id=p_thread_id and profile_id=auth.uid();
 v_reply:=toolbox_private.message_route_matches(p_unit_id,p_thread_id,v_route) and v_count<200;
 return jsonb_build_object('id',t.id,'category',t.category,'people',v_people,'messages',coalesce(v_messages,'[]'::jsonb),
 'can_reply',v_reply,'reason',case when v_reply then null when v_count>=200 then 'This conversation has reached 200 messages. Start a new request if needed.' else 'Participants or account access have changed. This conversation is read-only; start a new request with current recipients.' end,
 'missing_family_accounts',coalesce((v_route->>'missing_family_accounts')::bigint,0),'unread',toolbox_private.message_unread(p_unit_id));
end;
$$;

create function public.send_toolbox_scoutmaster_message(p_unit_id uuid,p_category text,p_body text,p_request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor record; route jsonb; thread uuid; prior record; v_body text:=btrim(p_body);
begin
 perform toolbox_private.message_lock(p_unit_id);
 select * into strict actor from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid();
 if p_category is null or p_category not in ('conference','merit-badge','service-hours','event-idea','issues','other') then raise exception 'Select a message category';end if;
 select m.thread_id,m.body,t.category into prior from public.toolbox_messages m join public.toolbox_message_threads t on t.unit_id=m.unit_id and t.id=m.thread_id
 where m.unit_id=p_unit_id and m.author_profile_id=auth.uid() and m.request_id=p_request_id;
 if found then
  if prior.body is distinct from v_body or prior.category is distinct from p_category or not exists(select 1 from toolbox_private.message_visible(p_unit_id) where thread_id=prior.thread_id)
  then raise exception 'Message request already used';end if;
  return prior.thread_id;
 end if;
 perform toolbox_private.message_validate(p_unit_id,p_body,p_request_id);
 route:=toolbox_private.message_route(p_unit_id,actor.member_id);
 if route->'people' is null then raise exception '%',route->>'reason';end if;
 if (select count(*) from public.toolbox_message_threads where unit_id=p_unit_id and origin_member_id=actor.member_id and created_at>now()-interval '1 day')>=20
 then raise exception 'New conversation limit reached; reply to an existing conversation or try again later';end if;
 insert into public.toolbox_message_threads(unit_id,origin_member_id,category) values(p_unit_id,actor.member_id,p_category) returning id into thread;
 insert into public.toolbox_message_participants(unit_id,thread_id,profile_id,member_id,kind,display_name)
 select p_unit_id,thread,(x->>'profile_id')::uuid,(x->>'member_id')::uuid,x->>'kind',x->>'name'
 from jsonb_array_elements(route->'people') x;
 insert into public.toolbox_messages(unit_id,thread_id,author_profile_id,author_name,body,request_id)
 values(p_unit_id,thread,actor.profile_id,actor.display_name,v_body,p_request_id);
 return thread;
end;
$$;

create function public.reply_toolbox_scoutmaster_message(p_unit_id uuid,p_thread_id uuid,p_body text,p_request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor record; t public.toolbox_message_threads%rowtype; route jsonb; prior record; v_body text:=btrim(p_body);
begin
 perform toolbox_private.message_lock(p_unit_id);
 if not exists(select 1 from toolbox_private.message_visible(p_unit_id) where thread_id=p_thread_id)
 then raise exception 'Conversation unavailable';end if;
 select * into strict actor from toolbox_private.message_accounts(p_unit_id) where profile_id=auth.uid();
 select * into strict t from public.toolbox_message_threads where unit_id=p_unit_id and id=p_thread_id;
 select thread_id,body into prior from public.toolbox_messages where unit_id=p_unit_id and author_profile_id=auth.uid() and request_id=p_request_id;
 if found then
  if prior.thread_id is distinct from p_thread_id or prior.body is distinct from v_body then raise exception 'Message request already used';end if;
  return p_thread_id;
 end if;
 perform toolbox_private.message_validate(p_unit_id,p_body,p_request_id);
 route:=toolbox_private.message_route(p_unit_id,t.origin_member_id);
 if not toolbox_private.message_route_matches(p_unit_id,p_thread_id,route)
 then raise exception 'Conversation participants changed; start a new request';end if;
 if (select count(*) from public.toolbox_messages where unit_id=p_unit_id and thread_id=p_thread_id)>=200
 then raise exception 'This conversation has reached its message limit';end if;
 insert into public.toolbox_messages(unit_id,thread_id,author_profile_id,author_name,body,request_id)
 values(p_unit_id,p_thread_id,actor.profile_id,actor.display_name,v_body,p_request_id);
 update public.toolbox_message_threads set updated_at=clock_timestamp() where unit_id=p_unit_id and id=p_thread_id;
 return p_thread_id;
end;
$$;
revoke all on function toolbox_private.message_accounts(uuid),toolbox_private.message_is_scoutmaster(uuid,uuid,uuid),toolbox_private.message_route(uuid,uuid),toolbox_private.message_visible(uuid),toolbox_private.message_route_matches(uuid,uuid,jsonb),toolbox_private.message_unread(uuid),toolbox_private.message_lock(uuid),toolbox_private.message_validate(uuid,text,uuid) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_message_context(uuid),public.get_toolbox_message_inbox(uuid,integer,boolean),public.get_toolbox_message_thread(uuid,uuid),public.send_toolbox_scoutmaster_message(uuid,text,text,uuid),public.reply_toolbox_scoutmaster_message(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_message_context(uuid),public.get_toolbox_message_inbox(uuid,integer,boolean),public.get_toolbox_message_thread(uuid,uuid),public.send_toolbox_scoutmaster_message(uuid,text,text,uuid),public.reply_toolbox_scoutmaster_message(uuid,uuid,text,uuid) to authenticated;
