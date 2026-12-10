-- Isolated fictional Login Race accounts; roll back all fixture changes.
begin;
do $$
declare u uuid; other_unit uuid; a uuid; m uuid; sid uuid; kind text;
 today date:=(now() at time zone 'America/New_York')::date;
begin
 insert into public.units(name,slug) values('Race fixture','race-fixture-'||gen_random_uuid()::text) returning id into u;
 insert into public.units(name,slug) values('Other race fixture','race-other-'||gen_random_uuid()::text) returning id into other_unit;
 perform set_config('lr.unit',u::text,true);perform set_config('lr.other',other_unit::text,true);
 update toolbox_private.login_race_settings set tracking_started_at=now()-interval '8 days';
 foreach kind in array array['first','second','adult','inactive','outsider'] loop
  a:=gen_random_uuid();sid:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Race fixture '||kind);
  insert into auth.sessions(id,user_id,created_at) values(sid,a,now());
  perform set_config('lr.'||kind,a::text,true);perform set_config('lr.session_'||kind,sid::text,true);
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when kind='outsider' then other_unit else u end,initcap(kind)||' Fixture',case when kind='adult' then 'adult' else 'youth' end,kind<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,case when kind='outsider' then other_unit else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,case when kind='outsider' then other_unit else u end,case when kind='adult' then 'parent' else 'scout' end);
  perform set_config('lr.member_'||kind,m::text,true);
 end loop;
 a:=current_setting('lr.first')::uuid;sid:=gen_random_uuid();
 insert into auth.sessions(id,user_id,created_at) values(sid,a,now());
 perform set_config('lr.first_second_session',sid::text,true);
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
 values(u,a,gen_random_uuid(),((today-1)::timestamp+interval '23 hours 59 minutes') at time zone 'America/New_York');
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lr.unit')::uuid; other_unit uuid:=current_setting('lr.other')::uuid;
 a uuid:=current_setting('lr.first')::uuid; sid uuid:=current_setting('lr.session_first')::uuid;
 today date:=(now() at time zone 'America/New_York')::date;v jsonb;who text;denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.login_race_events','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_login_race(uuid,text,date)','EXECUTE')
 or has_function_privilege('anon','public.record_toolbox_login_race(uuid)','EXECUTE') then raise exception 'FAIL: raw or anonymous access';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sid)::text,true);
 if not public.record_toolbox_login_race(u) or not public.record_toolbox_login_race(u) then raise exception 'FAIL: valid session';end if;
 v:=public.get_toolbox_login_race(u,'day',today);
 if (v->'mine'->>'count')::int is distinct from 1 or (v->'mine'->>'rank')::int is distinct from 1 then raise exception 'FAIL: session deduplication';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',current_setting('lr.first_second_session'))::text,true);
 if not public.record_toolbox_login_race(u) then raise exception 'FAIL: second login';end if;
 v:=public.get_toolbox_login_race(u,'day',today);
 if (v->'mine'->>'count')::int is distinct from 2 then raise exception 'FAIL: new session not counted';end if;
 if (public.get_toolbox_login_race(u,'day',today-1)->'mine'->>'count')::int is distinct from 1 then raise exception 'FAIL: Eastern date boundary';end if;
 v:=public.get_toolbox_login_race(u,'week',null);
 if v->>'start' is distinct from date_trunc('week',today::timestamp)::date::text or coalesce((v->'mine'->>'count')::int,0)<2 then raise exception 'FAIL: week';end if;
 v:=public.get_toolbox_login_race(u,'month',null);
 if v->>'start' is distinct from date_trunc('month',today::timestamp)::date::text or coalesce((v->'mine'->>'count')::int,0)<2 then raise exception 'FAIL: month';end if;
 denied:=false;begin perform public.get_toolbox_login_race(other_unit,'week',null);exception when insufficient_privilege then denied:=true;end;
 if not denied or public.record_toolbox_login_race(other_unit) then raise exception 'FAIL: cross-unit access';end if;
 denied:=false;begin perform public.get_toolbox_login_race(u,'day',today+1);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future date';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',current_setting('lr.session_second'))::text,true);
 if public.record_toolbox_login_race(u) then raise exception 'FAIL: mismatched session';end if;
 denied:=false;begin perform public.get_toolbox_login_race(u,'week',null);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: mismatched session read';end if;
 foreach who in array array['adult','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lr.'||who),true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr.'||who),'session_id',current_setting('lr.session_'||who))::text,true);
  -- Preserve the Scout-only read contract after adult recording is introduced.
  if who='adult' and to_regprocedure('public.get_toolbox_login_race_v2(uuid,text,date,boolean)') is not null then
   if not public.record_toolbox_login_race(u) then raise exception 'FAIL: eligible adult login not recorded';end if;
  elsif public.record_toolbox_login_race(u) then raise exception 'FAIL: ineligible scorer %',who;end if;
  if who='adult' then
   v:=public.get_toolbox_login_race(u,'day',today);
   if v->'mine' is distinct from 'null'::jsonb or jsonb_array_length(v->'rows') is distinct from 1 or v->'rows'->0->>'name' is distinct from 'First F.' then raise exception 'FAIL: adult participation or display';end if;
  else
   denied:=false;begin perform public.get_toolbox_login_race(u,'week',null);exception when insufficient_privilege then denied:=true;end;
   if not denied then raise exception 'FAIL: ineligible reader %',who;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lr.second'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr.second'),'session_id',current_setting('lr.session_second'))::text,true);
 if not public.record_toolbox_login_race(u) then raise exception 'FAIL: second scout';end if;
 v:=public.get_toolbox_login_race(u,'day',today);
 if (v->'mine'->>'rank')::int is distinct from 2 or jsonb_array_length(v->'rows') is distinct from 2 then raise exception 'FAIL: ranking';end if;
end;$$;
reset role;
insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
 values(current_setting('lr.unit')::uuid,current_setting('lr.second')::uuid,gen_random_uuid(),now());
set local role authenticated;
do $$ declare v jsonb; begin
 perform set_config('request.jwt.claim.sub',current_setting('lr.second'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lr.second'),'session_id',current_setting('lr.session_second'))::text,true);
 v:=public.get_toolbox_login_race(current_setting('lr.unit')::uuid,'day',(now() at time zone 'America/New_York')::date);
 if (v->'mine'->>'rank')::int is distinct from 1 or (v->'rows'->1->>'rank')::int is distinct from 1 then raise exception 'FAIL: ties';end if;
end;$$;
reset role;
update public.members set active=false where id=current_setting('lr.member_first')::uuid;
set local role authenticated;
do $$ declare v jsonb; begin
 v:=public.get_toolbox_login_race(current_setting('lr.unit')::uuid,'day',(now() at time zone 'America/New_York')::date);
 if jsonb_array_length(v->'rows') is distinct from 1 or v->'rows'->0->>'name' is distinct from 'Second F.' then raise exception 'FAIL: inactive scout visible';end if;
end;$$;
reset role;
rollback;
