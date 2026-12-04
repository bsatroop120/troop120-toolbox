-- 126B: lazy refresh permissions, per-source cooldown and bounded historical rollover.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('auto_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('auto_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('auto_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('auto_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('auto_test.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('auto_test.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('auto_test.unit')::uuid; r jsonb; owner uuid:=current_setting('auto_test.admin')::uuid; sid uuid:=current_setting('auto_test.everyone')::uuid;
begin
 r:=public.claim_toolbox_supplemental_calendar_auto(u,current_setting('auto_test.outsider')::uuid);
 if r->>'status' is distinct from 'denied' or r?'feed_url' then raise exception 'FAIL: outsider auto';end if;
 r:=public.claim_toolbox_supplemental_calendar_auto(u,current_setting('auto_test.scout')::uuid);
 if r->>'status' is distinct from 'claimed' or r->>'source_id' is distinct from sid::text or r->>'owner_profile_id' is distinct from owner::text then raise exception 'FAIL: scout auto selection';end if;
 perform public.finish_toolbox_supplemental_calendar_refresh(u,sid,owner,(r->>'lease_id')::uuid,null);
 r:=public.claim_toolbox_supplemental_calendar_auto(u,current_setting('auto_test.parent')::uuid);
 if r->>'status' is distinct from 'cached' or r?'feed_url' then raise exception 'FAIL: cooldown or parent private access';end if;
 r:=public.claim_toolbox_supplemental_calendar_auto(u,current_setting('auto_test.leader')::uuid);
 if r->>'source_id' is distinct from current_setting('auto_test.adult_leaders') then raise exception 'FAIL: leader auto selection';end if;
 perform public.finish_toolbox_supplemental_calendar_refresh(u,(r->>'source_id')::uuid,owner,(r->>'lease_id')::uuid,null);
 r:=public.claim_toolbox_supplemental_calendar_auto(u,current_setting('auto_test.admin2')::uuid);
 if r->>'status' is distinct from 'cached' then raise exception 'FAIL: other admin private selection';end if;
 r:=public.claim_toolbox_supplemental_calendar_auto(u,owner);
 if r->>'source_id' is distinct from current_setting('auto_test.only_me') then raise exception 'FAIL: owner private auto selection';end if;
 perform public.finish_toolbox_supplemental_calendar_refresh(u,(r->>'source_id')::uuid,owner,(r->>'lease_id')::uuid,null);
end;$$;
reset role;
do $$
declare y int:=current_setting('auto_test.year')::int; v text; sid uuid; oldlo date:=make_date(y-2,8,1); newlo date:=make_date(y-1,8,1); d date:=make_date(y-2,9,1); ev jsonb; inside jsonb; moved jsonb; t timestamptz:=now();
begin
 foreach v in array array['everyone','adult_leaders','only_me'] loop
  sid:=current_setting('auto_test.'||v)::uuid;
  ev:=jsonb_build_object('title','Archived '||v,'source','google','event_key','google:'||repeat('a',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York','all_day',true);
  inside:=ev||jsonb_build_object('event_key','google:'||repeat('b',64),'title','Deleted within window','starts_at',(newlo+10)::timestamp at time zone 'America/New_York','ends_at',(newlo+11)::timestamp at time zone 'America/New_York');
  moved:=ev||jsonb_build_object('event_key','google:'||repeat('c',64),'title','Moved event');
  update toolbox_private.supplemental_calendar_sync set events=jsonb_build_array(ev,inside,moved),window_start=oldlo,window_end=(oldlo+interval '3 years')::date,refreshed_at=t-interval '1 day',last_status='updated' where source_id=sid;
  moved:=moved||jsonb_build_object('starts_at',t+interval '2 days','ends_at',t+interval '3 days');
  update toolbox_private.supplemental_calendar_sync set events=jsonb_build_array(moved),window_start=newlo,window_end=(newlo+interval '3 years')::date,refreshed_at=t where source_id=sid;
  if (select count(*) from toolbox_private.supplemental_calendar_history where source_id=sid)<>1 then raise exception 'FAIL: rollover, deletion or move';end if;
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('auto_test.unit')::uuid;y int:=current_setting('auto_test.year')::int-2; who text;r jsonb;n int;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_history','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_auto(uuid,uuid)','EXECUTE') then raise exception 'FAIL: archive grants';end if;
 foreach who in array array['admin','admin2','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('auto_test.'||who),true);
  n:=case when who='admin' then 3 when who in ('admin2','leader') then 2 else 1 end;
  r:=public.get_toolbox_supplemental_calendar_retained_year(u,y,false);
  if jsonb_array_length(r)<>n or (select count(*) from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where (e->>'archived')::boolean)<>n then raise exception 'FAIL: retained visibility %',who;end if;
  if who<>'admin' and r::text like '%Archived only_me%' then raise exception 'FAIL: private archive leaked';end if;
  r:=public.get_toolbox_supplemental_calendar_retained_year(u,y,true);
  if jsonb_array_length(r)<>1 or r->0->>'visibility' is distinct from 'everyone' or (r->0->>'archive_count')::int<>1 then raise exception 'FAIL: public archive';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('auto_test.admin2'),true);
 if public.remove_toolbox_supplemental_history_event(u,current_setting('auto_test.only_me')::uuid,'supplemental:'||current_setting('auto_test.only_me')||':'||repeat('a',64)) then raise exception 'FAIL: unauthorized archive removal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('auto_test.admin'),true);
 if not public.remove_toolbox_supplemental_history_event(u,current_setting('auto_test.everyone')::uuid,'supplemental:'||current_setting('auto_test.everyone')||':'||repeat('a',64)) then raise exception 'FAIL: owner archive removal';end if;
 perform public.save_toolbox_calendar_source(u,current_setting('auto_test.only_me')::uuid,'Fictional changed sharing',null,'everyone','school',true);
 r:=public.get_toolbox_supplemental_calendar_retained_year(u,y,true);
 if r::text like '%Archived only_me%' then raise exception 'FAIL: old private archive after sharing change';end if;
 perform public.save_toolbox_annual_calendar_retention(u,1);
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.supplemental_calendar_history) then raise exception 'FAIL: retention prune';end if;
end;$$;
rollback;
