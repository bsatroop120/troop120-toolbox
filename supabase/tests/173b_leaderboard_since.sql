-- Disposable accounts: combined standings, privacy, ties and idempotence.
begin;
do $$
declare u uuid; other_unit uuid; a uuid; m uuid; sid uuid; kind text; role_name text;
begin
 insert into public.units(name,slug) values('Race combined fixture','race-combined-'||gen_random_uuid()::text) returning id into u;
 insert into public.units(name,slug) values('Race other fixture','race-other-'||gen_random_uuid()::text) returning id into other_unit;
 perform set_config('lr2.unit',u::text,true);perform set_config('lr2.other',other_unit::text,true);
 foreach kind in array array['scout','adult','system','inactive','outsider'] loop
  a:=gen_random_uuid();sid:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,initcap(kind)||' Fixture');
  insert into public.members(unit_id,display_name,member_type,active)
  values(case when kind='outsider' then other_unit else u end,initcap(kind)||' Fixture',case when kind='scout' then 'youth' else 'adult' end,kind<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,case when kind='outsider' then other_unit else u end,m);
  role_name:=case when kind='scout' then 'scout' when kind='system' then 'admin' else 'parent' end;
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,case when kind='outsider' then other_unit else u end,role_name);
  if kind='adult' then insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'leader');end if;
  if kind='system' then insert into toolbox_private.permanent_administrator(unit_id,profile_id) values(u,a);end if;
  insert into auth.sessions(id,user_id,created_at) values(sid,a,clock_timestamp());
  perform set_config('lr2.'||kind,a::text,true);perform set_config('lr2.session_'||kind,sid::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lr2.unit')::uuid; other_unit uuid:=current_setting('lr2.other')::uuid;
 today date:=(statement_timestamp() at time zone 'America/New_York')::date;v jsonb; who text; denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_login_race_v2(uuid,text,date,boolean)','EXECUTE')
 or has_function_privilege('anon','toolbox_private.read_login_race_v2(uuid,text,date,boolean)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.login_race_events','SELECT,INSERT,UPDATE,DELETE')
 then raise exception 'FAIL: raw or anonymous access';end if;
 foreach who in array array['scout','adult','system','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lr2.'||who),true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr2.'||who),'session_id',current_setting('lr2.session_'||who))::text,true);
  if who in ('scout','adult') then
   if not public.record_toolbox_login_race(u) or not public.record_toolbox_login_race(u) then raise exception 'FAIL: active participant %',who;end if;
  else
   if public.record_toolbox_login_race(u) then raise exception 'FAIL: ineligible scorer %',who;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lr2.scout'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr2.scout'),'session_id',current_setting('lr2.session_scout'))::text,true);
 v:=public.get_toolbox_login_race_v2(u,'day',today);
 if jsonb_array_length(v->'rows') is distinct from 1 or v->'rows'->0->>'member_type' is distinct from 'youth' or (v->'mine'->>'count')::int is distinct from 1 then raise exception 'FAIL: unchecked default';end if;
 v:=public.get_toolbox_login_race_v2(u,'day',today,true);
 if jsonb_array_length(v->'rows') is distinct from 2 or (v->'rows'->0->>'rank')::int is distinct from 1 or (v->'rows'->1->>'rank')::int is distinct from 1 then raise exception 'FAIL: combined ties or exclusions';end if;
 if (select count(*) from jsonb_array_elements(v->'rows') as e where e->>'member_type'='adult' and (e->>'count')::int=1)<>1 then raise exception 'FAIL: adult dual-role duplication';end if;
 if jsonb_array_length(public.get_toolbox_login_race(u,'day',today)->'rows') is distinct from 1 then raise exception 'FAIL: legacy Scout-only read changed';end if;
 denied:=false;begin perform public.get_toolbox_login_race_v2(other_unit,'week',null,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit access';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr2.scout'),'session_id',current_setting('lr2.session_adult'))::text,true);
 denied:=false;begin perform public.get_toolbox_login_race_v2(u,'week',null,true);exception when insufficient_privilege then denied:=true;end;
 if not denied or public.record_toolbox_login_race(u) then raise exception 'FAIL: mismatched session';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lr2.adult'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr2.adult'),'session_id',current_setting('lr2.session_adult'))::text,true);
 if public.get_toolbox_login_race_v2(u,'month',null,false)->'mine' is distinct from 'null'::jsonb
 or (public.get_toolbox_login_race_v2(u,'week',null,true)->'mine'->>'count')::int is distinct from 1 then raise exception 'FAIL: adult rank scope';end if;
end;$$;
reset role;

-- Only the fictional unit above is populated. Boundary records represent
-- a session before the start, at midnight on the start, a subsequent day,
-- and exactly at tomorrow's midnight, respectively.
insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
select current_setting('lr2.unit')::uuid,current_setting('lr2.scout')::uuid,gen_random_uuid(),
 (((now() at time zone 'America/New_York')::date + offset_days)::timestamp at time zone 'America/New_York')
from unnest(array[-3,-2,-1,1]) as d(offset_days);
insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
values(current_setting('lr2.unit')::uuid,current_setting('lr2.adult')::uuid,gen_random_uuid(),
 (((now() at time zone 'America/New_York')::date-2)::timestamp at time zone 'America/New_York'));
set local role authenticated;
do $$
declare u uuid:=current_setting('lr2.unit')::uuid;
 today date:=(now() at time zone 'America/New_York')::date; v jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lr2.scout'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr2.scout'),'session_id',current_setting('lr2.session_scout'))::text,true);
 v:=public.get_toolbox_login_race_v2(u,'since',today-2);
 if v->>'start' is distinct from (today-2)::text or v->>'end' is distinct from today::text
 or (v->'mine'->>'count')::int is distinct from 3 or jsonb_array_length(v->'rows') is distinct from 1 then
 raise exception 'FAIL: inclusive start-to-today range or Scout-only default';end if;
 v:=public.get_toolbox_login_race_v2(u,'since',today-2,true);
 if jsonb_array_length(v->'rows') is distinct from 2
 or (select (e->>'count')::int from jsonb_array_elements(v->'rows') e where e->>'member_type'='adult') is distinct from 2 then
 raise exception 'FAIL: adults in date range';end if;
 v:=public.get_toolbox_login_race_v2(u,'since',today,false);
 if (v->'mine'->>'count')::int is distinct from 1 or v->>'start' is distinct from today::text or v->>'end' is distinct from today::text then raise exception 'FAIL: since today';end if;
 v:=public.get_toolbox_login_race_v2(u,'day',today-2);
 if (v->'mine'->>'count')::int is distinct from 1 or v->>'end' is distinct from (today-2)::text then raise exception 'FAIL: legacy one-day range';end if;
 denied:=false;begin perform public.get_toolbox_login_race_v2(u,'since',today+1,true);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future start';end if;
 denied:=false;begin perform public.get_toolbox_login_race_v2(u,'since',null,true);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: missing start';end if;
 denied:=false;begin perform public.get_toolbox_login_race_v2(current_setting('lr2.other')::uuid,'since',today-2,true);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit range access';end if;
end;$$;
reset role;
rollback;
