-- Event discussions: private storage, server-resolved events, and explicit unit-wide supervision.
begin;
create table toolbox_private.event_chat_supervisors(
 unit_id uuid not null references public.units(id) on delete cascade,
 profile_id uuid not null, verified_by uuid not null,
 primary key(unit_id,profile_id)
);
create table toolbox_private.event_chat_threads(
 unit_id uuid not null references public.units(id) on delete cascade,
 event_key text not null check(char_length(event_key) between 1 and 2000),
 id uuid not null default gen_random_uuid() unique,
 mode text not null default 'auto' check(mode in ('auto','open','locked','archived')),
 primary key(unit_id,event_key)
);
-- Preserve the same discussion across verified exact duplicate calendar sources.
create table toolbox_private.event_chat_aliases(
 unit_id uuid not null references public.units(id) on delete cascade,
 event_key text not null check(char_length(event_key) between 1 and 2000),
 thread_key text not null check(char_length(thread_key) between 1 and 2000),
 primary key(unit_id,event_key)
);
create table toolbox_private.event_chat_messages(
 id bigint generated always as identity primary key,
 unit_id uuid not null,event_key text not null,
 sender_id uuid not null,sender_name text not null,
 body text not null check(char_length(btrim(body)) between 1 and 2000 and octet_length(body)<=4000),
 request_id uuid not null,reply_to bigint,
 created_at timestamptz not null default clock_timestamp(),
 edited_at timestamptz,removed_at timestamptz,pinned boolean not null default false,
 version integer not null default 1,
 foreign key(unit_id,event_key) references toolbox_private.event_chat_threads(unit_id,event_key) on delete cascade,
 unique(unit_id,event_key,sender_id,request_id)
);
create index event_chat_messages_event on toolbox_private.event_chat_messages(unit_id,event_key,id desc);
create table toolbox_private.event_chat_likes(
 message_id bigint not null references toolbox_private.event_chat_messages(id) on delete cascade,
 profile_id uuid not null,primary key(message_id,profile_id)
);
create table toolbox_private.event_chat_preferences(
 unit_id uuid not null references public.units(id) on delete cascade,
 event_key text not null,profile_id uuid not null,
 read_through bigint not null default 0,muted boolean not null default false,
 primary key(unit_id,event_key,profile_id)
);
alter table toolbox_private.event_chat_supervisors enable row level security;
alter table toolbox_private.event_chat_threads enable row level security;
alter table toolbox_private.event_chat_aliases enable row level security;
alter table toolbox_private.event_chat_messages enable row level security;
alter table toolbox_private.event_chat_likes enable row level security;
alter table toolbox_private.event_chat_preferences enable row level security;
revoke all on toolbox_private.event_chat_supervisors,toolbox_private.event_chat_threads,toolbox_private.event_chat_aliases,toolbox_private.event_chat_messages,toolbox_private.event_chat_likes,toolbox_private.event_chat_preferences from public,anon,authenticated,service_role;
revoke all on sequence toolbox_private.event_chat_messages_id_seq from public,anon,authenticated,service_role;

create function toolbox_private.event_chat_member(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
 and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid());
$$;
-- Verification is not inferred from a leader role: only existing explicitly verified
-- registered supervisors can be designated, and verification is rechecked on each request.
create function toolbox_private.event_chat_verified(p_unit_id uuid)
returns table(profile_id uuid,member_id uuid,name text,female boolean)
language sql stable security definer set search_path='' as $$
 select a.profile_id,a.member_id,a.name,bool_or(m.female_supervisor)
 from toolbox_private.chat_eligible_accounts(p_unit_id) a
 join toolbox_private.chat_room_members m on m.unit_id=p_unit_id and m.member_id=a.member_id and m.profile_id=a.profile_id
 where a.staff and m.verified_until>=(now() at time zone 'America/New_York')::date
 group by a.profile_id,a.member_id,a.name;
