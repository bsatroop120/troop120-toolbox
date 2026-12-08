-- Event Chat: disposable fictional accounts, no production data.
begin;
do $$
declare u uuid;a uuid;m uuid;kind text;event jsonb;later jsonb;old_event jsonb;recent_event jsonb;
 y integer:=toolbox_private.annual_scouting_year(now())-1;old_day date:=make_date(y,9,2);
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('ec.unit',u::text,true);
 foreach kind in array array['admin','leader','parent','scout','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Event Chat fixture '||kind);
  perform set_config('ec.'||kind,a::text,true);
  if kind='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Event Chat fixture '||kind,case when kind='scout' then 'youth' else 'adult' end,kind<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when kind='inactive' then 'parent' else kind end);
  perform set_config('ec.member_'||kind,m::text,true);
 end loop;
 event:=jsonb_build_object('title','Event Chat fictional trip','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
 later:=event||jsonb_build_object('title','Separate fictional trip','starts_at',now()+interval '3 days','ends_at',now()+interval '4 days');
 old_event:=jsonb_build_object('source','google','event_key','google:'||repeat('c',64),'title','Past fixture','starts_at',old_day::timestamp at time zone 'America/New_York','ends_at',(old_day+1)::timestamp at time zone 'America/New_York','all_day',true);
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','google:'||repeat('a',64)),later||jsonb_build_object('event_key','google:'||repeat('d',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events,refreshed_at=excluded.refreshed_at;
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','scoutbook:'||repeat('b',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events,refreshed_at=excluded.refreshed_at;
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at) values(u,'google',make_date(y,8,1),make_date(y+3,8,1),jsonb_build_array(old_event),now()) on conflict(unit_id,source) do update set events=excluded.events,window_start=excluded.window_start,window_end=excluded.window_end,refreshed_at=excluded.refreshed_at;
 perform set_config('ec.year',y::text,true);
 if toolbox_private.event_chat_mode(u,'no-existing-thread',now()-interval '13 days')<>'open'
 or toolbox_private.event_chat_mode(u,'no-existing-thread',now()-interval '14 days')<>'archived'
 then raise exception 'FAIL: 14-day archive boundary';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('ec.unit')::uuid; g text:='google:'||repeat('a',64);b text:='scoutbook:'||repeat('b',64); other text:='google:'||repeat('d',64);past text:='google:'||repeat('c',64);y integer:=current_setting('ec.year')::integer; a uuid:=current_setting('ec.admin')::uuid;l uuid:=current_setting('ec.leader')::uuid;roster jsonb;v jsonb;mid bigint;denied boolean;request_id uuid:=gen_random_uuid();who text;
begin
 if has_table_privilege('authenticated','toolbox_private.event_chat_messages','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_event_chat(uuid,text,integer,bigint)','EXECUTE') then raise exception 'FAIL: direct/anonymous access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('ec.parent'),true);
 if (public.get_toolbox_event_chat(u,g)->>'safe')::boolean then raise exception 'FAIL: supervision must be configured';end if;
 denied:=false;begin perform public.change_toolbox_event_chat(u,g,null,'send',p_body=>'unsafe',p_request_id=>gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unsupervised posting';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 roster:=jsonb_build_array(jsonb_build_object('member_id',current_setting('ec.member_admin')::uuid,'profile_id',a,'verified_until','infinity','female_supervisor',false),jsonb_build_object('member_id',current_setting('ec.member_leader')::uuid,'profile_id',l,'verified_until','infinity','female_supervisor',true));
 perform public.save_toolbox_chat_room(u,null,0,'Fictional Event Chat supervisors',true,true,roster);
 if not public.save_toolbox_event_chat_supervisors(u,array[a,l]) then raise exception 'FAIL: verified unit supervision';end if;
 perform set_config('request.jwt.claim.sub',current_setting('ec.scout'),true);
 if not (public.get_toolbox_event_chat(u,g)->>'safe')::boolean then raise exception 'FAIL: active Scout automatically admitted';end if;
 perform public.change_toolbox_event_chat(u,g,null,'send',p_body=>'Scout message',p_request_id=>request_id);
 perform public.change_toolbox_event_chat(u,b,null,'send',p_body=>'Scout message',p_request_id=>request_id);
 v:=public.get_toolbox_event_chat(u,b);
 if jsonb_array_length(v->'messages')<>1 then raise exception 'FAIL: duplicate source or retry created extra messages';end if;
 mid:=(v->'messages'->0->>'id')::bigint;
 if jsonb_array_length(public.get_toolbox_event_chat(u,other)->'messages')<>0 then raise exception 'FAIL: separate event leaked messages';end if;
 perform set_config('request.jwt.claim.sub',current_setting('ec.parent'),true);
 v:=public.list_toolbox_event_chat_unread(u,array[g,b,other]);
 if (v->>g)::int<>1 or (v->>b)::int<>1 or (v->>other)::int<>0 then raise exception 'FAIL: per-event unread alias counts';end if;
 perform public.change_toolbox_event_chat(u,b,null,'read',p_message_id=>mid);
 if (public.list_toolbox_event_chat_unread(u,array[g])->>g)::int<>0 then raise exception 'FAIL: read cursor did not clear alias unread';end if;
 perform public.change_toolbox_event_chat(u,g,null,'send',p_body=>'Parent reply',p_reply_to=>mid,p_request_id=>gen_random_uuid());
 v:=public.get_toolbox_event_chat(u,b);
 if jsonb_array_length(v->'messages')<>2 or v->'messages'->0->>'body'<>'Parent reply' or (v->'messages'->0->>'reply_to')::bigint<>mid then raise exception 'FAIL: parent access/newest first/reply';end if;
 denied:=false;begin perform public.change_toolbox_event_chat(u,g,null,'edit',p_message_id=>mid,p_body=>'tampered',p_expected_version=>1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: member edited another member message';end if;
 denied:=false;begin perform public.change_toolbox_event_chat(u,g,null,'lock');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent locked discussion';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.change_toolbox_event_chat(u,g,null,'lock');
 perform set_config('request.jwt.claim.sub',current_setting('ec.scout'),true);
 denied:=false;begin perform public.change_toolbox_event_chat(u,g,null,'send',p_body=>'Locked',p_request_id=>gen_random_uuid());exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: posted to locked event';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.change_toolbox_event_chat(u,g,null,'archive');
 if public.get_toolbox_event_chat(u,b)->>'mode'<>'archived' then raise exception 'FAIL: archive shared by aliases';end if;
 if public.get_toolbox_event_chat(u,past,y)->>'mode'<>'archived' then raise exception 'FAIL: historical event is not read-only';end if;
 perform public.change_toolbox_event_chat(u,g,null,'reopen');
 if public.get_toolbox_event_chat(u,b)->>'mode'<>'open' then raise exception 'FAIL: reopen';end if;
 foreach who in array array['inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('ec.'||who),true);
  denied:=false;begin perform public.get_toolbox_event_chat(u,g);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible account %',who;end if;
 end loop;
end;$$;
reset role;
update public.members set active=false where id=current_setting('ec.member_scout')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('ec.unit')::uuid;g text:='google:'||repeat('a',64);denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('ec.scout'),true);
 begin perform public.get_toolbox_event_chat(u,g);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deactivated Scout retained access';end if;
end;$$;
reset role;
rollback;
