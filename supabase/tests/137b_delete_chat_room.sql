-- 137B: Permanent deletion removes only the chosen room, its messages and read cursors.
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
 if has_function_privilege('anon','public.delete_toolbox_chat_room(uuid,uuid,integer)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.chat_room_members','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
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
 perform set_config('unread_test.room1',room1::text,true);
 perform set_config('unread_test.room2',room2::text,true);
 perform set_config('unread_test.post',post::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if (public.get_toolbox_communication_unread_details(u)->>'chat')::int<>2 then raise exception 'FAIL: initial unread';end if;
 perform public.get_toolbox_communication_unread_details(u,'room',first_msg,room1);
 foreach mode in array array['scout','parent','leader','pending','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('unread_test.'||mode),true);
  denied:=false;begin perform public.delete_toolbox_chat_room(u,room1,1);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized deletion %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 denied:=false;begin perform public.delete_toolbox_chat_room(u,room1,99);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;begin perform public.delete_toolbox_chat_room(gen_random_uuid(),room1,1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit deletion';end if;
 if jsonb_array_length(public.read_toolbox_chat_room(u,room1,null,true)->'messages')<>2 then raise exception 'FAIL: failed delete changed history';end if;
 perform public.pause_toolbox_chat_room(u,room1,1);
 if jsonb_array_length(public.read_toolbox_chat_room(u,room1,null,true)->'messages')<>2 then raise exception 'FAIL: pause destroyed history';end if;
 if not public.delete_toolbox_chat_room(u,room1,2) then raise exception 'FAIL: delete paused room';end if;
 if (public.get_toolbox_chat_admin(u)->'rooms') @> jsonb_build_array(jsonb_build_object('id',room1)) then raise exception 'FAIL: deleted admin room visible';end if;
 if not (public.get_toolbox_chat_admin(u)->'rooms') @> jsonb_build_array(jsonb_build_object('id',room2)) then raise exception 'FAIL: other room lost';end if;
 denied:=false;begin perform public.read_toolbox_chat_room(u,room1,null,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deleted review remains';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.scout'),true);
 if jsonb_array_length(public.list_toolbox_chat_rooms(u))<>0 then raise exception 'FAIL: deleted member room visible';end if;
 if (public.get_toolbox_communication_unread_details(u)->>'chat')::int<>0 then raise exception 'FAIL: deleted unread count';end if;
 denied:=false;begin perform public.send_toolbox_chat_room(u,room1,'Denied deleted room',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: send to deleted room';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.leader'),true);
 if public.get_toolbox_communication_unread_details(u)<>jsonb_build_object('post',1,'chat',1,'rooms',jsonb_build_object(room2::text,1)) then raise exception 'FAIL: unrelated unread count changed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('unread_test.admin'),true);
 if not public.delete_toolbox_chat_room(u,room2,1) then raise exception 'FAIL: delete active room';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('unread_test.unit')::uuid; r1 uuid:=current_setting('unread_test.room1')::uuid; r2 uuid:=current_setting('unread_test.room2')::uuid;
begin
 if exists(select 1 from toolbox_private.chat_rooms where unit_id=u and id in(r1,r2)) or exists(select 1 from toolbox_private.chat_room_messages where unit_id=u and room_id in(r1,r2)) or exists(select 1 from toolbox_private.chat_room_members where unit_id=u and room_id in(r1,r2)) then raise exception 'FAIL: deleted data remains';end if;
 if (select count(*) from public.audit_logs where unit_id=u and action='chat_room.deleted' and entity_id in(r1,r2))<>2 then raise exception 'FAIL: deletion audit missing';end if;
 if not exists(select 1 from toolbox_private.posts_chat_entries where unit_id=u and id=current_setting('unread_test.post')::bigint) then raise exception 'FAIL: unrelated post deleted';end if;
end;$$;
rollback;
