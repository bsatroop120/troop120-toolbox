-- Rollback-only synthetic fixtures. No live records or push delivery.
begin;
do $$
declare u uuid; actor uuid; mid uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('push_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','other','late','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional Push '||mode);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Push '||mode,'adult',mode<>'inactive') returning id into mid;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,mid);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='admin' then 'admin' when mode='leader' then 'leader' else 'parent' end);
  perform set_config('push_test.'||mode,actor::text,true);
 end loop;
 if (select enabled from toolbox_private.web_push_config) then raise exception 'FAIL: enabled by default';end if;
 update toolbox_private.web_push_config set enabled=true,pilot_only=false,public_key=repeat('A',87),private_key=repeat('A',43);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('push_test.unit')::uuid; mode text; ep text; r jsonb; roster jsonb; room uuid; post bigint; msg bigint; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.web_push_devices','SELECT') or has_function_privilege('authenticated','public.claim_toolbox_web_push_jobs(integer)','EXECUTE') or has_function_privilege('authenticated','public.get_toolbox_web_push_worker_config()','EXECUTE') or has_function_privilege('anon','public.register_toolbox_web_push_device(uuid,text,text,text)','EXECUTE') then raise exception 'FAIL: private grants';end if;
 foreach mode in array array['admin','leader','parent','other'] loop
  perform set_config('request.jwt.claim.sub',current_setting('push_test.'||mode),true);
  ep:='https://fcm.googleapis.com/fcm/send/'||mode;
  perform public.register_toolbox_web_push_device(u,ep,repeat('B',87),repeat('C',22));
  r:=public.get_toolbox_web_push_status(u,ep);
  if not (r->>'enrolled')::boolean or r ? 'private_key' then raise exception 'FAIL: device status';end if;
  perform public.save_toolbox_notification_preference(u,'new_post','push',true);
  perform public.save_toolbox_notification_preference(u,'chat_message','push',true);
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('push_test.other'),true);
 denied:=false;begin perform public.register_toolbox_web_push_device(u,'https://fcm.googleapis.com/fcm/send/parent',repeat('B',87),repeat('C',22));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: endpoint takeover';end if;
 denied:=false;begin perform public.register_toolbox_web_push_device(u,'https://fcm.googleapis.com.evil.invalid/a',repeat('B',87),repeat('C',22));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: endpoint host';end if;
 perform set_config('request.jwt.claim.sub',current_setting('push_test.inactive'),true);
 denied:=false;begin perform public.register_toolbox_web_push_device(u,'https://fcm.googleapis.com/fcm/send/inactive',repeat('B',87),repeat('C',22));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: inactive enrollment';end if;
 perform set_config('request.jwt.claim.sub',current_setting('push_test.admin'),true);
 r:=public.get_toolbox_chat_admin(u);
 select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id','verified_until',case when a->>'profile_id' in(current_setting('push_test.admin'),current_setting('push_test.leader')) then (now() at time zone 'America/New_York')::date+30 else null end,'female_supervisor',a->>'profile_id'=current_setting('push_test.leader'))) into roster
 from jsonb_array_elements(r->'accounts') a where a->>'profile_id' in(current_setting('push_test.admin'),current_setting('push_test.leader'),current_setting('push_test.parent'));
 room:=public.save_toolbox_chat_room(u,null,0,'Fictional supervised room',true,true,roster);
 post:=public.send_toolbox_troop_posts(u,'post','Fictional post',gen_random_uuid());
 msg:=public.send_toolbox_chat_room(u,room,'Fictional chat',gen_random_uuid());
 perform set_config('push_test.room',room::text,true);perform set_config('push_test.post',post::text,true);perform set_config('push_test.msg',msg::text,true);
 -- Late enrollment cannot backfill existing posts/chats.
 perform set_config('request.jwt.claim.sub',current_setting('push_test.late'),true);
 perform public.register_toolbox_web_push_device(u,'https://fcm.googleapis.com/fcm/send/late',repeat('B',87),repeat('C',22));
 perform public.save_toolbox_notification_preference(u,'new_post','push',true);
 perform set_config('request.jwt.claim.sub',current_setting('push_test.parent'),true);
 perform public.get_toolbox_communication_unread(u,'room',msg,room);
 perform public.save_toolbox_notification_preference(u,'new_post','push',false);
end;$$;
reset role;
do $$
declare jobs jsonb; j jsonb; d jsonb; n int;
begin
 if (select count(*) from toolbox_private.web_push_jobs where category='new_post')<>3 then raise exception 'FAIL: post fanout';end if;
 if (select count(*) from toolbox_private.web_push_jobs where category='chat_message')<>2 then raise exception 'FAIL: chat fanout';end if;
 if exists(select 1 from toolbox_private.web_push_jobs j join toolbox_private.web_push_devices d on d.id=j.device_id where d.profile_id=current_setting('push_test.admin')::uuid or d.profile_id=current_setting('push_test.late')::uuid) then raise exception 'FAIL: own or historical notification';end if;
 select count(*) into n from toolbox_private.web_push_jobs where toolbox_private.web_push_job_allowed(id);
 if n<>3 then raise exception 'FAIL: delivery eligibility count % (expected 3)',n;end if;
 jobs:=public.claim_toolbox_web_push_jobs(10);
 if jsonb_array_length(jobs)<>3 then raise exception 'FAIL: live authorization/read check: claimed % (expected 3)',jsonb_array_length(jobs);end if;
 for j in select value from jsonb_array_elements(jobs) loop
  d:=public.read_toolbox_web_push_job((j->>'id')::uuid,(j->>'lease')::uuid);
  if d is null or d->>'endpoint' like '%/parent' or d ? 'body' then raise exception 'FAIL: delivery metadata';end if;
  perform public.finish_toolbox_web_push_job((j->>'id')::uuid,(j->>'lease')::uuid,'sent');
 end loop;
 if jsonb_array_length(public.claim_toolbox_web_push_jobs(10))<>0 then raise exception 'FAIL: duplicate delivery';end if;
 update toolbox_private.web_push_config set enabled=false;
 if jsonb_array_length(public.claim_toolbox_web_push_jobs(10))<>0 then raise exception 'FAIL: disabled dispatch';end if;
end;$$;
rollback;
