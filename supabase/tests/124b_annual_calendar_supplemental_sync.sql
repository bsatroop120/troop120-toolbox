-- 124B: service lease, authorized event reads, public-only export, failures and replacement.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('sync_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('sync_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('sync_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sync_test.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('sync_test.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;a uuid:=current_setting('sync_test.admin')::uuid;sid uuid; r jsonb; v text; k uuid; y int:=current_setting('sync_test.year')::int; lo date:=make_date(y-1,8,1); d date:=make_date(y,9,1); ev jsonb; snapshot jsonb;
begin
 sid:=current_setting('sync_test.only_me')::uuid;
 r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,current_setting('sync_test.admin2')::uuid);
 if r->>'status' is distinct from 'denied' or r?'feed_url' then raise exception 'FAIL: nonowner claim';end if;
 r:=public.claim_toolbox_supplemental_calendar_refresh(u,current_setting('sync_test.disabled')::uuid,a);
 if r->>'status' is distinct from 'disabled' or r?'feed_url' then raise exception 'FAIL: disabled claim';end if;
 foreach v in array array['everyone','adult_leaders','only_me'] loop
  sid:=current_setting('sync_test.'||v)::uuid;
  r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,a);
  if r->>'status' is distinct from 'claimed' or r->>'feed_url' not like '%private-abcdefghijklmnop/basic.ics' then raise exception 'FAIL: initial claim';end if;
  k:=(r->>'lease_id')::uuid;
  r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,a);
  if r->>'status' is distinct from 'busy' or r?'feed_url' then raise exception 'FAIL: concurrent lease';end if;
  ev:=jsonb_build_object('title','Fictional event '||v,'source','google','event_key','google:'||repeat('a',64),'starts_at',d::timestamp at time zone 'America/New_York','ends_at',(d+1)::timestamp at time zone 'America/New_York','all_day',true,'categories',jsonb_build_array('School Event'));
  snapshot:=jsonb_build_object('window_start',lo,'window_end',(lo+interval '3 years')::date,'events',jsonb_build_array(ev));
  r:=public.finish_toolbox_supplemental_calendar_refresh(u,sid,a,gen_random_uuid(),snapshot);
  if r->>'status' is distinct from 'stale' then raise exception 'FAIL: wrong lease';end if;
  r:=public.finish_toolbox_supplemental_calendar_refresh(u,sid,a,k,snapshot);
  if r->>'status' is distinct from 'updated' or (r->>'event_count')::int is distinct from 1 then raise exception 'FAIL: publication';end if;
  r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,a);
  if r->>'status' is distinct from 'backoff' or r?'feed_url' then raise exception 'FAIL: cooldown';end if;
 end loop;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;y int:=current_setting('sync_test.year')::int;who text; r jsonb;n int;denied boolean;
begin
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sync_test.'||who),true);
  if who='outsider' then
   denied:=false;begin perform public.get_toolbox_supplemental_calendar_year(u,y,false);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: outsider reads';end if;
   continue;
  end if;
  n:=case when who='admin' then 3 when who in ('admin2','leader') then 2 else 1 end;
  r:=public.get_toolbox_supplemental_calendar_year(u,y,false);
  if jsonb_array_length(r)<>n or r::text like '%abcdefghijklmnop%' or r::text like '%feed_url%' then raise exception 'FAIL: scoped event count or secret %',who;end if;
  if who<>'admin' and r::text like '%Fictional event only_me%' then raise exception 'FAIL: private event leaked %',who;end if;
  if who in ('parent','scout') and r::text like '%Fictional event adult_leaders%' then raise exception 'FAIL: leader event leaked %',who;end if;
  if (select count(distinct e->>'event_key') from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e)<>n then raise exception 'FAIL: cross-source ID collision';end if;
  if exists(select 1 from jsonb_array_elements(r) s cross join lateral jsonb_array_elements(s->'events') e where e->>'default_type' is distinct from 'school' or e->>'source' is distinct from 'supplemental:'||(s->>'id')) then raise exception 'FAIL: classification or source identity';end if;
  r:=public.get_toolbox_supplemental_calendar_year(u,y,true);
  if jsonb_array_length(r)<>1 or r->0->>'visibility' is distinct from 'everyone' or r::text like '%only_me%' or r::text like '%adult_leaders%' then raise exception 'FAIL: public-only export %',who;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('sync_test.admin2'),true);
 r:=public.get_toolbox_calendar_sources_sync_status(u);
 if jsonb_array_length(r)<>3 or r::text like '%'||current_setting('sync_test.only_me')||'%' then raise exception 'FAIL: private status leak';end if;
