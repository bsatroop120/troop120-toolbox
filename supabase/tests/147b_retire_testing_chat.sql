-- 147B: fictional pilot retirement and preservation of all non-chat data.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; address text; definition text; i int;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('pc_test.unit',u::text,true);
 -- Replace only the three reviewed hash literals in this disposable transaction,
 -- so fictional identities exercise the identical access predicate.
 select pg_get_functiondef(coalesce(to_regprocedure('toolbox_private.posts_chat_actor_allowed(uuid,uuid)'), 'toolbox_private.posts_chat_access(uuid)'::regprocedure)) into definition;
 if strpos(definition,'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095',encode(sha256(convert_to('pilot1@example.invalid','UTF8')),'hex'));
 if strpos(definition,'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383',encode(sha256(convert_to('pilot2@example.invalid','UTF8')),'hex'));
 if strpos(definition,'2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782',encode(sha256(convert_to('pilot3@example.invalid','UTF8')),'hex'));
 execute definition;
 foreach mode in array array['pilot1','pilot2','pilot3','other','outsider','inactive','unverified','youth','parent','leader','pending'] loop
  actor:=gen_random_uuid();
  address:=mode||'@example.invalid';
  insert into auth.users(id,email,email_confirmed_at) values(actor,address,case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   if mode<>'pending' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='youth' then 'scout' when mode='parent' then 'parent' when mode='leader' then 'leader' else 'admin' end);end if;
  end if;
  perform set_config('pc_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('pc_test.unit')::uuid; oldpost bigint; newpost bigint; denied boolean; counts jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 if public.get_toolbox_communication_access(u) is distinct from '{"posts":true,"pilot_chat":false}'::jsonb then raise exception 'FAIL: retired capability';end if;
 oldpost:=public.send_toolbox_posts_chat(u,'post','Private retained post',gen_random_uuid());
 newpost:=public.send_toolbox_troop_posts(u,'post','Public troop post',gen_random_uuid());
 perform public.send_toolbox_troop_posts(u,'comment','Public troop reply',gen_random_uuid(),newpost);
 denied:=false;begin perform public.send_toolbox_posts_chat(u,'chat','Rejected stale send',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale client sent to retired pilot';end if;
 denied:=false;begin perform public.list_toolbox_posts_chat(u,'chat');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale client read retired pilot';end if;
 if jsonb_array_length(public.list_toolbox_posts_chat(u,'post'))<>1 then raise exception 'FAIL: historical private post';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot2'),true);
 counts:=public.get_toolbox_communication_unread_details(u,'chat',123456);
 if counts is distinct from '{"post":1,"chat":0,"rooms":{}}'::jsonb then raise exception 'FAIL: stale chat unread affected posts';end if;
 if public.get_toolbox_communication_unread_details(u,'post',newpost) is distinct from '{"post":0,"chat":0,"rooms":{}}'::jsonb then raise exception 'FAIL: post cursor';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
 if jsonb_array_length(public.list_toolbox_troop_posts(u,'post'))<>1 or jsonb_array_length(public.list_toolbox_troop_posts(u,'comment',newpost))<>1 then raise exception 'FAIL: troop posts or comments';end if;
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.posts_chat_entries where kind='chat') then raise exception 'FAIL: legacy messages remain';end if;
 if not exists(select 1 from pg_constraint where conrelid='toolbox_private.posts_chat_entries'::regclass and conname='legacy_testing_chat_retired' and convalidated) then raise exception 'FAIL: database-level retirement guard missing';end if;
 if exists(select 1 from toolbox_private.posts_chat_read_state where chat_through<>0) then raise exception 'FAIL: stale legacy chat cursor';end if;
end;$$;
rollback;
