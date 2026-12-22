-- Login leaderboard patrol averages use active youth members in the current roster.
begin;
do $$
declare u uuid;other_u uuid;a uuid:=gen_random_uuid();sid uuid:=gen_random_uuid();
 m1 uuid;m2 uuid;m3 uuid;m4 uuid;p1 uuid;p2 uuid;p3 uuid;today date:=(now() at time zone 'America/New_York')::date;
begin
 insert into public.units(name,slug) values('Login patrol fixture','login-patrol-'||gen_random_uuid()) returning id into u;
 insert into public.units(name,slug) values('Other login patrol fixture','login-patrol-other-'||gen_random_uuid()) returning id into other_u;
 insert into public.patrols(unit_id,name) values(u,'Average Fixture') returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Single Scout Fixture') returning id into p2;
 insert into public.patrols(unit_id,name) values(u,'No Login Fixture') returning id into p3;
 insert into public.members(unit_id,display_name,member_type) values(u,'First Fixture','youth') returning id into m1;
 insert into public.members(unit_id,display_name,member_type) values(u,'Second Fixture','youth') returning id into m2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Third Fixture','youth') returning id into m3;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fourth Fixture','youth') returning id into m4;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,m1),(u,p1,m2),(u,p2,m3),(u,p3,m4);
 insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'First Fixture');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m1);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout');
 insert into auth.sessions(id,user_id,created_at) values(sid,a,now());
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at,snapshot_label,snapshot_member_type)
 select u,a,gen_random_uuid(),(today::timestamp at time zone 'America/New_York'),'First F.','youth' from generate_series(1,3);
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at,snapshot_label,snapshot_member_type)
 values(u,a,gen_random_uuid(),(today::timestamp at time zone 'America/New_York'),'First F.','youth');
 perform set_config('lp.unit',u::text,true);perform set_config('lp.other',other_u::text,true);
 perform set_config('lp.actor',a::text,true);perform set_config('lp.session',sid::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp.unit')::uuid;today date:=(now() at time zone 'America/New_York')::date;v jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp.actor'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lp.actor'),'session_id',current_setting('lp.session'))::text,true);
 v:=public.get_toolbox_login_patrol_leaderboard(u,'since',today-2);
 if jsonb_array_length(v->'rows')<>3 then raise exception 'FAIL: patrol rows include active roster with zero-login patrols %',v;end if;
 if (select (x->>'count')::numeric from jsonb_array_elements(v->'rows') x where x->>'name'='Average Fixture')<>2
  or (select (x->>'count')::numeric from jsonb_array_elements(v->'rows') x where x->>'name'='Single Scout Fixture')<>0
  then raise exception 'FAIL: average login denominator or session deduplication %',v;end if;
 if v->>'start' is distinct from (today-2)::text or (v->'mine'->>'rank')::int<>1
  then raise exception 'FAIL: period or Scout patrol position %',v;end if;
 denied:=false;begin perform public.get_toolbox_login_patrol_leaderboard(current_setting('lp.other')::uuid,'since',today-2);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit patrol login access';end if;
 denied:=false;begin perform public.get_toolbox_login_patrol_leaderboard(u,'since',today+1);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future login period';end if;
 if has_function_privilege('anon','public.get_toolbox_login_patrol_leaderboard(uuid,text,date)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.login_race_events','SELECT') then raise exception 'FAIL: public/private data access';end if;
end;$$;
reset role;
rollback;
