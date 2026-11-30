-- 070B: Legacy report discovery, reply conversion, and privacy regression.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('legacy_issue.unit',u::text,true);
 foreach mode in array array['admin','admin2','parent','scout','guardian','outsider','unrelated','new_admin'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Legacy Issue '||mode);
  perform set_config('legacy_issue.'||mode,actor::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Legacy Issue '||mode,case when mode='scout' then 'youth' else 'adult' end,true) returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin','admin2') then 'admin' when mode='scout' then 'scout' else 'parent' end);
  perform set_config('legacy_issue.member_'||mode,member::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('legacy_issue.member_guardian')::uuid,current_setting('legacy_issue.member_scout')::uuid,'guardian');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('legacy_issue.unit')::uuid; adult_report uuid:=gen_random_uuid(); youth_report uuid:=gen_random_uuid(); normal_report uuid:=gen_random_uuid(); d jsonb; mode text; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.issue_message_legacy_reads','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','toolbox_private.issue_message_legacy_rows(uuid)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_issue_message_thread_v2(uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: legacy grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.parent'),true);
 perform public.submit_toolbox_issue(u,adult_report,'Older adult report','Original adult issue');
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.scout'),true);
 perform public.submit_toolbox_issue(u,youth_report,'Older Scout report','Original Scout issue');
 perform public.send_toolbox_issue_message(u,'New safeguarded report','New issue',normal_report);
 perform set_config('legacy_issue.adult_report',adult_report::text,true);
 perform set_config('legacy_issue.youth_report',youth_report::text,true);
 perform set_config('legacy_issue.normal_report',normal_report::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.admin'),true);
 d:=public.get_toolbox_issue_message_inbox_v2(u,0,false);
 if jsonb_array_length(d->'threads')<>3 or (d->>'unread')::int<>3 then raise exception 'FAIL: merged inbox';end if;
 if (public.get_toolbox_issue_message_context_v2(u)->>'unread')::int<>3 then raise exception 'FAIL: merged unread';end if;
 d:=public.get_toolbox_issue_message_thread_v2(u,adult_report);
 if not (d->>'can_reply')::boolean or d->>'subject'<>'Older adult report' or jsonb_array_length(d->'messages')<>1 or (d->>'unread')::int<>2 then raise exception 'FAIL: adult conversion';end if;
 perform public.reply_toolbox_issue_message(u,adult_report,'Reply to original adult',gen_random_uuid());
 d:=public.get_toolbox_issue_message_thread_v2(u,youth_report);
 if (d->>'can_reply')::boolean or d->'messages'->0->>'body'<>'Original Scout issue' or (d->>'unread')::int<>1 then raise exception 'FAIL: older Scout read-only';end if;
 d:=public.get_toolbox_issue_message_inbox_v2(u,0,true);
 if jsonb_array_length(d->'threads')<>1 or d->'threads'->0->>'id'<>normal_report::text then raise exception 'FAIL: unread filter';end if;
 d:=public.get_toolbox_issue_admin(u);
 if not exists(select 1 from jsonb_array_elements(d->'reports') r where r->>'id'=adult_report::text and (r->>'recipients')::int=2) then raise exception 'FAIL: original queue preserved';end if;
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.parent'),true);
 d:=public.get_toolbox_issue_message_thread_v2(u,adult_report);
 if jsonb_array_length(d->'messages')<>2 or not (d->>'can_reply')::boolean then raise exception 'FAIL: adult sees reply';end if;
 foreach mode in array array['guardian','scout','unrelated','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_issue_message_thread_v2(u,youth_report);exception when raise_exception then denied:=true;end if;
  if not denied then raise exception 'FAIL: legacy youth disclosure %',mode;end if;
  denied:=false;
  begin perform public.get_toolbox_issue_message_thread_v2(u,adult_report);exception when raise_exception then denied:=true;end if;
  if not denied then raise exception 'FAIL: adult conversation disclosure %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.admin2'),true);
 d:=public.get_toolbox_issue_message_thread_v2(u,adult_report);
 if jsonb_array_length(d->'messages')<>2 then raise exception 'FAIL: no duplicate original';end if;
 d:=public.get_toolbox_issue_message_thread_v2(u,youth_report);
 if (d->>'can_reply')::boolean then raise exception 'FAIL: second admin youth reply';end if;
end;
$$;
reset role;
update public.user_roles set role_code='admin' where unit_id=current_setting('legacy_issue.unit')::uuid and profile_id=current_setting('legacy_issue.new_admin')::uuid and role_code='parent';
set local role authenticated;
do $$
declare u uuid:=current_setting('legacy_issue.unit')::uuid; d jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('legacy_issue.new_admin'),true);
 d:=public.get_toolbox_issue_message_thread_v2(u,current_setting('legacy_issue.adult_report')::uuid);
 if (d->>'can_reply')::boolean or jsonb_array_length(d->'messages')<>1 or d->'messages'->0->>'body'<>'Original adult issue' then raise exception 'FAIL: new admin gets original only';end if;
 d:=public.get_toolbox_issue_message_thread_v2(u,current_setting('legacy_issue.normal_report')::uuid);
 if (d->>'can_reply')::boolean or jsonb_array_length(d->'messages')<>1 then raise exception 'FAIL: new admin sees only original report';end if;
end;
$$;
reset role;
rollback;
