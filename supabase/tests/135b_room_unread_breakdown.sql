-- 135B: Per-room counts and aggregate must be identical, with no unauthorized metadata.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('unread_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','other','late','pending','inactive','unverified','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,'unread-'||mode||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   if mode<>'pending' then
    insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='scout' then 'scout' when mode in ('parent','late') then 'parent' when mode='leader' then 'leader' else 'admin' end);
   end if;
  end if;
  perform set_config('unread_test.'||mode,actor::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('unread_test.unit')::uuid; room1 uuid; room2 uuid; roster jsonb; supervisors jsonb; expiry date:=(now() at time zone 'America/New_York')::date+30; post bigint; first_msg bigint; second_msg bigint; other_msg bigint; later_msg bigint; r jsonb; denied boolean; mode text;
begin
 if has_function_privilege('anon','public.get_toolbox_communication_unread_details(uuid,text,bigint,uuid)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.chat_room_members','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 r:=public.get_toolbox_chat_admin(u);
 select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id','verified_until',case when a->>'profile_id' in(current_setting('unread_test.admin'),current_setting('unread_test.leader')) then expiry else null end,'female_supervisor',a->>'profile_id'=current_setting('unread_test.leader'))) into roster
 from jsonb_array_elements(r->'accounts') a where a->>'profile_id' in(current_setting('unread_test.admin'),current_setting('unread_test.leader'),current_setting('unread_test.scout'),current_setting('unread_test.parent'),current_setting('unread_test.late'));
 select jsonb_agg(a) into supervisors from jsonb_array_elements(roster) a where a->>'profile_id' in(current_setting('unread_test.admin'),current_setting('unread_test.leader'));
 room1:=public.save_toolbox_chat_room(u,null,0,'Assigned fictional room',true,true,(select jsonb_agg(a) from jsonb_array_elements(roster) a where a->>'profile_id'<>current_setting('unread_test.late')));
 room2:=public.save_toolbox_chat_room(u,null,0,'Other fictional room',true,true,supervisors);
 post:=public.send_toolbox_troop_posts(u,'post','Fixture post',gen_random_uuid());
 first_msg:=public.send_toolbox_chat_room(u,room1,'First message',gen_random_uuid());
 second_msg:=public.send_toolbox_chat_room(u,room1,'Second message',gen_random_uuid());
 other_msg:=public.send_toolbox_chat_room(u,room2,'Other room message',gen_random_uuid());
 perform public.send_toolbox_chat_room(u,room2,'Other message two',gen_random_uuid());
 perform public.send_toolbox_chat_room(u,room2,'Other message three',gen_random_uuid());
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',0,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: own activity counted';end if;
 foreach mode in array array['scout','parent'] loop
  perform set_config('request.jwt.claim.sub',current_setting('unread_test.'||mode),true);
  if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',2,'rooms',jsonb_build_object(room1::text,2)) then raise exception 'FAIL: member count or nonmember room leak %',mode;end if;
  if public.get_toolbox_communication_unread_details(u,'room',other_msg,room2)<>jsonb_build_object('post',1,'chat',2,'rooms',jsonb_build_object(room1::text,2)) then raise exception 'FAIL: nonmember cursor';end if;
  if public.get_toolbox_communication_unread_details(u,'room',other_msg,room1)<>jsonb_build_object('post',1,'chat',2,'rooms',jsonb_build_object(room1::text,2)) then raise exception 'FAIL: cross-room cursor';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.leader'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',5,'rooms',jsonb_build_object(room1::text,2,room2::text,3)) then raise exception 'FAIL: two plus three does not equal five';end if;
 if public.get_toolbox_communication_unread_details(u,'room',second_msg,room1)<>jsonb_build_object('post',1,'chat',3,'rooms',jsonb_build_object(room2::text,3)) then raise exception 'FAIL: clearing one room affected another';end if;
 if public.get_toolbox_communication_unread_details(u,'post',post)<>jsonb_build_object('post',0,'chat',3,'rooms',jsonb_build_object(room2::text,3)) then raise exception 'FAIL: reading posts affected chat';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.other'),true);
 r:=public.read_toolbox_chat_room(u,room1,null,true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: admin review leaked room count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if public.get_toolbox_communication_unread_details(u,'room',first_msg,room1)<>jsonb_build_object('post',1,'chat',1,'rooms',jsonb_build_object(room1::text,1)) then raise exception 'FAIL: later unread message lost';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.parent'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',2,'rooms',jsonb_build_object(room1::text,2)) then raise exception 'FAIL: another member cleared count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.save_toolbox_chat_room(u,room1,1,'Assigned fictional room',true,true,roster);
 later_msg:=public.send_toolbox_chat_room(u,room1,'Later message',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.late'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',1,'rooms',jsonb_build_object(room1::text,1)) then raise exception 'FAIL: pre-invitation count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.save_toolbox_chat_room(u,room1,2,'Assigned fictional room',true,true,supervisors);
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: removed member count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.pause_toolbox_chat_room(u,room2,1);
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.leader'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',0,'chat',1,'rooms',jsonb_build_object(room1::text,1)) then raise exception 'FAIL: paused room count';end if;
 foreach mode in array array['outsider','pending','inactive','unverified'] loop
  perform set_config('request.jwt.claim.sub',current_setting('unread_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_communication_unread_details(u);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible account %',mode;end if;
 end loop;
end;$$;
reset role;
rollback;

-- Private legacy testing group remains an independent authorized room.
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
declare u uuid:=current_setting('pc_test.unit')::uuid; msg bigint; retired boolean; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
 retired:=public.get_toolbox_communication_access(u)->>'pilot_chat'='false';
 if retired then
  denied:=false;begin perform public.send_toolbox_posts_chat(u,'chat','Retired fixture',gen_random_uuid());exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: retired pilot accepted a message';end if;
  if public.get_toolbox_communication_unread_details(u,'chat',123456)<>jsonb_build_object('post',0,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: retired pilot cursor';end if;
  return;
 end if;
 msg:=public.send_toolbox_posts_chat(u,'chat','Fictional private message',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot2'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',0,'chat',1,'rooms',jsonb_build_object('pilot-testing-group',1)) then raise exception 'FAIL: pilot breakdown';end if;
 if public.get_toolbox_communication_unread_details(u,'chat',msg)<>jsonb_build_object('post',0,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: pilot clear';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pc_test.parent'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',0,'chat',0,'rooms','{}'::jsonb) then raise exception 'FAIL: private pilot metadata leaked';end if;
end;$$;
reset role;
rollback;
