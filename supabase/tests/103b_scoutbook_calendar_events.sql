-- 103B: disposable fictional calendar, membership, credentials and meal plans.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('scoutbook_test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Calendar Patrol') returning id into p;
 perform set_config('scoutbook_test.patrol',p::text,true);
 foreach mode in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Calendar '||mode);
  perform set_config('scoutbook_test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Calendar '||mode,case when mode='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,mode);
  if mode='scout' then insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);end if;
 end loop;
 insert into public.toolbox_band_events(unit_id,events,refreshed_at)
 values(u,jsonb_build_array(jsonb_build_object('title','Fictional BAND Campout','event_url','fictional-band-calendar','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days')),now())
 on conflict(unit_id) do update set events=excluded.events;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at)
 values(u,true,jsonb_build_array(jsonb_build_object('title','Fictional Google Calendar','event_key','google:'||repeat('b',64),'source','google','starts_at',now()+interval '5 days','ends_at',now()+interval '6 days')),now())
 on conflict(unit_id) do update set enabled=excluded.enabled,events=excluded.events,refreshed_at=excluded.refreshed_at;
end; $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('scoutbook_test.unit')::uuid; r jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.scoutbook_calendar_settings','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','public.toolbox_scoutbook_calendar_events','SELECT')
 or has_table_privilege('authenticated','public.toolbox_scoutbook_calendar_events','INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_scoutbook_calendar_refresh(uuid,uuid,boolean)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_scoutbook_calendar_refresh(uuid,uuid,uuid,boolean,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_scoutbook_calendar_settings(uuid,text,boolean)','EXECUTE')
 then raise exception 'FAIL: calendar grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('scoutbook_test.admin'),true);
 denied:=false;
 begin perform public.save_toolbox_scoutbook_calendar_settings(u,'https://example.invalid/calendar.ics',true);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid feed accepted';end if;
 r:=public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 if not (r->>'configured')::boolean or not (r->>'enabled')::boolean or r::text like '%9876543210123456789%' then raise exception 'FAIL: settings or credential leakage';end if;
 perform set_config('request.jwt.claim.sub',current_setting('scoutbook_test.scout'),true);
 denied:=false;begin perform public.get_toolbox_scoutbook_calendar_settings(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Scout accessed settings';end if;
 denied:=false;begin perform public.save_toolbox_scoutbook_calendar_settings(u,null,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Scout disabled source';end if;
 if not exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u and enabled) then raise exception 'FAIL: member snapshot visibility';end if;
 perform set_config('request.jwt.claim.sub',current_setting('scoutbook_test.outsider'),true);
 if exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u) then raise exception 'FAIL: outsider snapshot visibility';end if;
end; $$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('scoutbook_test.unit')::uuid; admin uuid:=current_setting('scoutbook_test.admin')::uuid; scout uuid:=current_setting('scoutbook_test.scout')::uuid; r jsonb; l uuid; saved timestamptz;
begin
 r:=public.claim_toolbox_scoutbook_calendar_refresh(u,scout,true);
 if r->>'status'<>'denied' or r?'feed_url' then raise exception 'FAIL: Scout force refresh';end if;
 r:=public.claim_toolbox_scoutbook_calendar_refresh(u,admin,true);
 if r->>'status'<>'claimed' or not(r?'feed_url') then raise exception 'FAIL: service claim';end if;
 l:=(r->>'lease_id')::uuid;
 r:=public.claim_toolbox_scoutbook_calendar_refresh(u,scout,false);
 if r->>'status'<>'busy' or r?'feed_url' then raise exception 'FAIL: concurrent refresh';end if;
 saved:=public.finish_toolbox_scoutbook_calendar_refresh(u,admin,l,true,jsonb_build_array(jsonb_build_object('title','Fictional Scoutbook Campout','source','scoutbook','event_key','scoutbook:'||repeat('a',64),'starts_at',now()+interval '3 days','ends_at',now()+interval '4 days','event_url',null,'all_day',false)));
 if saved is null then raise exception 'FAIL: save snapshot';end if;
 r:=public.claim_toolbox_scoutbook_calendar_refresh(u,scout,false);
 if r->>'status'<>'cached' or r?'feed_url' then raise exception 'FAIL: cached refresh';end if;
 r:=public.claim_toolbox_scoutbook_calendar_refresh(u,admin,true);
 if r->>'status'<>'claimed' then raise exception 'FAIL: manual refresh';end if;
 perform public.finish_toolbox_scoutbook_calendar_refresh(u,admin,(r->>'lease_id')::uuid,true,null);
end; $$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('scoutbook_test.unit')::uuid; p uuid:=current_setting('scoutbook_test.patrol')::uuid; token uuid:=gen_random_uuid(); r jsonb; plan_id uuid;
 payload jsonb:=jsonb_build_object('roster_required',true,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Pancakes','duties','{}'::jsonb)),'daily_duties','[]'::jsonb,'shoppers',jsonb_build_array(null::text,null::text),'shopping','[]'::jsonb,'attending',6);
begin
 perform set_config('request.jwt.claim.sub',current_setting('scoutbook_test.scout'),true);
 if not exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u and jsonb_array_length(events)=1) then raise exception 'FAIL: failed sync lost snapshot';end if;
 if not exists(select 1 from public.toolbox_band_events where unit_id=u and events->0->>'event_url'='fictional-band-calendar') then raise exception 'FAIL: BAND changed';end if;
 r:=public.manage_toolbox_meal_lock(u,p,token,'acquire');
 if not (r->>'mine')::boolean then raise exception 'FAIL: acquire meal lock';end if;
 r:=public.save_toolbox_locked_meal_plan(u,null,0,p,'scoutbook:'||repeat('a',64),payload,token);
 if r->>'event_title'<>'Fictional Scoutbook Campout' then raise exception 'FAIL: Scoutbook meal event';end if;
 plan_id:=(r->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('scoutbook_test.admin'),true);
 r:=public.save_toolbox_scoutbook_calendar_settings(u,null,false);
 if (r->>'enabled')::boolean or not (r->>'configured')::boolean then raise exception 'FAIL: disable source';end if;
 if exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u and jsonb_array_length(events)>0) then raise exception 'FAIL: disable clears cache';end if;
 if not exists(select 1 from public.toolbox_google_calendar_events where unit_id=u and enabled and events->0->>'title'='Fictional Google Calendar') then raise exception 'FAIL: Google snapshot changed';end if;
 if not exists(select 1 from public.toolbox_meal_plans where id=plan_id and event_key='scoutbook:'||repeat('a',64)) then raise exception 'FAIL: disabled source deleted plan';end if;
end; $$;
reset role;
rollback;
