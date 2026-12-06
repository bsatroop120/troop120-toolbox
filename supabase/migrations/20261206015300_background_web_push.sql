-- Draft 153: opt-in Web Push for troop-visible posts and supervised rooms.
-- Disabled by default. No credentials, production enrollment, cron, or history backfill.
create table toolbox_private.web_push_config(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 pilot_only boolean not null default true,
 pilot_profiles uuid[] not null default '{}',
 public_key text check(public_key ~ '^[A-Za-z0-9_-]{87}$'),
 private_key text check(private_key ~ '^[A-Za-z0-9_-]{43}$'),
 check(not enabled or (public_key is not null and private_key is not null))
);
insert into toolbox_private.web_push_config(singleton) values(true);
create table toolbox_private.web_push_devices(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 profile_id uuid not null references public.profiles(id) on delete cascade,
 member_id uuid not null,
 endpoint text not null unique check(char_length(endpoint)<=2048 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com)/[A-Za-z0-9._~/%+=:-]+$'),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
 auth_key text not null check(auth_key ~ '^[A-Za-z0-9_-]{22}$'),
 enrolled_at timestamptz not null default clock_timestamp(),
 foreign key(unit_id,member_id) references public.members(unit_id,id) on delete cascade
);
create index web_push_devices_account_idx on toolbox_private.web_push_devices(unit_id,profile_id);
create table toolbox_private.web_push_jobs(
 id uuid primary key default gen_random_uuid(),
 device_id uuid not null references toolbox_private.web_push_devices(id) on delete cascade,
 category text not null check(category in ('new_post','chat_message','test')),
 entry_id bigint,
 room_id uuid,
 created_at timestamptz not null default clock_timestamp(),
 available_at timestamptz not null default clock_timestamp(),
 attempts integer not null default 0 check(attempts between 0 and 3),
 state text not null default 'pending' check(state in ('pending','claimed','sent','discarded')),
 lease_token uuid,
 lease_until timestamptz,
 unique(device_id,category,entry_id),
 check((category='test')=(entry_id is null)),
 check((category='chat_message')=(room_id is not null))
);
create index web_push_jobs_pending_idx on toolbox_private.web_push_jobs(state,available_at,created_at);
create table toolbox_private.web_push_usage(
 day date primary key,
 attempts integer not null check(attempts between 0 and 500)
);
alter table toolbox_private.web_push_config enable row level security;
alter table toolbox_private.web_push_devices enable row level security;
alter table toolbox_private.web_push_jobs enable row level security;
alter table toolbox_private.web_push_usage enable row level security;
revoke all on toolbox_private.web_push_config,toolbox_private.web_push_devices,toolbox_private.web_push_jobs,toolbox_private.web_push_usage from public,anon,authenticated,service_role;

create function toolbox_private.web_push_allowed(p_unit uuid,p_profile uuid,p_member uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.web_push_config c where c.singleton and c.enabled and (not c.pilot_only or p_profile=any(c.pilot_profiles)))
 and exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit) a where a.profile_id=p_profile and a.member_id=p_member);
$$;
create function public.get_toolbox_web_push_status(p_unit_id uuid,p_endpoint text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); mid uuid; c toolbox_private.web_push_config%rowtype;
begin
 select a.member_id into mid from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=actor;
 if mid is null then raise exception 'Approved member access required';end if;
 select * into strict c from toolbox_private.web_push_config where singleton;
 return jsonb_build_object('enabled',toolbox_private.web_push_allowed(p_unit_id,actor,mid),
 'public_key',case when toolbox_private.web_push_allowed(p_unit_id,actor,mid) then c.public_key else null end,
 'enrolled',exists(select 1 from toolbox_private.web_push_devices d where d.unit_id=p_unit_id and d.profile_id=actor and d.member_id=mid and d.endpoint=p_endpoint));
