-- 069B: Disposable account fixtures. Roll back all data.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('issue_msg.unit',u::text,true);
 foreach mode in array array['admin','admin2','scout','guardian','parent','unrelated','no_family','inactive','outsider','new_guardian','new_admin'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Issue Messaging '||mode);
  perform set_config('issue_msg.'||mode,actor::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Issue Messaging '||mode,case when mode in ('scout','no_family') then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(actor,u,case when mode in ('admin','admin2','inactive') then 'admin' when mode in ('scout','no_family') then 'scout' else 'parent' end);
  perform set_config('issue_msg.member_'||mode,member::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('issue_msg.member_guardian')::uuid,current_setting('issue_msg.member_scout')::uuid,'guardian');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('issue_msg.unit')::uuid; t uuid; adult_t uuid; req uuid:=gen_random_uuid(); d jsonb; mode text; denied boolean;
begin
 if has_table_privilege('authenticated','public.toolbox_issue_messages','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_issue_message_participants','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_issue_message_threads','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.send_toolbox_issue_message(uuid,text,text,uuid)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.issue_message_route(uuid,uuid)','EXECUTE') then raise exception 'FAIL: privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.scout'),true);
 d:=public.get_toolbox_issue_message_context(u);
 if not (d->>'can_send')::boolean or jsonb_array_length(d->'recipients')<>3 then raise exception 'FAIL: recipients';end if;
 t:=public.send_toolbox_issue_message(u,'Fixture subject','Fixture issue',req);
 perform set_config('issue_msg.thread',t::text,true);
 if t<>req or public.send_toolbox_issue_message(u,'Fixture subject','Fixture issue',req)<>t then raise exception 'FAIL: retry';end if;
 foreach mode in array array['admin','admin2','guardian'] loop
  perform set_config('request.jwt.claim.sub',current_setting('issue_msg.'||mode),true);
  if (public.get_toolbox_issue_message_context(u)->>'unread')::integer<>1 then raise exception 'FAIL: unread %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.admin'),true);
 d:=public.get_toolbox_issue_admin(u);
 if not exists(select 1 from jsonb_array_elements(d->'reports') r where r->>'id'=t::text and (r->>'recipients')::int=2) then raise exception 'FAIL: existing report and mail queue';end if;
 d:=public.get_toolbox_issue_message_thread(u,t);
 if d->>'subject'<>'Fixture subject' or not (d->>'can_reply')::boolean or jsonb_array_length(d->'people')<>4 then raise exception 'FAIL: thread';end if;
 req:=gen_random_uuid();
 perform public.reply_toolbox_issue_message(u,t,'Fixture reply',req);
 perform public.reply_toolbox_issue_message(u,t,'Fixture reply',req);
 foreach mode in array array['scout','guardian','admin2'] loop
  perform set_config('request.jwt.claim.sub',current_setting('issue_msg.'||mode),true);
  d:=public.get_toolbox_issue_message_thread(u,t);
  if jsonb_array_length(d->'messages')<>2 or (d->>'unread')::integer<>0 then raise exception 'FAIL: history %',mode;end if;
 end loop;
 foreach mode in array array['unrelated','parent','no_family','inactive','outsider','new_guardian','new_admin'] loop
  perform set_config('request.jwt.claim.sub',current_setting('issue_msg.'||mode),true);
  denied:=false;begin perform public.get_toolbox_issue_message_thread(u,t);exception when raise_exception then if sqlerrm<>'Conversation unavailable' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated read %',mode;end if;
  denied:=false;begin perform public.reply_toolbox_issue_message(u,t,'No',gen_random_uuid());exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated reply %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.no_family'),true);
 if (public.get_toolbox_issue_message_context(u)->>'can_send')::boolean then raise exception 'FAIL: unsupervised compose';end if;
 denied:=false;begin perform public.send_toolbox_issue_message(u,'No guardian','No',gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unsupervised send';end if;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.parent'),true);
 adult_t:=public.send_toolbox_issue_message(u,'Parent issue','Fixture adult issue',gen_random_uuid());
 d:=public.get_toolbox_issue_message_thread(u,adult_t);
 if jsonb_array_length(d->'people')<>3 then raise exception 'FAIL: adult recipients';end if;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.scout'),true);
 denied:=false;begin perform public.get_toolbox_issue_message_thread(u,adult_t);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: adult privacy';end if;
end;
$$;
reset role;
delete from public.family_relationships where unit_id=current_setting('issue_msg.unit')::uuid and scout_member_id=current_setting('issue_msg.member_scout')::uuid and adult_member_id=current_setting('issue_msg.member_guardian')::uuid;
insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(current_setting('issue_msg.unit')::uuid,current_setting('issue_msg.member_new_guardian')::uuid,current_setting('issue_msg.member_scout')::uuid,'guardian');
update public.user_roles set role_code='admin' where unit_id=current_setting('issue_msg.unit')::uuid and profile_id=current_setting('issue_msg.new_admin')::uuid and role_code='parent';
set local role authenticated;
do $$
declare u uuid:=current_setting('issue_msg.unit')::uuid; t uuid:=current_setting('issue_msg.thread')::uuid; mode text; d jsonb; denied boolean;
begin
 foreach mode in array array['guardian','new_guardian','new_admin'] loop
  perform set_config('request.jwt.claim.sub',current_setting('issue_msg.'||mode),true);
  denied:=false;begin perform public.get_toolbox_issue_message_thread(u,t);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: changed participant %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('issue_msg.admin'),true);
 d:=public.get_toolbox_issue_message_thread(u,t);
 if (d->>'can_reply')::boolean then raise exception 'FAIL: changed route not frozen';end if;
 denied:=false;begin perform public.reply_toolbox_issue_message(u,t,'No',gen_random_uuid());exception when raise_exception then if sqlerrm<>'Conversation participants changed; start a new request' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: reply after participant change';end if;
end;
$$;
reset role;
rollback;