$$;
create function toolbox_private.event_chat_safe(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select count(distinct v.member_id)>=2 and coalesce(bool_or(v.female),false)
 from toolbox_private.event_chat_verified(p_unit_id) v
 join toolbox_private.event_chat_supervisors s on s.unit_id=p_unit_id and s.profile_id=v.profile_id;
$$;
create function toolbox_private.event_chat_staff(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.event_chat_member(p_unit_id) and exists(
 select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid() and a.staff);
$$;
-- Source visibility and canonical keys are checked on the server. Archived events must
-- still be present in the caller-visible retained annual calendar. Supplemental feeds
-- are read-only, not troop discussion channels.
create function toolbox_private.event_chat_identity(p_unit_id uuid,p_keys text[])
returns text language plpgsql stable security definer set search_path='' as $$
declare existing text[]; chosen text;
begin
 select array_agg(distinct a.thread_key) into existing from toolbox_private.event_chat_aliases a where a.unit_id=p_unit_id and a.event_key=any(p_keys);
 if coalesce(cardinality(existing),0)>1 then raise exception 'Conflicting event discussions; administrator review required';end if;
 if cardinality(existing)=1 then return existing[1];end if;
 select k into chosen from unnest(p_keys) k order by case split_part(k,':',1) when 'scoutbook' then 0 when 'google' then 1 else 2 end,k limit 1;
 return chosen;
end;$$;
create function toolbox_private.event_chat_event(p_unit_id uuid,p_event_key text,p_year integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare src text:=split_part(p_event_key,':',1); item jsonb; snapshot jsonb; visible_keys text[];
begin
 if not toolbox_private.event_chat_member(p_unit_id) or p_event_key is null
 or src not in ('scoutbook','google','band')
 or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,src),false) then return null;end if;
 select jsonb_build_object('key',g.event_key,'title',g.title,'ends_at',g.ends_at),
 array(select k from unnest(g.keys) k where coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(k,':',1)),false))
 into item,visible_keys from toolbox_private.rsvp_groups(p_unit_id) g where g.event_key=p_event_key;
 if item is not null then return item||jsonb_build_object('keys',visible_keys,'thread_key',toolbox_private.event_chat_identity(p_unit_id,visible_keys));end if;
 if p_year is null or src not in ('google','scoutbook') then return null;end if;
 snapshot:=public.get_toolbox_annual_calendar_year(p_unit_id,src,p_year);
 select jsonb_build_object('key',e->>'event_key','title',e->>'title','ends_at',e->>'ends_at')
 into item from jsonb_array_elements(snapshot->'events') e where e->>'event_key'=p_event_key limit 1;
 if item is null then return null;end if;
 return item||jsonb_build_object('keys',array[p_event_key],'thread_key',toolbox_private.event_chat_identity(p_unit_id,array[p_event_key]));
end;$$;
create function toolbox_private.event_chat_mode(p_unit_id uuid,p_event_key text,p_end timestamptz)
returns text language sql stable security definer set search_path='' as $$
 select case coalesce((select t.mode from toolbox_private.event_chat_threads t where t.unit_id=p_unit_id and t.event_key=p_event_key),'auto')
 when 'open' then 'open' when 'locked' then 'locked' when 'archived' then 'archived'
 else case when now()>=p_end+interval '14 days' then 'archived' else 'open' end end;
$$;
create function public.get_toolbox_event_chat_supervisors(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('profile_id',v.profile_id,'name',v.name,'female',v.female,
 'selected',exists(select 1 from toolbox_private.event_chat_supervisors s where s.unit_id=p_unit_id and s.profile_id=v.profile_id)) order by lower(v.name))
 from toolbox_private.event_chat_verified(p_unit_id) v),'[]'::jsonb);
end;$$;
create function public.save_toolbox_event_chat_supervisors(p_unit_id uuid,p_profiles uuid[])
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.chat_admin(p_unit_id) or p_profiles is null or cardinality(p_profiles)>100
 or exists(select 1 from unnest(p_profiles) p where p is null or not exists(select 1 from toolbox_private.event_chat_verified(p_unit_id) v where v.profile_id=p))
 then raise exception 'Invalid supervisor selection';end if;
 delete from toolbox_private.event_chat_supervisors where unit_id=p_unit_id;
 insert into toolbox_private.event_chat_supervisors(unit_id,profile_id,verified_by)
 select p_unit_id,p,auth.uid() from (select distinct unnest(p_profiles) p) x;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'event_chat.supervisors_configured','unit',p_unit_id);
 return toolbox_private.event_chat_safe(p_unit_id);
end;$$;

create function public.get_toolbox_event_chat(p_unit_id uuid,p_event_key text,p_year integer default null,p_before bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare event jsonb; mode text; rows jsonb; safe boolean; staff boolean; admin boolean; muted boolean;
begin
 event:=toolbox_private.event_chat_event(p_unit_id,p_event_key,p_year);
 if event is null then raise exception 'Event discussion unavailable';end if;
 p_event_key:=event->>'thread_key';
 mode:=toolbox_private.event_chat_mode(p_unit_id,p_event_key,(event->>'ends_at')::timestamptz);
 safe:=toolbox_private.event_chat_safe(p_unit_id);staff:=toolbox_private.event_chat_staff(p_unit_id);admin:=toolbox_private.chat_admin(p_unit_id);
 select p.muted into muted from toolbox_private.event_chat_preferences p where p.unit_id=p_unit_id and p.event_key=p_event_key and p.profile_id=auth.uid();
 if safe or admin then
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'name',q.sender_name,'body',q.body,'created_at',q.created_at,
 'edited_at',q.edited_at,'mine',q.sender_id=auth.uid(),'version',q.version,'reply_to',q.reply_to,'pinned',q.pinned,
 'likes',(select count(*) from toolbox_private.event_chat_likes l where l.message_id=q.id),
 'liked',exists(select 1 from toolbox_private.event_chat_likes l where l.message_id=q.id and l.profile_id=auth.uid())) order by q.id desc),'[]'::jsonb)
 into rows from (select * from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id and m.event_key=p_event_key
 and m.removed_at is null and (p_before is null or m.id<p_before) order by m.id desc limit 50) q;
 else rows:='[]'::jsonb;end if;
 return jsonb_build_object('event',event-'keys'-'thread_key','mode',mode,'safe',safe,'staff',staff,'admin',admin,'muted',coalesce(muted,false),'messages',rows);
