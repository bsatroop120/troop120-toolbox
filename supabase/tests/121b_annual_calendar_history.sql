-- 121B: archive retention, reconciliation and isolation in disposable PostgreSQL.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('archive_test.unit',u::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Archive '||role_code_value);
  perform set_config('archive_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Archive '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('archive_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('archive_test.admin'),true);
 if public.get_toolbox_annual_calendar_retention(u)<>5 then raise exception 'FAIL: retention default';end if;
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('archive_test.unit')::uuid; t timestamptz:=now(); prior timestamptz:=now()-interval '20 days'; y integer; lo date; h date; old_event jsonb; removed jsonb; moved jsonb; future jsonb; old_key text:='scoutbook:'||repeat('a',64); recent_key text:='scoutbook:'||repeat('b',64); moved_key text:='scoutbook:'||repeat('c',64); expired_key text:='scoutbook:'||repeat('d',64);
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
 perform set_config('archive_test.old_year',toolbox_private.annual_scouting_year((old_event->>'starts_at')::timestamptz)::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('archive_test.unit')::uuid; y integer:=current_setting('archive_test.old_year')::integer; r jsonb; denied boolean:=false;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_calendar_history','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_annual_calendar_year(uuid,text,integer)','EXECUTE') then raise exception 'FAIL: archive grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('archive_test.scout'),true);
 r:=public.get_toolbox_annual_calendar_year(u,'scoutbook',y);
 if r is null or (r->>'archive_count')::integer<>1 or not exists(select 1 from jsonb_array_elements(r->'events') e where e->>'title'='Fictional old trip' and (e->>'archived')::boolean) then raise exception 'FAIL: archived year read';end if;
 begin perform public.save_toolbox_annual_calendar_retention(u,2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: scout retention edit';end if;
 denied:=false;
 perform set_config('request.jwt.claim.sub',current_setting('archive_test.outsider'),true);
 begin perform public.get_toolbox_annual_calendar_year(u,'scoutbook',y);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider archive read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('archive_test.admin'),true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',false);
 if public.get_toolbox_annual_calendar_year(u,'scoutbook',y) is not null then raise exception 'FAIL: hidden archive';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
 if not public.remove_toolbox_annual_history_event(u,'scoutbook:'||repeat('a',64)) then raise exception 'FAIL: admin remove';end if;
 if (public.get_toolbox_annual_calendar_year(u,'scoutbook',y)->>'archive_count')::integer<>0 then raise exception 'FAIL: removed archive visible';end if;
 if public.save_toolbox_annual_calendar_retention(u,3) is distinct from 3 then raise exception 'FAIL: retention save result';end if;
 -- A STABLE read in the same SQL expression as a write can see its original snapshot.
 if public.get_toolbox_annual_calendar_retention(u) is distinct from 3 then raise exception 'FAIL: persisted retention';end if;
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456788',true);
 if public.get_toolbox_annual_calendar_year(u,'scoutbook',y) is not null then raise exception 'FAIL: prior feed remains visible';end if;
end;$$;
reset role;
rollback;