end;$$;
create function public.register_toolbox_web_push_device(p_unit_id uuid,p_endpoint text,p_p256dh text,p_auth text)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); mid uuid; changed uuid;
begin
 select a.member_id into mid from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=actor;
 if mid is null or not toolbox_private.web_push_allowed(p_unit_id,actor,mid) then raise exception 'Phone enrollment unavailable';end if;
 if p_endpoint is null or char_length(p_endpoint)>2048 or p_endpoint !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com)/[A-Za-z0-9._~/%+=:-]+$'
 or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Invalid push subscription';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('basecamp-web-push-device:'||actor::text,0));
 if not exists(select 1 from toolbox_private.web_push_devices where endpoint=p_endpoint and unit_id=p_unit_id and profile_id=actor and member_id=mid)
 and (select count(*) from toolbox_private.web_push_devices where profile_id=actor)>=5 then raise exception 'Device limit reached';end if;
 insert into toolbox_private.web_push_devices as d(unit_id,profile_id,member_id,endpoint,p256dh,auth_key)
 values(p_unit_id,actor,mid,p_endpoint,p_p256dh,p_auth)
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,
 enrolled_at=case when (d.p256dh,d.auth_key) is distinct from (excluded.p256dh,excluded.auth_key) then clock_timestamp() else d.enrolled_at end
 where d.unit_id=excluded.unit_id and d.profile_id=excluded.profile_id and d.member_id=excluded.member_id returning id into changed;
 if changed is null then raise exception 'Subscription unavailable; disable and re-enable on this device';end if;
 return true;
end;$$;
create function public.revoke_toolbox_web_push_device(p_unit_id uuid,p_endpoint text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Sign in required';end if;
 delete from toolbox_private.web_push_devices where unit_id=p_unit_id and profile_id=auth.uid() and endpoint=p_endpoint;
 return true;
end;$$;

-- Reuse existing role/room rules and unread cursors at delivery time. A user
-- joining later, losing access, switching preferences off/on or reading the
-- entry before dispatch cannot receive its old queued notification.
create function toolbox_private.web_push_job_allowed(p_job uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from toolbox_private.web_push_jobs j join toolbox_private.web_push_devices d on d.id=j.device_id
  where j.id=p_job and j.created_at>=d.enrolled_at and j.created_at>statement_timestamp()-interval '10 minutes'
  and toolbox_private.web_push_allowed(d.unit_id,d.profile_id,d.member_id)
  and (j.category='test' or exists(select 1 from public.toolbox_notification_preferences p
   where p.unit_id=d.unit_id and p.profile_id=d.profile_id and p.category=j.category and p.push_enabled and p.updated_at<=j.created_at))
  and (j.category='test' or
    (j.category='new_post' and exists(select 1 from toolbox_private.posts_chat_entries e
      where e.id=j.entry_id and e.unit_id=d.unit_id and e.kind='post' and e.troop_visible
      and e.created_at>=d.enrolled_at and e.sender_id is distinct from d.profile_id
      and not exists(select 1 from toolbox_private.post_moderation m where m.unit_id=e.unit_id and m.post_id=e.id)
      and e.id>coalesce((select s.troop_post_through from toolbox_private.posts_chat_read_state s where s.unit_id=d.unit_id and s.profile_id=d.profile_id),0)))
    or (j.category='chat_message' and exists(select 1 from toolbox_private.chat_room_messages e
      join toolbox_private.chat_room_members m on m.unit_id=e.unit_id and m.room_id=e.room_id and m.profile_id=d.profile_id and m.member_id=d.member_id
      where e.id=j.entry_id and e.unit_id=d.unit_id and e.room_id=j.room_id and e.created_at>=greatest(m.joined_at,d.enrolled_at)
      and e.id>m.read_through and e.sender_id is distinct from d.profile_id
      and toolbox_private.chat_room_safe(e.unit_id,e.room_id))))
 );
$$;
create function toolbox_private.queue_web_push_entry()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from toolbox_private.web_push_config where enabled) then return new;end if;
 -- Keep notification workload bounded and never block the original message.
 if (select count(*) from toolbox_private.web_push_jobs where state in ('pending','claimed'))>=5000 then return new;end if;
 if tg_table_name='posts_chat_entries' then
  if new.kind<>'post' or not new.troop_visible then return new;end if;
  insert into toolbox_private.web_push_jobs(device_id,category,entry_id)
  select d.id,'new_post',new.id from toolbox_private.web_push_devices d
  join public.toolbox_notification_preferences p on p.unit_id=d.unit_id and p.profile_id=d.profile_id and p.category='new_post'
  where d.unit_id=new.unit_id and d.profile_id is distinct from new.sender_id and p.push_enabled and p.updated_at<=new.created_at
  and d.enrolled_at<=new.created_at and toolbox_private.web_push_allowed(d.unit_id,d.profile_id,d.member_id)
  limit 250 on conflict do nothing;
 elsif tg_table_name='chat_room_messages' then
  if not toolbox_private.chat_room_safe(new.unit_id,new.room_id) then return new;end if;
  insert into toolbox_private.web_push_jobs(device_id,category,entry_id,room_id)
  select d.id,'chat_message',new.id,new.room_id from toolbox_private.web_push_devices d
  join toolbox_private.chat_room_members m on m.unit_id=d.unit_id and m.profile_id=d.profile_id and m.member_id=d.member_id and m.room_id=new.room_id
  join public.toolbox_notification_preferences p on p.unit_id=d.unit_id and p.profile_id=d.profile_id and p.category='chat_message'
  where d.unit_id=new.unit_id and d.profile_id is distinct from new.sender_id and p.push_enabled and p.updated_at<=new.created_at
  and greatest(d.enrolled_at,m.joined_at)<=new.created_at and toolbox_private.web_push_allowed(d.unit_id,d.profile_id,d.member_id)
  limit 250 on conflict do nothing;
 end if;
 return new;