end;$$;

create function public.list_toolbox_event_chat_unread(p_unit_id uuid,p_keys text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.event_chat_member(p_unit_id) or not toolbox_private.event_chat_safe(p_unit_id) then return '{}'::jsonb;end if;
 if p_keys is null or cardinality(p_keys)>500 then raise exception 'Invalid event selection';end if;
 return coalesce((select jsonb_object_agg(g.event_key,(select count(*) from toolbox_private.event_chat_messages m
 left join toolbox_private.event_chat_preferences p on p.unit_id=m.unit_id and p.event_key=m.event_key and p.profile_id=auth.uid()
 where m.unit_id=p_unit_id and m.event_key=toolbox_private.event_chat_identity(p_unit_id,array(
 select k from unnest(g.keys) k where coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(k,':',1)),false)))
 and m.removed_at is null and m.sender_id<>auth.uid() and m.id>coalesce(p.read_through,0)))
 from toolbox_private.rsvp_groups(p_unit_id) g where g.event_key=any(p_keys)
 and toolbox_private.rsvp_setup_visible(p_unit_id,split_part(g.event_key,':',1))),'{}'::jsonb);
end;$$;

create function public.change_toolbox_event_chat(
 p_unit_id uuid,p_event_key text,p_year integer,p_action text,
 p_message_id bigint default null,p_body text default null,p_request_id uuid default null,p_expected_version integer default null,
 p_reply_to bigint default null,p_value boolean default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare event jsonb; mode text; actor uuid:=auth.uid(); author text; staff boolean; admin boolean; msg toolbox_private.event_chat_messages%rowtype; thread_id uuid; cleaned text:=btrim(p_body);
begin
 if not toolbox_private.event_chat_member(p_unit_id) then raise exception 'Approved member access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 event:=toolbox_private.event_chat_event(p_unit_id,p_event_key,p_year);
 if event is null then raise exception 'Event discussion unavailable';end if;
 p_event_key:=event->>'thread_key';
 staff:=toolbox_private.event_chat_staff(p_unit_id);admin:=toolbox_private.chat_admin(p_unit_id);
 mode:=toolbox_private.event_chat_mode(p_unit_id,p_event_key,(event->>'ends_at')::timestamptz);
 if p_action='delete_thread' then
  if not admin or p_value is distinct from true then raise exception 'Confirmed administrator access required';end if;
  delete from toolbox_private.event_chat_threads where unit_id=p_unit_id and event_key=p_event_key returning id into thread_id;
  delete from toolbox_private.event_chat_preferences where unit_id=p_unit_id and event_key=p_event_key;
  delete from toolbox_private.event_chat_aliases where unit_id=p_unit_id and thread_key=p_event_key;
  if thread_id is not null then insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(p_unit_id,actor,'event_chat.deleted','event_chat',thread_id);end if;
  return true;
 end if;
 if not toolbox_private.event_chat_safe(p_unit_id) then raise exception 'Event chat supervision is not configured';end if;
 insert into toolbox_private.event_chat_aliases(unit_id,event_key,thread_key)
 select p_unit_id,k,p_event_key from jsonb_array_elements_text(event->'keys') k
 on conflict(unit_id,event_key) do nothing;
 if p_action in ('read','mute') then
  if p_action='read' and not exists(select 1 from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id and m.event_key=p_event_key and m.id=p_message_id and m.removed_at is null) then raise exception 'Invalid read cursor';end if;
  if p_action='mute' and p_value is null then raise exception 'Invalid mute setting';end if;
  insert into toolbox_private.event_chat_preferences(unit_id,event_key,profile_id,read_through,muted)
  values(p_unit_id,p_event_key,actor,case when p_action='read' then p_message_id else 0 end,case when p_action='mute' then p_value else false end)
  on conflict(unit_id,event_key,profile_id) do update set read_through=greatest(event_chat_preferences.read_through,excluded.read_through),
   muted=case when p_action='mute' then excluded.muted else event_chat_preferences.muted end;
  return true;
 end if;
 if p_action in ('lock','archive','reopen') then
  if not staff then raise exception 'Adult leadership access required';end if;
  insert into toolbox_private.event_chat_threads(unit_id,event_key,mode) values(p_unit_id,p_event_key,case p_action when 'lock' then 'locked' when 'archive' then 'archived' else 'open' end)
  on conflict(unit_id,event_key) do update set mode=excluded.mode returning id into thread_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,actor,'event_chat.'||p_action,'event_chat',thread_id);
  return true;
 end if;
 if mode<>'open' and not (staff and p_action='delete_message') then raise exception 'Event discussion is read-only';end if;
 if p_action='send' then
  if cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' or p_request_id is null then raise exception 'Invalid message';end if;
  select * into msg from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id and m.event_key=p_event_key and m.sender_id=actor and m.request_id=p_request_id;
  if found then
   if msg.body<>cleaned or msg.reply_to is distinct from p_reply_to then raise exception 'Conflicting message retry';end if;return true;
  end if;
  if p_reply_to is not null and not exists(select 1 from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id and m.event_key=p_event_key and m.id=p_reply_to and m.removed_at is null) then raise exception 'Reply unavailable';end if;
  if (select count(*) from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id)>=20000 then raise exception 'Event chat storage limit reached';end if;
  select a.name into strict author from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=actor;
  insert into toolbox_private.event_chat_threads(unit_id,event_key) values(p_unit_id,p_event_key) on conflict do nothing;
  insert into toolbox_private.event_chat_messages(unit_id,event_key,sender_id,sender_name,body,request_id,reply_to)
  values(p_unit_id,p_event_key,actor,author,cleaned,p_request_id,p_reply_to);
  return true;
 end if;
 select * into msg from toolbox_private.event_chat_messages m where m.unit_id=p_unit_id and m.event_key=p_event_key and m.id=p_message_id and m.removed_at is null;
 if not found then raise exception 'Message unavailable';end if;
 if p_action='like' then
  if p_value is null then raise exception 'Invalid reaction';end if;
  if p_value then insert into toolbox_private.event_chat_likes(message_id,profile_id) values(msg.id,actor) on conflict do nothing;
  else delete from toolbox_private.event_chat_likes where message_id=msg.id and profile_id=actor;end if;return true;
 end if;
 if p_expected_version is distinct from msg.version then raise exception 'Message changed; refresh before saving';end if;
 if p_action='edit' then
  if msg.sender_id<>actor or cleaned is null or char_length(cleaned) not between 1 and 2000 or octet_length(cleaned)>4000 or cleaned !~ '[^[:space:]]' then raise exception 'Invalid edit';end if;
  update toolbox_private.event_chat_messages set body=cleaned,edited_at=clock_timestamp(),version=version+1 where id=msg.id;
 elsif p_action='delete_message' then
  if msg.sender_id<>actor and not staff then raise exception 'Message moderation access required';end if;
  update toolbox_private.event_chat_messages set removed_at=clock_timestamp(),version=version+1 where id=msg.id;
 elsif p_action='pin' then
  if not staff or p_value is null then raise exception 'Adult leadership access required';end if;
  update toolbox_private.event_chat_messages set pinned=p_value,version=version+1 where id=msg.id;
 else raise exception 'Unknown event chat action';end if;
 select id into thread_id from toolbox_private.event_chat_threads where unit_id=p_unit_id and event_key=p_event_key;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,actor,'event_chat.'||p_action,'event_chat',thread_id);
 return true;
end;$$;
revoke all on function toolbox_private.event_chat_member(uuid),toolbox_private.event_chat_verified(uuid),toolbox_private.event_chat_safe(uuid),toolbox_private.event_chat_staff(uuid),toolbox_private.event_chat_identity(uuid,text[]),toolbox_private.event_chat_event(uuid,text,integer),toolbox_private.event_chat_mode(uuid,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_event_chat_supervisors(uuid),public.save_toolbox_event_chat_supervisors(uuid,uuid[]),public.get_toolbox_event_chat(uuid,text,integer,bigint),public.list_toolbox_event_chat_unread(uuid,text[]),public.change_toolbox_event_chat(uuid,text,integer,text,bigint,text,uuid,integer,bigint,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_chat_supervisors(uuid),public.save_toolbox_event_chat_supervisors(uuid,uuid[]),public.get_toolbox_event_chat(uuid,text,integer,bigint),public.list_toolbox_event_chat_unread(uuid,text[]),public.change_toolbox_event_chat(uuid,text,integer,text,bigint,text,uuid,integer,bigint,boolean) to authenticated;
commit;
