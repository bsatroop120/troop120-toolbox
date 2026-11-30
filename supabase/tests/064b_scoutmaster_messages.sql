-- 064B: Disposable fixtures. No real member, role, or message data is modified.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; child uuid; other_child uuid;
begin
 -- Use a dedicated transactional unit with the exact supported slug, temporarily moving the real slug.
 select id into strict u from public.units where slug='troop-120';
 -- Existing scoutmaster assignments could be present in a live database. Clear only within this rollback test.
 update public.toolbox_adult_positions set unit_position=null where unit_id=u and unit_position='scoutmaster';
 perform set_config('msg_test.unit',u::text,true);
 foreach mode in array array['sm','scout','guardian1','guardian2','unrelated','admin','outsider','no_family_scout','new_guardian','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Messaging '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional Messaging '||mode,case when mode in ('scout','no_family_scout') then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code)
    values(actor,u,case when mode in ('scout','no_family_scout') then 'scout' when mode='sm' then 'leader' when mode in ('admin','inactive') then 'admin' else 'parent' end);
   perform set_config('msg_test.member_'||mode,member::text,true);
  end if;
  perform set_config('msg_test.'||mode,actor::text,true);
 end loop;
 child:=current_setting('msg_test.member_scout')::uuid;
 insert into public.toolbox_adult_positions(unit_id,member_id,unit_position) values(u,current_setting('msg_test.member_sm')::uuid,'scoutmaster');
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('msg_test.member_guardian1')::uuid,child,'parent'),
 (u,current_setting('msg_test.member_guardian2')::uuid,child,'guardian');
 -- An adult without a linked account must not be falsely identified as a delivered copy.
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Unlinked Guardian','adult') returning id into member;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,member,child,'parent');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('msg_test.unit')::uuid; thread uuid; adult_thread uuid; key uuid:=gen_random_uuid(); mode text; data jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','public.toolbox_messages','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_message_participants','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_message_threads','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_message_context(uuid)','EXECUTE')
 or has_function_privilege('anon','public.send_toolbox_scoutmaster_message(uuid,text,text,uuid)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.message_route(uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: message grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.scout'),true);
 data:=public.get_toolbox_message_context(u);
 if not (data->>'can_send')::boolean or jsonb_array_length(data->'recipients')<>3 or (data->>'missing_family_accounts')::integer<>1 then raise exception 'FAIL: family routing';end if;
 thread:=public.send_toolbox_scoutmaster_message(u,'conference','Fixture conference request',key);
 perform set_config('msg_test.thread',thread::text,true);
 if public.send_toolbox_scoutmaster_message(u,'conference','Fixture conference request',key)<>thread then raise exception 'FAIL: send retry';end if;
 if (public.get_toolbox_message_context(u)->>'unread')::integer<>0 then raise exception 'FAIL: sender unread';end if;
 foreach mode in array array['sm','guardian1','guardian2'] loop
  perform set_config('request.jwt.claim.sub',current_setting('msg_test.'||mode),true);
  if (public.get_toolbox_message_context(u)->>'unread')::integer<>1 then raise exception 'FAIL: initial unread %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.sm'),true);
 data:=public.get_toolbox_message_thread(u,thread);
 if not (data->>'can_reply')::boolean or jsonb_array_length(data->'people')<>4 or jsonb_array_length(data->'messages')<>1 or (data->>'unread')::integer<>0 then raise exception 'FAIL: read thread';end if;
 key:=gen_random_uuid();
 perform public.reply_toolbox_scoutmaster_message(u,thread,'Fixture reply to everyone',key);
 perform public.reply_toolbox_scoutmaster_message(u,thread,'Fixture reply to everyone',key);
 foreach mode in array array['guardian1','guardian2','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('msg_test.'||mode),true);
  data:=public.get_toolbox_message_context(u);
  if (data->>'unread')::integer<>(case when mode='scout' then 1 else 2 end) then raise exception 'FAIL: reply unread %',mode;end if;
  data:=public.get_toolbox_message_thread(u,thread);
  if jsonb_array_length(data->'messages')<>2 or (data->>'unread')::integer<>0 then raise exception 'FAIL: reply history %',mode;end if;
 end loop;
 foreach mode in array array['unrelated','admin','outsider','inactive','no_family_scout','new_guardian'] loop
  perform set_config('request.jwt.claim.sub',current_setting('msg_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_message_thread(u,thread);exception when raise_exception then if sqlerrm<>'Conversation unavailable' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated read %',mode;end if;
  denied:=false;begin perform public.reply_toolbox_scoutmaster_message(u,thread,'Not allowed',gen_random_uuid());exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated reply %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.no_family_scout'),true);
 data:=public.get_toolbox_message_context(u);if (data->>'can_send')::boolean then raise exception 'FAIL: unsupervised scout compose';end if;
 denied:=false;begin perform public.send_toolbox_scoutmaster_message(u,'other','No guardian',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: youth send without parent';end if;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.guardian1'),true);
 adult_thread:=public.send_toolbox_scoutmaster_message(u,'event-idea','Parent event idea',gen_random_uuid());
 data:=public.get_toolbox_message_thread(u,adult_thread);
 if jsonb_array_length(data->'people')<>2 then raise exception 'FAIL: adult-only thread';end if;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.scout'),true);
 denied:=false;begin perform public.get_toolbox_message_thread(u,adult_thread);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent conversation privacy';end if;
end;
$$;
reset role;
-- Removing a guardian revokes access; adding another never reveals earlier history.
delete from public.family_relationships where unit_id=current_setting('msg_test.unit')::uuid and scout_member_id=current_setting('msg_test.member_scout')::uuid and adult_member_id=current_setting('msg_test.member_guardian1')::uuid;
insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(current_setting('msg_test.unit')::uuid,current_setting('msg_test.member_new_guardian')::uuid,current_setting('msg_test.member_scout')::uuid,'guardian');
set local role authenticated;
do $$
declare u uuid:=current_setting('msg_test.unit')::uuid; t uuid:=current_setting('msg_test.thread')::uuid; mode text; data jsonb; denied boolean;
begin
 foreach mode in array array['guardian1','new_guardian'] loop
  perform set_config('request.jwt.claim.sub',current_setting('msg_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_message_thread(u,t);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: changed family privacy %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('msg_test.sm'),true);
 data:=public.get_toolbox_message_thread(u,t);
 if (data->>'can_reply')::boolean then raise exception 'FAIL: changed family must freeze reply';end if;
 denied:=false;begin perform public.reply_toolbox_scoutmaster_message(u,t,'Cannot reply privately',gen_random_uuid());exception when raise_exception then if sqlerrm<>'Conversation participants changed; start a new request' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: reply after family change';end if;
end;
$$;
reset role;
rollback;