exception when others then
 raise warning 'Basecamp push queue unavailable';
 return new;
end;$$;
create trigger web_push_new_post after insert on toolbox_private.posts_chat_entries for each row execute function toolbox_private.queue_web_push_entry();
create trigger web_push_new_chat after insert on toolbox_private.chat_room_messages for each row execute function toolbox_private.queue_web_push_entry();

create function public.queue_toolbox_web_push_test(p_unit_id uuid,p_endpoint text)
returns boolean language plpgsql security definer set search_path='' as $$
declare d toolbox_private.web_push_devices%rowtype;
begin
 select * into d from toolbox_private.web_push_devices where unit_id=p_unit_id and endpoint=p_endpoint and profile_id=auth.uid() for update;
 if not found or not toolbox_private.web_push_allowed(d.unit_id,d.profile_id,d.member_id) then raise exception 'Enroll this device first';end if;
 if exists(select 1 from toolbox_private.web_push_jobs where device_id=d.id and category='test' and created_at>now()-interval '5 minutes') then raise exception 'Wait five minutes before requesting another test';end if;
 insert into toolbox_private.web_push_jobs(device_id,category) values(d.id,'test');
 return true;
end;$$;

-- Worker-only APIs: claims consume an attempt budget, even if the recipient
-- is subsequently disqualified. Expired leases are discarded, not resent.
create function public.get_toolbox_web_push_worker_config()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'public_key',public_key,'private_key',private_key)
 from toolbox_private.web_push_config where singleton;
