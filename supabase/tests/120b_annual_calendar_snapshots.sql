-- 120B: annual read access, old snapshot isolation and atomic publication.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('annual_test.unit',u::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Annual '||role_code_value);
  perform set_config('annual_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Annual '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('annual_test.unit')::uuid;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_calendar_snapshots','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_annual_calendar_snapshot(uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_annual_calendar_refresh(uuid,text,uuid,uuid,boolean,jsonb,jsonb)','EXECUTE')
 then raise exception 'FAIL: annual grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('annual_test.admin'),true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('annual_test.unit')::uuid; a uuid:=current_setting('annual_test.admin')::uuid; claim jsonb; saved timestamptz;
 lo date; hi date; old_event jsonb; upcoming jsonb;
begin
 lo:=make_date(extract(year from now() at time zone 'America/New_York')::int-case when extract(month from now() at time zone 'America/New_York')<8 then 2 else 1 end,8,1);
 hi:=(lo+interval '3 years')::date;
 old_event:=jsonb_build_object('title','Fictional past meeting','source','scoutbook','event_key','scoutbook:'||repeat('a',64),'starts_at',now()-interval '3 days','ends_at',now()-interval '3 days'+interval '1 hour','all_day',false,'categories',jsonb_build_array('Troop Meeting'));
 upcoming:=jsonb_build_object('title','Fictional next outing','source','scoutbook','event_key','scoutbook:'||repeat('b',64),'starts_at',now()+interval '3 days','ends_at',now()+interval '3 days'+interval '1 hour','all_day',false);
 claim:=public.claim_toolbox_scoutbook_calendar_refresh(u,a,true);
 if claim->>'status'<>'claimed' then raise exception 'FAIL: claim';end if;
 saved:=public.finish_toolbox_annual_calendar_refresh(u,'scoutbook',a,(claim->>'lease_id')::uuid,true,jsonb_build_array(upcoming),jsonb_build_object('window_start',lo,'window_end',hi,'events',jsonb_build_array(old_event,upcoming)));
 if saved is null then raise exception 'FAIL: finish';end if;
 claim:=public.claim_toolbox_scoutbook_calendar_refresh(u,a,true);
 perform public.finish_toolbox_annual_calendar_refresh(u,'scoutbook',a,(claim->>'lease_id')::uuid,true,null,null);
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('annual_test.unit')::uuid;r jsonb;denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('annual_test.scout'),true);
 r:=public.get_toolbox_annual_calendar_snapshot(u,'scoutbook');
 if r is null or jsonb_array_length(r->'events')<>2 or r->'events'->0->>'title'<>'Fictional past meeting' then raise exception 'FAIL: historical snapshot missing after failed sync';end if;
 if not exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u and jsonb_array_length(events)=1 and events->0->>'title'='Fictional next outing') then raise exception 'FAIL: upcoming snapshot changed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('annual_test.outsider'),true);
 begin perform public.get_toolbox_annual_calendar_snapshot(u,'scoutbook');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('annual_test.admin'),true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',false);
 if public.get_toolbox_annual_calendar_snapshot(u,'scoutbook') is not null then raise exception 'FAIL: hidden source';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456788',true);
 if public.get_toolbox_annual_calendar_snapshot(u,'scoutbook') is not null then raise exception 'FAIL: former feed snapshot visible after URL change';end if;
end;$$;
reset role;
rollback;
