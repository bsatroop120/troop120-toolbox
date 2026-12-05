-- 109B: managed room safeguarding and post removal.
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
declare u uuid:=current_setting('pc_test.unit')::uuid; room uuid; post bigint; msg bigint; r jsonb; roster jsonb; invalid jsonb; expiry date:=(now() at time zone 'America/New_York')::date+30; denied boolean;
begin
 if has_function_privilege('anon','public.send_toolbox_chat_room(uuid,uuid,text,uuid)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.chat_room_messages','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 r:=public.get_toolbox_chat_admin(u);
 select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id','verified_until',case when a->>'profile_id'=current_setting('pc_test.youth') then null else expiry end,'female_supervisor',a->>'profile_id'=current_setting('pc_test.pilot2'))) into roster
 from jsonb_array_elements(r->'accounts') a where a->>'profile_id' in(current_setting('pc_test.pilot1'),current_setting('pc_test.pilot2'),current_setting('pc_test.youth'));
 if jsonb_array_length(roster)<>3 then raise exception 'FAIL: account roster';end if;
 select jsonb_agg(a) into invalid from jsonb_array_elements(roster) a where a->>'profile_id'<>current_setting('pc_test.pilot2');
 denied:=false;begin perform public.save_toolbox_chat_room(u,null,0,'Unsafe',true,false,invalid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: one leader accepted';end if;
 select jsonb_agg(a||jsonb_build_object('female_supervisor',false)) into invalid from jsonb_array_elements(roster) a;
 denied:=false;begin perform public.save_toolbox_chat_room(u,null,0,'Unsafe',true,true,invalid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: required female supervisor missing';end if;
 room:=public.save_toolbox_chat_room(u,null,0,'Fixture room',true,true,roster);
 perform set_config('pc_test.room',room::text,true);
 perform set_config('pc_test.roster',roster::text,true);
 post:=public.send_toolbox_posts_chat(u,'post','Fixture post',gen_random_uuid());
 perform public.send_toolbox_posts_chat(u,'comment','Retained comment',gen_random_uuid(),post);
 perform set_config('pc_test.post',post::text,true);
 perform public.remove_toolbox_post(u,post,'Fixture moderation');
 if jsonb_array_length(public.list_toolbox_posts_chat(u,'post'))<>0 or not (post=any(public.get_toolbox_removed_posts(u,array[post]))) then raise exception 'FAIL: moderated post still visible';end if;
 denied:=false;begin perform public.send_toolbox_posts_chat(u,'comment','Denied reply',gen_random_uuid(),post);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: moderated post reply';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
 if jsonb_array_length(public.list_toolbox_chat_rooms(u))<>1 then raise exception 'FAIL: invite not visible';end if;
 msg:=public.send_toolbox_chat_room(u,room,'Fixture Scout message',gen_random_uuid());
 r:=public.read_toolbox_chat_room(u,room);
 if r->'messages'->0->>'body'<>'Fixture Scout message' then raise exception 'FAIL: group read';end if;
 denied:=false;begin perform public.read_toolbox_chat_room(u,room,null,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: youth moderation access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.other'),true);
 if jsonb_array_length(public.list_toolbox_chat_rooms(u))<>0 then raise exception 'FAIL: uninvited room visible';end if;
 denied:=false;begin perform public.send_toolbox_chat_room(u,room,'Denied',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: admin nonmember can send';end if;
 r:=public.read_toolbox_chat_room(u,room,null,true);
 if jsonb_array_length(r->'messages')<>1 then raise exception 'FAIL: admin review';end if;
end;$$;
reset role;
update public.members set active=false where id=(select member_id from public.member_accounts where profile_id=current_setting('pc_test.pilot2')::uuid and unit_id=current_setting('pc_test.unit')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('pc_test.unit')::uuid; room uuid:=current_setting('pc_test.room')::uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
 if (public.list_toolbox_chat_rooms(u)->0->>'available')::boolean then raise exception 'FAIL: room not locked';end if;
 denied:=false;begin perform public.send_toolbox_chat_room(u,room,'Unsafe',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: supervision bypass';end if;
 denied:=false;begin perform public.read_toolbox_chat_room(u,room);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unsafe room read';end if;
end;$$;
reset role;
do $$begin
 if not exists(select 1 from toolbox_private.posts_chat_entries where id=current_setting('pc_test.post')::bigint and body='Fixture post') then raise exception 'FAIL: evidence destroyed';end if;
end;$$;
rollback;