$$;
create function public.claim_toolbox_web_push_jobs(p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path='' as $$
declare checked_at timestamptz; today date; budget int; daily int; monthly int; claimed jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('basecamp-web-push-worker',0));
 checked_at:=clock_timestamp(); today:=(checked_at at time zone 'UTC')::date;
 if not exists(select 1 from toolbox_private.web_push_config where enabled) then return '[]'::jsonb;end if;
 update toolbox_private.web_push_jobs set state='discarded',lease_token=null,lease_until=null
 where (state='claimed' and lease_until<=checked_at) or (state='pending' and (created_at<=checked_at-interval '10 minutes' or not toolbox_private.web_push_job_allowed(id)));
 delete from toolbox_private.web_push_jobs where state in ('sent','discarded') and created_at<checked_at-interval '1 day';
 delete from toolbox_private.web_push_usage where day<today-32;
 select coalesce(sum(attempts),0)::int into daily from toolbox_private.web_push_usage where day=today;
 select coalesce(sum(attempts),0)::int into monthly from toolbox_private.web_push_usage where day>=date_trunc('month',today::timestamp)::date;
 budget:=greatest(0,least(coalesce(p_limit,10),10,500-daily,8000-monthly));
 if budget=0 then return '[]'::jsonb;end if;
 with candidates as (select id from toolbox_private.web_push_jobs where state='pending' and available_at<=checked_at and attempts<3
  and toolbox_private.web_push_job_allowed(id) order by available_at,created_at,id limit budget for update skip locked),
 claimed_rows as (update toolbox_private.web_push_jobs j set state='claimed',attempts=j.attempts+1,lease_token=gen_random_uuid(),lease_until=checked_at+interval '2 minutes'
  from candidates c where j.id=c.id returning j.id,j.lease_token)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease_token)),'[]'::jsonb) into claimed from claimed_rows;
 insert into toolbox_private.web_push_usage as u(day,attempts) values(today,jsonb_array_length(claimed))
 on conflict(day) do update set attempts=u.attempts+excluded.attempts;
 return claimed;
end;$$;
create function public.read_toolbox_web_push_job(p_job uuid,p_lease uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('category',j.category,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_key)
 from toolbox_private.web_push_jobs j join toolbox_private.web_push_devices d on d.id=j.device_id
 where j.id=p_job and j.lease_token=p_lease and j.state='claimed' and j.lease_until>clock_timestamp() and toolbox_private.web_push_job_allowed(j.id);
$$;
create function public.finish_toolbox_web_push_job(p_job uuid,p_lease uuid,p_result text)
returns boolean language plpgsql security definer set search_path='' as $$
declare j toolbox_private.web_push_jobs%rowtype;
begin
 if p_result is null or p_result not in ('sent','retry','gone','discarded') then raise exception 'Invalid result';end if;
 select * into j from toolbox_private.web_push_jobs where id=p_job and lease_token=p_lease and state='claimed' for update;
 if not found then return false;end if;
 if p_result='gone' then delete from toolbox_private.web_push_devices where id=j.device_id;return true;end if;
 update toolbox_private.web_push_jobs set
 state=case when p_result='retry' and j.attempts<3 and j.created_at>clock_timestamp()-interval '7 minutes' then 'pending'
 when p_result='sent' then 'sent' else 'discarded' end,
 available_at=clock_timestamp()+make_interval(secs=>60*j.attempts),lease_token=null,lease_until=null where id=p_job;
 return true;
end;$$;
revoke all on function toolbox_private.web_push_allowed(uuid,uuid,uuid),toolbox_private.web_push_job_allowed(uuid),toolbox_private.queue_web_push_entry() from public,anon,authenticated,service_role;
revoke all on function public.get_toolbox_web_push_status(uuid,text),public.register_toolbox_web_push_device(uuid,text,text,text),public.revoke_toolbox_web_push_device(uuid,text),public.queue_toolbox_web_push_test(uuid,text),public.get_toolbox_web_push_worker_config(),public.claim_toolbox_web_push_jobs(integer),public.read_toolbox_web_push_job(uuid,uuid),public.finish_toolbox_web_push_job(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_web_push_status(uuid,text),public.register_toolbox_web_push_device(uuid,text,text,text),public.revoke_toolbox_web_push_device(uuid,text),public.queue_toolbox_web_push_test(uuid,text) to authenticated;
grant execute on function public.get_toolbox_web_push_worker_config(),public.claim_toolbox_web_push_jobs(integer),public.read_toolbox_web_push_job(uuid,uuid),public.finish_toolbox_web_push_job(uuid,uuid,text) to service_role;
