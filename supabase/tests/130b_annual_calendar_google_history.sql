-- 130B: legacy Google calendar history, visibility, reschedule, retention and replacement.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('google_history_test.unit',u::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Annual '||role_code_value);
  perform set_config('google_history_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Annual '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('google_history_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_google_calendar_history','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: direct history grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.admin'),true);
 perform public.save_toolbox_google_calendar_settings(u,'https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics',true);
 perform public.save_toolbox_rsvp_source_setting(u,'google',true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;y int:=current_setting('google_history_test.year')::int; oldlo date:=make_date(y-2,8,1);d date:=make_date(y-2,9,1); inside date:=make_date(y-1,9,1);t timestamptz:=now();ev jsonb;recent jsonb;moved jsonb;retained jsonb;scout jsonb;
begin
 ev:=jsonb_build_object('title','Fictional old Google event','source','google','event_key','google:'||repeat('a',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York','all_day',true);
 recent:=ev||jsonb_build_object('title','Fictional deleted in window','event_key','google:'||repeat('b',64),'starts_at',inside::timestamp at time zone 'America/New_York','ends_at',(inside+1)::timestamp at time zone 'America/New_York');
 moved:=ev||jsonb_build_object('title','Fictional rescheduled event','event_key','google:'||repeat('c',64));
 retained:=ev||jsonb_build_object('title','Fictional second archived event','event_key','google:'||repeat('d',64));
 scout:=ev||jsonb_build_object('title','Fictional Scoutbook event','source','scoutbook','event_key','scoutbook:'||repeat('a',64));
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
 values(u,'google',oldlo,(oldlo+interval '3 years')::date,jsonb_build_array(ev,recent,moved,retained),t-interval '1 day'),
 (u,'scoutbook',oldlo,(oldlo+interval '3 years')::date,jsonb_build_array(scout),t-interval '1 day');
 update public.toolbox_google_calendar_events set events='[]',refreshed_at=t-interval '1 day' where unit_id=u;
 update public.toolbox_scoutbook_calendar_events set events='[]',refreshed_at=t-interval '1 day' where unit_id=u;
 if exists(select 1 from toolbox_private.annual_google_calendar_history where unit_id=u) then raise exception 'FAIL: premature archive';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;y int:=current_setting('google_history_test.year')::int;
begin
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.admin'),true);
 perform public.save_toolbox_annual_calendar_event_type(u,'google',y-2,'google:'||repeat('a',64),'holiday');
end;$$;
reset role;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;y int:=current_setting('google_history_test.year')::int;lo date:=make_date(y-1,8,1); t timestamptz:=now(); moved jsonb;
begin
 select events->2 into moved from toolbox_private.annual_calendar_snapshots where unit_id=u and source='google';
 moved:=moved||jsonb_build_object('starts_at',t+interval '2 days','ends_at',t+interval '3 days');
 update toolbox_private.annual_calendar_snapshots set events=jsonb_build_array(moved),window_start=lo,window_end=(lo+interval '3 years')::date,refreshed_at=t where unit_id=u and source='google';
 update public.toolbox_google_calendar_events set events=jsonb_build_array(moved),refreshed_at=t where unit_id=u;
 if (select count(*) from toolbox_private.annual_google_calendar_history where unit_id=u)<>2 then raise exception 'FAIL: rollover capture count';end if;
 if exists(select 1 from toolbox_private.annual_google_calendar_history where unit_id=u and event_key in ('google:'||repeat('b',64),'google:'||repeat('c',64))) then raise exception 'FAIL: deleted or moved occurrence archived';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;a uuid:=current_setting('google_history_test.admin')::uuid;y int:=current_setting('google_history_test.year')::int;k text:='google:'||repeat('a',64);r jsonb;denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.scout'),true);
 r:=public.get_toolbox_annual_calendar_classified_year(u,'google',y-2);
 if (r->>'archive_count')::int is distinct from 2 or not exists(select 1 from jsonb_array_elements(r->'events') e where e->>'event_key'=k and e->>'override_type'='holiday' and (e->>'archived')::boolean) then raise exception 'FAIL: archived colors/read';end if;
 if r::text like '%Scoutbook%' then raise exception 'FAIL: source isolation';end if;
 begin perform public.remove_toolbox_annual_archived_event(u,auth.uid(),'google',y-2,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: scout removal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.outsider'),true);
 denied:=false;begin perform public.get_toolbox_annual_calendar_classified_year(u,'google',y-2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.save_toolbox_rsvp_source_setting(u,'google',false);
 if public.get_toolbox_annual_calendar_classified_year(u,'google',y-2) is not null then raise exception 'FAIL: hidden history';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'google',true);
 if not public.remove_toolbox_annual_archived_event(u,a,'google',y-2,k) then raise exception 'FAIL: owner archive removal';end if;
 r:=public.get_toolbox_annual_calendar_classified_year(u,'google',y-2);
 if (r->>'archive_count')::int is distinct from 1 then raise exception 'FAIL: remove only requested event';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;
begin
 if exists(select 1 from toolbox_private.annual_calendar_event_types where unit_id=u and event_key='google:'||repeat('a',64)) then raise exception 'FAIL: removed override retained';end if;
 if not exists(select 1 from toolbox_private.annual_calendar_history where unit_id=u and event_key='scoutbook:'||repeat('a',64)) then raise exception 'FAIL: unrelated Scoutbook archive altered';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;y int:=current_setting('google_history_test.year')::int;
begin
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.admin'),true);
 perform public.save_toolbox_google_calendar_settings(u,'https://calendar.google.com/calendar/ical/replacement%40example.invalid/private-abcdefghijklmnop/basic.ics',true);
 if public.get_toolbox_annual_calendar_classified_year(u,'google',y-2) is not null then raise exception 'FAIL: replaced feed exposed archive';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('google_history_test.unit')::uuid;y int:=current_setting('google_history_test.year')::int;d date:=make_date(y-2,9,1);ev jsonb;
begin
 if exists(select 1 from toolbox_private.annual_google_calendar_history where unit_id=u) or exists(select 1 from toolbox_private.annual_calendar_snapshots where unit_id=u and source='google') then raise exception 'FAIL: replaced Google source retained';end if;
 if not exists(select 1 from toolbox_private.annual_calendar_snapshots where unit_id=u and source='scoutbook') then raise exception 'FAIL: replaced Google source removed Scoutbook';end if;
 ev:=jsonb_build_object('title','Fictional retention fixture','source','google','event_key','google:'||repeat('e',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York','all_day',true);
 insert into toolbox_private.annual_google_calendar_history(unit_id,event_key,starts_at,ends_at,event,last_seen_at)
 values(u,ev->>'event_key',(ev->>'starts_at')::timestamptz,(ev->>'ends_at')::timestamptz,ev,now());
end;$$;
set local role authenticated;
do $$
begin
 perform set_config('request.jwt.claim.sub',current_setting('google_history_test.admin'),true);
 perform public.save_toolbox_annual_calendar_retention(current_setting('google_history_test.unit')::uuid,1);
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.annual_google_calendar_history where unit_id=current_setting('google_history_test.unit')::uuid) then raise exception 'FAIL: retention reduction';end if;
end;$$;
rollback;
