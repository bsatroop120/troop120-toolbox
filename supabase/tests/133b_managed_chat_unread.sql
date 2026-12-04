-- 133B: Fictional accounts exercise unread counts and supervised-room boundaries.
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
 if has_function_privilege('anon','public.get_toolbox_communication_unread(uuid,text,bigint,uuid)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.chat_room_members','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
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
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',0,'chat',0) then raise exception 'FAIL: own activity counted';end if;
 foreach mode in array array['scout','parent'] loop
  perform set_config('request.jwt.claim.sub',current_setting('unread_test.'||mode),true);
  if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',1,'chat',2) then raise exception 'FAIL: assigned count for %',mode;end if;
  if public.get_toolbox_communication_unread(u,'room',other_msg,room2)<>jsonb_build_object('post',1,'chat',2) then raise exception 'FAIL: nonmember cursor';end if;
  if public.get_toolbox_communication_unread(u,'room',other_msg,room1)<>jsonb_build_object('post',1,'chat',2) then raise exception 'FAIL: wrong room cursor';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.leader'),true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',1,'chat',3) then raise exception 'FAIL: multiple rooms';end if;
 if public.get_toolbox_communication_unread(u,'room',second_msg,room1)<>jsonb_build_object('post',1,'chat',1) then raise exception 'FAIL: one room cleared another';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.other'),true);
 r:=public.read_toolbox_chat_room(u,room1,null,true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',1,'chat',0) then raise exception 'FAIL: nonmember admin review counted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if public.get_toolbox_communication_unread(u,'room',first_msg,room1)<>jsonb_build_object('post',1,'chat',1) then raise exception 'FAIL: cursor cleared later message';end if;
 if public.get_toolbox_communication_unread(u,'post',post)<>jsonb_build_object('post',0,'chat',1) then raise exception 'FAIL: post cursor affected chat';end if;
 if public.get_toolbox_communication_unread(u,'room',second_msg,room1)<>jsonb_build_object('post',0,'chat',0) then raise exception 'FAIL: room cursor did not clear';end if;
 if public.get_toolbox_communication_unread(u,'room',first_msg,room1)<>jsonb_build_object('post',0,'chat',0) then raise exception 'FAIL: cursor moved backwards';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.parent'),true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',1,'chat',2) then raise exception 'FAIL: another member cleared counts';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.save_toolbox_chat_room(u,room1,1,'Assigned fictional room',true,true,roster);
 later_msg:=public.send_toolbox_chat_room(u,room1,'Later message',gen_random_uuid());
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.late'),true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',1,'chat',1) then raise exception 'FAIL: pre-invitation history counted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',0,'chat',1) then raise exception 'FAIL: new message after read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.save_toolbox_chat_room(u,room1,2,'Assigned fictional room',true,true,supervisors);
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if public.get_toolbox_communication_unread(u)<>jsonb_build_object('post',0,'chat',0) then raise exception 'FAIL: removed member counted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 perform public.pause_toolbox_chat_room(u,room2,1);
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.leader'),true);
 if (public.get_toolbox_communication_unread(u)->>'chat')::int<>1 then raise exception 'FAIL: paused room counted';end if;
 foreach mode in array array['outsider','pending','inactive','unverified'] loop
  perform set_config('request.jwt.claim.sub',current_setting('unread_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_communication_unread(u);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible account %',mode;end if;
 end loop;
end;$$;
reset role;
rollback;
