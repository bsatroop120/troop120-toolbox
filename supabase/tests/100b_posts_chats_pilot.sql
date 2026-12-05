-- 100B: rollback-only disposable fixture. No production accounts or live records.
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
declare u uuid:=current_setting('pc_test.unit')::uuid; mode text; post bigint; chat bigint; reply bigint; r uuid:=gen_random_uuid(); denied boolean; rows jsonb;
begin
 if has_table_privilege('authenticated','toolbox_private.posts_chat_entries','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.list_toolbox_posts_chat(uuid,text,bigint,bigint,bigint)','EXECUTE') or has_function_privilege('anon','public.send_toolbox_posts_chat(uuid,text,text,uuid,bigint)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 post:=public.send_toolbox_posts_chat(u,'post','Test post',r);
 if post<>public.send_toolbox_posts_chat(u,'post','Test post',r) then raise exception 'FAIL: idempotency';end if;
 chat:=public.send_toolbox_posts_chat(u,'chat','Test chat',gen_random_uuid());
 if jsonb_array_length(public.list_toolbox_posts_chat(u,'post'))<>1 or jsonb_array_length(public.list_toolbox_posts_chat(u,'chat'))<>1 then raise exception 'FAIL: stream separation';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot2'),true);
 reply:=public.send_toolbox_posts_chat(u,'comment','Test reply',gen_random_uuid(),post);
 rows:=public.list_toolbox_posts_chat(u,'post');
 if (rows->0->>'comments')::int<>1 or (rows->0->>'mine')::boolean or (rows->0->>'name')<>'Fictional pilot1' then raise exception 'FAIL: shared post';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot3'),true);
 if jsonb_array_length(public.list_toolbox_posts_chat(u,'comment',post))<>1 or jsonb_array_length(public.list_toolbox_posts_chat(u,'chat',null,null,chat))<>0 then raise exception 'FAIL: shared comment or cursor';end if;
 denied:=false;
 begin perform public.send_toolbox_posts_chat(u,'comment','bad parent',gen_random_uuid(),chat);exception when raise_exception then if sqlerrm<>'Invalid conversation' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: chat used as post parent';end if;
 denied:=false;
 begin perform public.send_toolbox_posts_chat(u,'chat',repeat('x',2001),gen_random_uuid());exception when raise_exception then if sqlerrm not like 'Message must contain%' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: length';end if;
 foreach mode in array array['other','outsider','inactive','unverified','youth'] loop
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.'||mode),true);
  denied:=false;
  begin perform public.list_toolbox_posts_chat(u,'post');exception when raise_exception then if sqlerrm<>'Posts and Chats pilot access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized read %',mode;end if;
  denied:=false;
  begin perform public.send_toolbox_posts_chat(u,'chat','Denied',gen_random_uuid());exception when raise_exception then if sqlerrm<>'Posts and Chats pilot access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized write %',mode;end if;
 end loop;
end;
$$;
reset role;
-- Verify that even a listed identity loses access when deactivated/unverified.
update public.members set active=false where id=(select member_id from public.member_accounts where profile_id=current_setting('pc_test.pilot1')::uuid and unit_id=current_setting('pc_test.unit')::uuid);
update auth.users set email_confirmed_at=null where id=current_setting('pc_test.pilot2')::uuid;
set local role authenticated;
do $$
declare mode text; denied boolean;
begin
 foreach mode in array array['pilot1','pilot2'] loop
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.'||mode),true);
  denied:=false;
  begin perform public.list_toolbox_posts_chat(current_setting('pc_test.unit')::uuid,'chat');exception when raise_exception then if sqlerrm<>'Posts and Chats pilot access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: revoked membership or verification';end if;
 end loop;
end;
$$;
reset role;
rollback;