end;$$;
reset role;
-- Simulate elapsed cooldown in disposable DB, without waiting or contacting provider.
update toolbox_private.supplemental_calendar_sync set last_attempt_at=clock_timestamp()-interval '10 minutes' where source_id=current_setting('sync_test.only_me')::uuid;
set local role service_role;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;a uuid:=current_setting('sync_test.admin')::uuid;sid uuid:=current_setting('sync_test.only_me')::uuid;r jsonb;k uuid;denied boolean:=false;
begin
 r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,a);k:=(r->>'lease_id')::uuid;
 if k is null then raise exception 'FAIL: second claim';end if;
 begin perform public.finish_toolbox_supplemental_calendar_refresh(u,sid,a,k,'{"window_start":"2000-08-01","window_end":"2003-08-01","events":[]}'::jsonb);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid window accepted';end if;
 r:=public.finish_toolbox_supplemental_calendar_refresh(u,sid,a,k,null);
 if r->>'status' is distinct from 'failed' or r->>'refreshed_at' is null then raise exception 'FAIL: failed refresh';end if;
 r:=public.claim_toolbox_supplemental_calendar_refresh(u,sid,a);
 if r->>'status' is distinct from 'backoff' then raise exception 'FAIL: failure backoff';end if;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;y int:=current_setting('sync_test.year')::int;sid uuid:=current_setting('sync_test.only_me')::uuid;r jsonb;item jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('sync_test.admin'),true);
 r:=public.get_toolbox_supplemental_calendar_year(u,y,false);
 select e into item from jsonb_array_elements(r) e where e->>'id'=sid::text;
 if item->>'sync_status' is distinct from 'failed' or item->'events'->0->>'title' is distinct from 'Fictional event only_me' then raise exception 'FAIL: last success not retained';end if;
 perform public.save_toolbox_calendar_source(u,sid,'Fictional only_me',null,'only_me','school',false);
 r:=public.get_toolbox_supplemental_calendar_year(u,y,false);
 if jsonb_array_length(r)<>2 then raise exception 'FAIL: disabled event visibility';end if;
 perform public.save_toolbox_calendar_source(u,sid,'Fictional only_me',null,'only_me','school',true);
 r:=public.get_toolbox_supplemental_calendar_year(u,y,false);
 if r::text not like '%Fictional event only_me%' then raise exception 'FAIL: reenable cache';end if;
end;$$;
reset role;
update toolbox_private.supplemental_calendar_sync set last_attempt_at=clock_timestamp()-interval '10 minutes' where source_id=current_setting('sync_test.only_me')::uuid;
set local role service_role;
do $$
declare r jsonb;
begin
 r:=public.claim_toolbox_supplemental_calendar_refresh(current_setting('sync_test.unit')::uuid,current_setting('sync_test.only_me')::uuid,current_setting('sync_test.admin')::uuid);
 if r->>'status' is distinct from 'claimed' then raise exception 'FAIL: lease before replacement';end if;
 perform set_config('sync_test.old_lease',r->>'lease_id',true);
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('sync_test.unit')::uuid;y int:=current_setting('sync_test.year')::int;sid uuid:=current_setting('sync_test.only_me')::uuid;r jsonb;item jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('sync_test.admin'),true);
 perform public.save_toolbox_calendar_source(u,sid,'Fictional replacement','https://calendar.google.com/calendar/ical/replacement%40example.invalid/public/basic.ics','only_me','school',true);
 r:=public.get_toolbox_supplemental_calendar_year(u,y,false);
 select e into item from jsonb_array_elements(r) e where e->>'id'=sid::text;
 if item->>'sync_status' is distinct from 'never' or jsonb_array_length(item->'events')<>0 then raise exception 'FAIL: replaced feed snapshot';end if;
end;$$;
reset role;
set local role service_role;
do $$
declare r jsonb;
begin
 r:=public.finish_toolbox_supplemental_calendar_refresh(current_setting('sync_test.unit')::uuid,current_setting('sync_test.only_me')::uuid,current_setting('sync_test.admin')::uuid,current_setting('sync_test.old_lease')::uuid,null);
 if r->>'status' is distinct from 'stale' then raise exception 'FAIL: superseded lease';end if;
end;$$;
reset role;
rollback;
