-- 129B: authorized archive-only removal and classification cleanup.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('remove_test.unit',u::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Archive '||role_code_value);
  perform set_config('remove_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Archive '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('remove_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('remove_test.admin'),true);
 if public.get_toolbox_annual_calendar_retention(u)<>5 then raise exception 'FAIL: retention default';end if;
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('remove_test.unit')::uuid; t timestamptz:=now(); prior timestamptz:=now()-interval '20 days'; y integer; lo date; h date; old_event jsonb; removed jsonb; moved jsonb; future jsonb; old_key text:='scoutbook:'||repeat('a',64); recent_key text:='scoutbook:'||repeat('b',64); moved_key text:='scoutbook:'||repeat('c',64); expired_key text:='scoutbook:'||repeat('d',64);
begin
 y:=toolbox_private.annual_scouting_year(t);lo:=make_date(toolbox_private.annual_scouting_year(prior)-1,8,1);h:=(lo+interval '3 years')::date;
 if toolbox_private.annual_scouting_year(timestamptz '2027-08-01 03:59:59+00')<>2026 or toolbox_private.annual_scouting_year(timestamptz '2027-08-01 04:00:00+00')<>2027 then raise exception 'FAIL: Eastern rollover';end if;
 old_event:=jsonb_build_object('title','Fictional old trip','source','scoutbook','event_key',old_key,'starts_at',t-interval '1 year 10 days','ends_at',t-interval '1 year 10 days'+interval '1 hour','all_day',false);
 removed:=jsonb_build_object('title','Fictional deleted event','source','scoutbook','event_key',recent_key,'starts_at',t-interval '40 days','ends_at',t-interval '40 days'+interval '1 hour','all_day',false);
 moved:=jsonb_build_object('title','Fictional rescheduled event','source','scoutbook','event_key',moved_key,'starts_at',t-interval '35 days','ends_at',t-interval '35 days'+interval '1 hour','all_day',false);
 future:=moved||jsonb_build_object('starts_at',t+interval '10 days','ends_at',t+interval '10 days'+interval '1 hour');
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
 values(u,'scoutbook',lo,h,jsonb_build_array(old_event,removed,moved),prior);
 if (select count(*) from toolbox_private.annual_calendar_history where unit_id=u)<>3 then raise exception 'FAIL: initial capture';end if;
 insert into toolbox_private.annual_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
 values(u,expired_key,make_date(y-6,7,1)::timestamp at time zone 'America/New_York',make_date(y-6,7,1)::timestamp at time zone 'America/New_York',old_event||jsonb_build_object('event_key',expired_key),prior);
 lo:=make_date(y-1,8,1);h:=(lo+interval '3 years')::date;
 update toolbox_private.annual_calendar_snapshots set window_start=lo,window_end=h,events=jsonb_build_array(future),refreshed_at=t where unit_id=u and source='scoutbook';
 update public.toolbox_scoutbook_calendar_events set events=jsonb_build_array(future),refreshed_at=t where unit_id=u;
 if (select count(*) from toolbox_private.annual_calendar_history where unit_id=u)<>1 or not exists(select 1 from toolbox_private.annual_calendar_history where unit_id=u and event_key=old_key) then raise exception 'FAIL: inferred age-out, deletion, move or prune';end if;
 perform set_config('remove_test.old_year',toolbox_private.annual_scouting_year((old_event->>'starts_at')::timestamptz)::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('remove_test.unit')::uuid;a uuid:=current_setting('remove_test.admin')::uuid;y integer:=current_setting('remove_test.old_year')::int;k text:='scoutbook:'||repeat('a',64);r jsonb;denied boolean:=false;
begin
 if has_function_privilege('anon','public.remove_toolbox_annual_archived_event(uuid,uuid,text,integer,text)','EXECUTE') then raise exception 'FAIL: anonymous removal grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('remove_test.scout'),true);
 begin perform public.remove_toolbox_annual_archived_event(u,auth.uid(),'scoutbook',y,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: scout removal';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 denied:=false;begin perform public.remove_toolbox_annual_archived_event(u,current_setting('remove_test.scout')::uuid,'scoutbook',y,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: mismatched actor';end if;
 perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'outing');
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',false);
 denied:=false;begin perform public.remove_toolbox_annual_archived_event(u,a,'scoutbook',y,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden source removal';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
 denied:=false;begin perform public.remove_toolbox_annual_archived_event(u,a,'scoutbook',y,'scoutbook:'||repeat('c',64));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: nonarchive removal';end if;
 if not public.remove_toolbox_annual_archived_event(u,a,'scoutbook',y,k) then raise exception 'FAIL: archive removal';end if;
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if (r->>'archive_count')::int<>0 then raise exception 'FAIL: removed archive visible';end if;
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.annual_calendar_event_types where unit_id=current_setting('remove_test.unit')::uuid and event_key='scoutbook:'||repeat('a',64)) then raise exception 'FAIL: removed classification retained';end if;
 if not exists(select 1 from toolbox_private.annual_calendar_snapshots s cross join lateral jsonb_array_elements(s.events) e where s.unit_id=current_setting('remove_test.unit')::uuid and e->>'event_key'='scoutbook:'||repeat('c',64)) then raise exception 'FAIL: live source altered';end if;
end;$$;
rollback;

-- Supplemental archive owner removal.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('remove_supp.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('remove_supp.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('remove_supp.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('remove_supp.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('remove_supp.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('remove_supp.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
do $$
declare y int:=current_setting('remove_supp.year')::int; v text; sid uuid; lo date:=make_date(y-2,8,1); d date:=make_date(y-2,9,1); live date:=make_date(y,9,1); ev jsonb; past jsonb;
begin
 foreach v in array array['everyone','adult_leaders','only_me'] loop
  sid:=current_setting('remove_supp.'||v)::uuid;
  ev:=jsonb_build_object('title','Upcoming '||v,'source','google','event_key','google:'||repeat('a',64),'starts_at',live::timestamp at time zone 'America/New_York','ends_at',(live+1)::timestamp at time zone 'America/New_York','all_day',true,'categories',jsonb_build_array('School Event'));
  past:=ev||jsonb_build_object('title','Old '||v,'event_key','google:'||repeat('b',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York');
  insert into toolbox_private.supplemental_calendar_sync(source_id,last_status,refreshed_at,window_start,window_end,events)
  values(sid,'updated',now()-interval '1 day',lo,(lo+interval '3 years')::date,jsonb_build_array(ev,past));
 end loop;
end;$$;
do $$
declare y int:=current_setting('remove_supp.year')::int;v text;sid uuid;ev jsonb;
begin
 foreach v in array array['everyone','adult_leaders','only_me'] loop
  sid:=current_setting('remove_supp.'||v)::uuid;
  select events->0 into ev from toolbox_private.supplemental_calendar_sync where source_id=sid;
  update toolbox_private.supplemental_calendar_sync set events=jsonb_build_array(ev),window_start=make_date(y-1,8,1),window_end=make_date(y+2,8,1),refreshed_at=now() where source_id=sid;
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('remove_supp.unit')::uuid;a uuid:=current_setting('remove_supp.admin')::uuid;y integer:=current_setting('remove_supp.year')::int;s uuid:=current_setting('remove_supp.only_me')::uuid;src text:='supplemental:'||s::text;k text:=src||':'||repeat('b',64);r jsonb;denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('remove_supp.admin2'),true);
 begin perform public.remove_toolbox_annual_archived_event(u,auth.uid(),src,y-2,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: nonowner remove';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,s,y-2,k,'outing');
 denied:=false;begin perform public.remove_toolbox_annual_archived_event(u,a,src,y,src||':'||repeat('a',64));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: live event removal';end if;
 denied:=false;begin perform public.remove_toolbox_annual_archived_event(u,a,src,y-2,'supplemental:'||current_setting('remove_supp.everyone')||':'||repeat('b',64));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-source remove';end if;
 if not public.remove_toolbox_annual_archived_event(u,a,src,y-2,k) then raise exception 'FAIL: owner removal';end if;
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y-2,false);
 if exists(select 1 from jsonb_array_elements(r) x cross join lateral jsonb_array_elements(x->'events') e where e->>'event_key'=k) then raise exception 'FAIL: removed archive visible';end if;
end;$$;
reset role;
do $$
declare s uuid:=current_setting('remove_supp.only_me')::uuid;
begin
 if exists(select 1 from toolbox_private.supplemental_calendar_event_types where source_id=s) then raise exception 'FAIL: removed override persists';end if;
 if not exists(select 1 from toolbox_private.supplemental_calendar_sync where source_id=s and jsonb_array_length(events)=1) then raise exception 'FAIL: live snapshot altered';end if;
 if (select count(*) from toolbox_private.supplemental_calendar_history)<>2 then raise exception 'FAIL: unrelated archives altered';end if;
end;$$;
rollback;
