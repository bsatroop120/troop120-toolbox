-- 128B: supplemental classification ownership, stable identity, archive and print isolation.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('stype_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('stype_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('stype_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('stype_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('stype_test.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('stype_test.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
do $$
declare y int:=current_setting('stype_test.year')::int; v text; sid uuid; lo date:=make_date(y-2,8,1); d date:=make_date(y-2,9,1); live date:=make_date(y,9,1); ev jsonb; past jsonb;
begin
 foreach v in array array['everyone','adult_leaders','only_me'] loop
  sid:=current_setting('stype_test.'||v)::uuid;
  ev:=jsonb_build_object('title','Upcoming '||v,'source','google','event_key','google:'||repeat('a',64),'starts_at',live::timestamp at time zone 'America/New_York','ends_at',(live+1)::timestamp at time zone 'America/New_York','all_day',true,'categories',jsonb_build_array('School Event'));
  past:=ev||jsonb_build_object('title','Old '||v,'event_key','google:'||repeat('b',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York');
  insert into toolbox_private.supplemental_calendar_sync(source_id,last_status,refreshed_at,window_start,window_end,events)
  values(sid,'updated',now()-interval '1 day',lo,(lo+interval '3 years')::date,jsonb_build_array(ev,past));
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('stype_test.unit')::uuid; a uuid:=current_setting('stype_test.admin')::uuid; y int:=current_setting('stype_test.year')::int; pub uuid:=current_setting('stype_test.everyone')::uuid; priv uuid:=current_setting('stype_test.only_me')::uuid; k text; who text;r jsonb;denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_event_types','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_classified_year(uuid,integer,boolean)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_supplemental_calendar_event_type(uuid,uuid,uuid,integer,text,text)','EXECUTE') then raise exception 'FAIL: override grants';end if;
 foreach who in array array['scout','parent','leader','admin2','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('stype_test.'||who),true);
  denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,auth.uid(),pub,y,'supplemental:'||pub::text||':'||repeat('a',64),'holiday');exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: nonowner edit %',who;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',a::text,true);
 k:='supplemental:'||pub::text||':'||repeat('a',64);
 r:=public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y,k,'holiday');
 if r->>'event_key' is distinct from k or r->>'override_type' is distinct from 'holiday' then raise exception 'FAIL: save override';end if;
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,priv,y,'supplemental:'||priv::text||':'||repeat('a',64),'outing');
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y-2,'supplemental:'||pub::text||':'||repeat('b',64),'fundraising');
 denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y,'supplemental:'||priv::text||':'||repeat('a',64),'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-source key';end if;
 denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y,k,'bogus');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid type';end if;
 denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y,'supplemental:'||pub::text||':'||repeat('c',64),'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: nonexistent event';end if;
 denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,current_setting('stype_test.admin2')::uuid,pub,y,k,'holiday');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: mismatched expected actor';end if;
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y,false);
 if (select e->>'override_type' from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where s->>'id'=pub::text) is distinct from 'holiday' then raise exception 'FAIL: public override saved';end if;
 if (select e->>'override_type' from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where s->>'id'=priv::text) is distinct from 'outing' then raise exception 'FAIL: private override saved';end if;
 if exists(select 1 from jsonb_array_elements(r) s where (s->>'can_manage_types')::boolean is distinct from true) then raise exception 'FAIL: owner controls';end if;
 perform set_config('request.jwt.claim.sub',current_setting('stype_test.scout'),true);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y,false);
 if jsonb_array_length(r)<>1 or r->0->'events'->0->>'override_type' is distinct from 'holiday' or (r->0->>'can_manage_types')::boolean is distinct from false then raise exception 'FAIL: shared classification read';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y,true);
 if jsonb_array_length(r)<>1 or r->0->'events'->0->>'override_type' is distinct from 'holiday' or (r->0->>'can_manage_types')::boolean is distinct from false then raise exception 'FAIL: print classification isolation';end if;
end;$$;
reset role;
-- A successful snapshot crosses the rolling window boundary and moves the
-- live occurrence to the next scouting year without changing the provider UID.
do $$
declare y int:=current_setting('stype_test.year')::int; sid uuid:=current_setting('stype_test.everyone')::uuid; ev jsonb; d date:=make_date(y+1,9,1);
begin
 select events->0 into ev from toolbox_private.supplemental_calendar_sync where source_id=sid;
 ev:=ev||jsonb_build_object('title','Rescheduled school event','starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York');
 update toolbox_private.supplemental_calendar_sync set events=jsonb_build_array(ev),window_start=make_date(y-1,8,1),window_end=make_date(y+2,8,1),refreshed_at=now() where source_id=sid;
 if (select count(*) from toolbox_private.supplemental_calendar_history where source_id=sid)<>1 then raise exception 'FAIL: fixture archive rollover';end if;
 if not exists(select 1 from toolbox_private.supplemental_calendar_event_types where source_id=sid and event_type='holiday' and last_ends_at=(ev->>'ends_at')::timestamptz) then raise exception 'FAIL: override date refresh';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('stype_test.unit')::uuid; a uuid:=current_setting('stype_test.admin')::uuid;y int:=current_setting('stype_test.year')::int;pub uuid:=current_setting('stype_test.everyone')::uuid;priv uuid:=current_setting('stype_test.only_me')::uuid;r jsonb; item jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y+1,false);
 select e into item from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where s->>'id'=pub::text;
 if item->>'override_type' is distinct from 'holiday' or item->>'title' is distinct from 'Rescheduled school event' then raise exception 'FAIL: moved classification';end if;
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y-2,false);
 select e into item from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where s->>'id'=pub::text;
 if item->>'override_type' is distinct from 'fundraising' or (item->>'archived')::boolean is distinct from true then raise exception 'FAIL: archived classification';end if;
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y-2,'supplemental:'||pub::text||':'||repeat('b',64),'council');
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y-2,true);
 if r->0->'events'->0->>'override_type' is distinct from 'council' then raise exception 'FAIL: archived edit in public print';end if;
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y+1,'supplemental:'||pub::text||':'||repeat('a',64),null);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y+1,true);
 if (r->0->'events'->0)?'override_type' or r->0->'events'->0->'categories'->>0 is distinct from 'School Event' then raise exception 'FAIL: reset automatic';end if;
 perform public.save_toolbox_calendar_source(u,pub,'Fictional disabled',null,'everyone','school',false);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y-2,false);
 if exists(select 1 from jsonb_array_elements(r) s where s->>'id'=pub::text) then raise exception 'FAIL: disabled classification visible';end if;
 denied:=false;begin perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y-2,'supplemental:'||pub::text||':'||repeat('b',64),'school');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: disabled edit';end if;
 perform public.save_toolbox_calendar_source(u,pub,'Fictional reenabled',null,'everyone','school',true);
 perform public.save_toolbox_annual_calendar_retention(u,1);
 perform public.save_toolbox_calendar_source(u,priv,'Fictional widened',null,'everyone','school',true);
 r:=public.get_toolbox_supplemental_calendar_classified_year(u,y,true);
 if exists(select 1 from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where s->>'id'=priv::text and e?'override_type') then raise exception 'FAIL: previous private type shared';end if;
 perform public.save_toolbox_supplemental_calendar_event_type(u,a,pub,y+1,'supplemental:'||pub::text||':'||repeat('a',64),'school');
 perform public.save_toolbox_calendar_source(u,pub,'Fictional replacement','https://calendar.google.com/calendar/ical/another%40example.invalid/public/basic.ics','everyone','school',true);
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.supplemental_calendar_event_types) then raise exception 'FAIL: retired, reshared or replaced overrides retained';end if;
end;$$;
rollback;
