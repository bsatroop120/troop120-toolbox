-- 101B: Rollback-only unread cursor test with fictional accounts.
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
 foreach mode in array array['pilot1','pilot2','pilot3','other','outsider','inactive','unverified','youth'] loop
  actor:=gen_random_uuid();
  address:=mode||'@example.invalid';
  insert into auth.users(id,email,email_confirmed_at) values(actor,address,case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='youth' then 'scout' else 'admin' end);
  end if;
  perform set_config('pc_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('pc_test.unit')::uuid; mode text; post bigint; chat bigint; later bigint; ownpost bigint; counts jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.posts_chat_read_state','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_posts_chat_unread(uuid,text,bigint)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 post:=public.send_toolbox_posts_chat(u,'post','Test post',gen_random_uuid());
 chat:=public.send_toolbox_posts_chat(u,'chat','Test chat',gen_random_uuid());
 counts:=public.get_toolbox_posts_chat_unread(u);
 if counts<>'{"post":0,"chat":0}'::jsonb then raise exception 'FAIL: own entries counted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot2'),true);
 ownpost:=public.send_toolbox_posts_chat(u,'post','My own post',gen_random_uuid());
 perform public.send_toolbox_posts_chat(u,'comment','Test comment',gen_random_uuid(),post);
 counts:=public.get_toolbox_posts_chat_unread(u);
 if counts<>'{"post":1,"chat":1}'::jsonb then raise exception 'FAIL: initial counts';end if;
 counts:=public.get_toolbox_posts_chat_unread(u,'post',ownpost);
 if counts<>'{"post":0,"chat":1}'::jsonb then raise exception 'FAIL: independent post clear';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot3'),true);
 counts:=public.get_toolbox_posts_chat_unread(u);
 if counts<>'{"post":2,"chat":1}'::jsonb then raise exception 'FAIL: account isolation';end if;
 later:=public.send_toolbox_posts_chat(u,'chat','Later chat',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot2'),true);
 counts:=public.get_toolbox_posts_chat_unread(u,'chat',chat);
 if counts<>'{"post":0,"chat":1}'::jsonb then raise exception 'FAIL: newly arrived chat must remain unread';end if;
 counts:=public.get_toolbox_posts_chat_unread(u,'chat',later);
 if counts<>'{"post":0,"chat":0}'::jsonb then raise exception 'FAIL: independent chat clear';end if;
 counts:=public.get_toolbox_posts_chat_unread(u,'chat',chat);
 if counts<>'{"post":0,"chat":0}'::jsonb then raise exception 'FAIL: cursor moved backwards';end if;
 denied:=false;
 begin perform public.get_toolbox_posts_chat_unread(u,'post',chat);exception when raise_exception then if sqlerrm<>'Invalid read cursor' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: mismatched stream cursor';end if;
 foreach mode in array array['other','outsider','inactive','unverified','youth'] loop
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_posts_chat_unread(u);exception when raise_exception then if sqlerrm<>'Posts and Chats pilot access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized count %',mode;end if;
  denied:=false;
  begin perform public.get_toolbox_posts_chat_unread(u,'post',post);exception when raise_exception then if sqlerrm<>'Posts and Chats pilot access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized cursor %',mode;end if;
 end loop;
end;
$$;
reset role;
rollback;
