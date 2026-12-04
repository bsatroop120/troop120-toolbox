-- 122B: override permissions, reschedule identity, reset and replaced-feed isolation.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text; y integer;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('type_test.unit',u::text,true);
 y:=toolbox_private.annual_scouting_year(now()+interval '2 days');
 perform set_config('type_test.year',y::text,true);
 perform set_config('type_test.moved_year',toolbox_private.annual_scouting_year(now()+interval '9 days')::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Type '||role_code_value);
  perform set_config('type_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Type '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('type_test.admin'),true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid; lo date; ev jsonb;
begin
 lo:=make_date(toolbox_private.annual_scouting_year(now())-1,8,1);
 ev:=jsonb_build_object('title','Fictional outing','source','scoutbook','event_key','scoutbook:'||repeat('a',64),'starts_at',now()+interval '2 days','ends_at',now()+interval '2 days 1 hour','all_day',false,'categories',jsonb_build_array('Outing'));
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
 values(u,'scoutbook',lo,(lo+interval '3 years')::date,jsonb_build_array(ev),now());
 update public.toolbox_scoutbook_calendar_events set events=jsonb_build_array(ev),refreshed_at=now() where unit_id=u;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid;y integer:=current_setting('type_test.year')::int;k text:='scoutbook:'||repeat('a',64);r jsonb;denied boolean:=false;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_calendar_event_types','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_annual_calendar_classified_year(uuid,text,integer)','EXECUTE') or has_function_privilege('anon','public.save_toolbox_annual_calendar_event_type(uuid,text,integer,text,text)','EXECUTE') then raise exception 'FAIL: override grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('type_test.scout'),true);
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if r is null or (r->>'can_manage_types')::boolean is distinct from false or (r->'events'->0)?'override_type' then raise exception 'FAIL: scout default';end if;
 begin perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: scout edit';end if;
 denied:=false;
 perform set_config('request.jwt.claim.sub',current_setting('type_test.outsider'),true);
 begin perform public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('type_test.admin'),true);
 r:=public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'fundraising');
 if r->>'override_type' is distinct from 'fundraising' then raise exception 'FAIL: save';end if;
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if (r->>'can_manage_types')::boolean is distinct from true or r->'events'->0->>'override_type' is distinct from 'fundraising' then raise exception 'FAIL: persisted override';end if;
 denied:=false;
 begin perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'bogus');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid type accepted';end if;
 denied:=false;
 begin perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,'scoutbook:'||repeat('b',64),'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unknown event accepted';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid;ev jsonb; t timestamptz:=now()+interval '1 second';
begin
 select events->0 into ev from toolbox_private.annual_calendar_snapshots where unit_id=u and source='scoutbook';
 ev:=ev||jsonb_build_object('title','Fictional renamed outing','starts_at',now()+interval '9 days','ends_at',now()+interval '9 days 1 hour');
 update toolbox_private.annual_calendar_snapshots set events=jsonb_build_array(ev),refreshed_at=t where unit_id=u and source='scoutbook';
 update public.toolbox_scoutbook_calendar_events set events=jsonb_build_array(ev),refreshed_at=t where unit_id=u;
 if not exists(select 1 from toolbox_private.annual_calendar_event_types where unit_id=u and last_event_end=(ev->>'ends_at')::timestamptz) then raise exception 'FAIL: override end time not updated';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid;y integer:=current_setting('type_test.moved_year')::int;k text:='scoutbook:'||repeat('a',64);r jsonb;denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('type_test.scout'),true);
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if r->'events'->0->>'override_type' is distinct from 'fundraising' or r->'events'->0->>'title' is distinct from 'Fictional renamed outing' then raise exception 'FAIL: reschedule persistence';end if;
 perform set_config('request.jwt.claim.sub',current_setting('type_test.admin'),true);
 perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,null);
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if r is null or (r->'events'->0)?'override_type' or r->'events'->0->'categories'->>0 is distinct from 'Outing' then raise exception 'FAIL: reset to source';end if;
 perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'outing');
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',false);
 if public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y) is not null then raise exception 'FAIL: hidden source read';end if;
 begin perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,k,'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden source edit';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456788',true);
 if public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y) is not null then raise exception 'FAIL: old feed visible';end if;
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.annual_calendar_event_types where unit_id=current_setting('type_test.unit')::uuid) then raise exception 'FAIL: old feed overrides retained';end if;
end;$$;
rollback;
