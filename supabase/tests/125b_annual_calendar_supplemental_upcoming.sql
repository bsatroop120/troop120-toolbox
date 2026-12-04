-- 125B: supplemental upcoming visibility, bounded summaries and date filtering.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('upcoming_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('upcoming_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('upcoming_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('upcoming_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('upcoming_test.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('upcoming_test.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
do $$
declare v text; sid uuid; y int:=current_setting('upcoming_test.year')::int; t timestamptz:=now(); ev jsonb; past jsonb; far jsonb;
begin
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  sid:=current_setting('upcoming_test.'||v)::uuid;
  ev:=jsonb_build_object('title','Upcoming '||v,'source','google','event_key','google:'||repeat('a',64),'starts_at',t+interval '1 day','ends_at',t+interval '2 days','all_day',false,'categories',jsonb_build_array('School Event'));
  past:=ev||jsonb_build_object('event_key','google:'||repeat('b',64),'title','Past '||v,'starts_at',t-interval '2 days','ends_at',t-interval '1 day');
  far:=ev||jsonb_build_object('event_key','google:'||repeat('c',64),'title','Far '||v,'starts_at',t+interval '549 days','ends_at',t+interval '550 days');
  insert into toolbox_private.supplemental_calendar_sync(source_id,last_status,refreshed_at,window_start,window_end,events)
  values(sid,'updated',t,make_date(y-1,8,1),make_date(y+2,8,1),jsonb_build_array(ev,past,far));
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('upcoming_test.unit')::uuid;who text;r jsonb;n int;denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_supplemental_calendar_upcoming(uuid)','EXECUTE') then raise exception 'FAIL: anon grant';end if;
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('upcoming_test.'||who),true);
  if who='outsider' then
   denied:=false;begin perform public.get_toolbox_supplemental_calendar_upcoming(u);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: outsider';end if;continue;
  end if;
  n:=case when who='admin' then 3 when who in ('admin2','leader') then 2 else 1 end;
  r:=public.get_toolbox_supplemental_calendar_upcoming(u);
  if jsonb_array_length(r->'events')<>n or (r->>'source_count')::int<>n or (r->>'truncated')::boolean or (r->>'needs_sync')::boolean then raise exception 'FAIL: scoped events %',who;end if;
  if r::text like '%Past %' or r::text like '%Far %' or r::text like '%disabled%' or r::text like '%abcdefghijklmnop%' or r::text like '%feed_url%' then raise exception 'FAIL: event window or secret';end if;
  if who<>'admin' and r::text like '%only_me%' then raise exception 'FAIL: private source leak %',who;end if;
  if who in ('parent','scout') and r::text like '%adult_leaders%' then raise exception 'FAIL: leader source leak %',who;end if;
  if (select count(distinct e->>'event_key') from jsonb_array_elements(r->'events') e)<>n then raise exception 'FAIL: source key collision';end if;
 end loop;
end;$$;
reset role;
-- Fixture: more than 500 upcoming rows in a single visible source.
update toolbox_private.supplemental_calendar_sync s set events=(select jsonb_agg(jsonb_build_object('title','Fictional event '||i,'source','google','event_key','google:'||lpad(to_hex(i),64,'0'),'starts_at',now()+i*interval '1 minute','ends_at',now()+(i+1)*interval '1 minute','all_day',false)) from generate_series(1,501) i)
where s.source_id=current_setting('upcoming_test.everyone')::uuid;
set local role authenticated;
do $$
declare r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('upcoming_test.scout'),true);
 r:=public.get_toolbox_supplemental_calendar_upcoming(current_setting('upcoming_test.unit')::uuid);
 if jsonb_array_length(r->'events')<>500 or (r->>'truncated')::boolean is distinct from true or r->'events'->0->>'title' is distinct from 'Fictional event 1' then raise exception 'FAIL: bounded and ordered summaries';end if;
end;$$;
reset role;
rollback;
