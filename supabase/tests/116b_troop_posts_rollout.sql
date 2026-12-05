-- 116B: fictional approved-member rollout and private pilot boundary.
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
declare u uuid:=current_setting('pc_test.unit')::uuid; mode text; old_post bigint; old_chat bigint; new_post bigint; r jsonb; req uuid:=gen_random_uuid(); denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_communication_access(uuid)','EXECUTE') or has_function_privilege('anon','public.list_toolbox_troop_posts(uuid,text,bigint,bigint,bigint)','EXECUTE') or has_function_privilege('anon','public.send_toolbox_troop_posts(uuid,text,text,uuid,bigint)','EXECUTE') or has_function_privilege('anon','public.get_toolbox_troop_post_unread(uuid,text,bigint)','EXECUTE') or has_function_privilege('anon','public.get_toolbox_troop_removed_posts(uuid,bigint[])','EXECUTE') or has_table_privilege('authenticated','toolbox_private.posts_chat_entries','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: direct or anonymous access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 old_post:=public.send_toolbox_posts_chat(u,'post','Private fictional pilot post',gen_random_uuid());
 old_chat:=public.send_toolbox_posts_chat(u,'chat','Private fictional pilot chat',gen_random_uuid());
 r:=public.get_toolbox_communication_access(u);
 if r->>'posts' is distinct from 'true' or r->>'pilot_chat' is distinct from 'true' then raise exception 'FAIL: original pilot capability';end if;
 if jsonb_array_length(public.list_toolbox_troop_posts(u,'post'))<>0 then raise exception 'FAIL: historical post published';end if;
 foreach mode in array array['other','leader','parent','youth'] loop
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.'||mode),true);
  r:=public.get_toolbox_communication_access(u);
  if r->>'posts' is distinct from 'true' or r->>'pilot_chat' is distinct from 'false' then raise exception 'FAIL: approved capability %',mode;end if;
  if jsonb_array_length(public.list_toolbox_troop_posts(u,'post'))<>0 then raise exception 'FAIL: private pilot history leaked';end if;
  if public.get_toolbox_troop_post_unread(u) is distinct from '{"post":0,"chat":0}'::jsonb then raise exception 'FAIL: private unread count leaked';end if;
  denied:=false;begin perform public.list_toolbox_posts_chat(u,'chat');exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: pilot chat access broadened';end if;
  denied:=false;begin perform public.send_toolbox_troop_posts(u,'chat','Denied chat',gen_random_uuid());exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: troop feed used as unsupervised chat';end if;
  denied:=false;begin perform public.send_toolbox_troop_posts(u,'comment','Denied cross-scope reply',gen_random_uuid(),old_post);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: private post reply';end if;
  denied:=false;begin perform public.get_toolbox_troop_post_unread(u,'chat',old_chat);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: private chat cursor';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
 new_post:=public.send_toolbox_troop_posts(u,'post','Fictional troop post',req);
 if new_post is distinct from public.send_toolbox_troop_posts(u,'post','Fictional troop post',req) then raise exception 'FAIL: retry';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.parent'),true);
 r:=public.list_toolbox_troop_posts(u,'post');
 if jsonb_array_length(r)<>1 or r->0->>'body' is distinct from 'Fictional troop post' then raise exception 'FAIL: member feed';end if;
 if (public.get_toolbox_troop_post_unread(u)->>'post')::int<>1 then raise exception 'FAIL: unread posts';end if;
 if (public.get_toolbox_troop_post_unread(u,'post',new_post)->>'post')::int<>0 then raise exception 'FAIL: unread cursor';end if;
 perform public.send_toolbox_troop_posts(u,'comment','Fictional parent reply',gen_random_uuid(),new_post);
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.leader'),true);
 if jsonb_array_length(public.list_toolbox_troop_posts(u,'comment',new_post))<>1 then raise exception 'FAIL: shared comment';end if;
 perform public.send_toolbox_troop_posts(u,'comment','Fictional leader reply',gen_random_uuid(),new_post);
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 if jsonb_array_length(public.list_toolbox_posts_chat(u,'post'))<>1 or public.list_toolbox_posts_chat(u,'post')->0->>'body' is distinct from 'Private fictional pilot post' then raise exception 'FAIL: legacy scope';end if;
 denied:=false;begin perform public.send_toolbox_posts_chat(u,'comment','Denied',gen_random_uuid(),new_post);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy reply to troop post';end if;
 denied:=false;begin perform public.get_toolbox_posts_chat_unread(u,'post',new_post);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy cursor accepted troop post';end if;
 denied:=false;begin perform public.get_toolbox_troop_post_unread(u,'post',old_post);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: troop cursor accepted pilot post';end if;
 perform public.remove_toolbox_post(u,new_post,'Fictional moderation');
 if jsonb_array_length(public.list_toolbox_troop_posts(u,'post'))<>0 then raise exception 'FAIL: moderated post visible';end if;
 if not(new_post=any(public.get_toolbox_troop_removed_posts(u,array[new_post]))) or cardinality(public.get_toolbox_removed_posts(u,array[new_post]))<>0 then raise exception 'FAIL: scoped moderation';end if;
 perform public.remove_toolbox_post(u,old_post,'Fictional moderation');
 if cardinality(public.get_toolbox_troop_removed_posts(u,array[old_post]))<>0 then raise exception 'FAIL: pilot moderation leaked';end if;
 foreach mode in array array['outsider','inactive','unverified','pending'] loop
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.'||mode),true);
  r:=public.get_toolbox_communication_access(u);
  if r->>'posts' is distinct from 'false' or r->>'pilot_chat' is distinct from 'false' then raise exception 'FAIL: ineligible capability %',mode;end if;
  denied:=false;begin perform public.list_toolbox_troop_posts(u,'post');exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible read %',mode;end if;
  denied:=false;begin perform public.send_toolbox_troop_posts(u,'post','Denied',gen_random_uuid());exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible write %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
 if public.get_toolbox_communication_access(gen_random_uuid())->>'posts' is distinct from 'false' then raise exception 'FAIL: cross-unit access';end if;
end;$$;
reset role;
do $$begin
 if not exists(select 1 from toolbox_private.posts_chat_entries where body='Private fictional pilot post' and not troop_visible) or not exists(select 1 from toolbox_private.posts_chat_entries where body='Fictional troop post' and troop_visible) then raise exception 'FAIL: preserved history';end if;
end;$$;
rollback;
