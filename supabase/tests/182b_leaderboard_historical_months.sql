-- Historical standings and month picker server contract. Fictional data only.
begin;
do $$
declare u uuid; other_u uuid; a uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); m1 uuid;m2 uuid;m3 uuid;m4 uuid;p1 uuid;p2 uuid;p3 uuid;guardian uuid; departed uuid:=gen_random_uuid(); departed_sid uuid:=gen_random_uuid();
 today date:=(now() at time zone 'America/New_York')::date; r jsonb; r2 jsonb;
begin
 insert into public.units(name,slug) values('Attendance leaderboard fixture','attendance-board-'||gen_random_uuid()) returning id into u;
 insert into public.units(name,slug) values('Separate unit fixture','attendance-other-'||gen_random_uuid()) returning id into other_u;
 insert into public.toolbox_attendance_types(unit_id,code,name) select u,x,x from unnest(array['troop-meeting','plc','campout','service-project','custom-hike']) x on conflict do nothing;
 insert into public.patrols(unit_id,name) values(u,'Large Patrol') returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Small Patrol') returning id into p2;
 insert into public.patrols(unit_id,name) values(u,'Zero Patrol') returning id into p3;
 insert into public.members(unit_id,display_name,member_type) values(u,'Alpha Fixture','youth') returning id into m1;
 insert into public.members(unit_id,display_name,member_type) values(u,'Beta Fixture','youth') returning id into m2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Gamma Fixture','youth') returning id into m3;
 insert into public.members(unit_id,display_name,member_type) values(u,'Delta Fixture','youth') returning id into m4;
 insert into public.members(unit_id,display_name,member_type) values(u,'Guardian Fixture','adult') returning id into guardian;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,m1),(u,p1,m2),(u,p2,m3),(u,p3,m4);
 insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'Alpha Fixture');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m1);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,m1,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,m1,'confirmed','scout-account-pilot-v1');
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout');
 insert into auth.sessions(id,user_id,created_at) values(sid,a,clock_timestamp());
 r:=jsonb_build_array(jsonb_build_object('member_id',m1,'display_name','Alpha Fixture','patrol_id',p1,'patrol_name','Large Patrol','status','present'),jsonb_build_object('member_id',m2,'display_name','Beta Fixture','patrol_id',p1,'patrol_name','Large Patrol','status','absent'),jsonb_build_object('member_id',m3,'display_name','Gamma Fixture','patrol_id',p2,'patrol_name','Small Patrol','status','present'));
 -- Record past attendance using the roster that existed at that time.
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster)
 select u,d,kind,title,r from (values
 ((date_trunc('month',today::timestamp)-interval '1 month')::date,'custom-hike','Previous month start'),
 (date_trunc('month',today::timestamp)::date-1,'service-project','Previous month end'),
 (date_trunc('month',today::timestamp)::date-1,'troop-meeting','Previous month meeting'),
 (date_trunc('month',today::timestamp)::date-1,'plc','Previous month PLC'),
 ((date_trunc('month',today::timestamp)-interval '1 month')::date-1,'campout','Earlier'),
 (date_trunc('month',today::timestamp)::date,'campout','Current month')
 ) fixture(d,kind,title);
 insert into auth.users(id,email,email_confirmed_at) values(departed,departed::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(departed,'Gamma Fixture');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(departed,u,m3);
 insert into public.user_roles(profile_id,unit_id,role_code) values(departed,u,'scout');
 insert into auth.sessions(id,user_id,created_at) values(departed_sid,departed,clock_timestamp());
 insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
 select u,who,gen_random_uuid(),(d::timestamp at time zone 'America/New_York')
 from (values
 (a,(date_trunc('month',today::timestamp)-interval '1 month')::date),
 (departed,(date_trunc('month',today::timestamp)-interval '1 month')::date),
 (departed,date_trunc('month',today::timestamp)::date-1),
 (a,date_trunc('month',today::timestamp)::date)
 ) x(who,d);
 perform set_config('lh.unit',u::text,true);perform set_config('lh.other',other_u::text,true);
 perform set_config('lh.actor',a::text,true);perform set_config('lh.session',sid::text,true);
 perform set_config('lh.departed',departed::text,true);perform set_config('lh.departed_session',departed_sid::text,true);
 perform set_config('lh.departed_member',m3::text,true);perform set_config('lh.moved_member',m1::text,true);
 perform set_config('lh.old_patrol',p2::text,true);perform set_config('lh.new_patrol',p3::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lh.unit')::uuid;
 today date:=(now() at time zone 'America/New_York')::date;
 prior date:=(date_trunc('month',today::timestamp)-interval '1 month')::date; v jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lh.actor'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lh.actor'),'session_id',current_setting('lh.session'))::text,true);
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','scouts','month',prior);
 if v->>'start' is distinct from prior::text or v->>'end' is distinct from ((prior+interval '1 month')::date-1)::text
  or jsonb_array_length(v->'rows')<>2 or (v->'mine'->>'count')::int<>2 then raise exception 'FAIL: historical activity month %',v;end if;
 perform set_config('lh.activities',v::text,true);
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','patrols','month',prior);
 if jsonb_array_length(v->'rows')<>2 or (v->'rows'->0->>'count')::numeric<>100 or (v->'rows'->1->>'count')::numeric<>50 then raise exception 'FAIL: historical patrol denominator %',v;end if;
 perform set_config('lh.patrols',v::text,true);
 v:=public.get_toolbox_attendance_leaderboard(u,'meetings','scouts','month',prior);
 if (v->'mine'->>'count')::int<>1 then raise exception 'FAIL: month meetings %',v;end if;
 perform set_config('lh.meetings',v::text,true);
 v:=public.get_toolbox_login_race_v2(u,'month',prior);
 if v->>'start' is distinct from prior::text or v->>'end' is distinct from ((prior+interval '1 month')::date-1)::text
  or jsonb_array_length(v->'rows')<>2 or (v->'rows'->0->>'count')::int<>2 or (v->'mine'->>'count')::int<>1
  or (v->>'unattributed_events')::int<>0 then raise exception 'FAIL: historical logins %',v;end if;
 perform set_config('lh.logins',v::text,true);
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','scouts','month',today);
 if v->>'end' is distinct from today::text or (v->'mine'->>'count')::int<>1 then raise exception 'FAIL: selected current month %',v;end if;
 denied:=false;begin perform public.get_toolbox_attendance_leaderboard(u,'activities','scouts','month',today+1);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future attendance month';end if;
 denied:=false;begin perform public.get_toolbox_login_race_v2(u,'month',today+1);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future login month';end if;
end;$$;
reset role;
-- Simulate normal offboarding, changed patrol membership, renamed/inactive
-- patrol, and a newcomer. Existing event snapshots must not be touched.
update public.members set active=false,display_name='Changed Name' where id=current_setting('lh.departed_member')::uuid;
delete from public.user_roles where unit_id=current_setting('lh.unit')::uuid and profile_id=current_setting('lh.departed')::uuid;
delete from public.member_accounts where unit_id=current_setting('lh.unit')::uuid and profile_id=current_setting('lh.departed')::uuid;
delete from public.patrol_members where member_id in (current_setting('lh.departed_member')::uuid,current_setting('lh.moved_member')::uuid);
insert into public.patrol_members(unit_id,patrol_id,member_id) values(current_setting('lh.unit')::uuid,current_setting('lh.new_patrol')::uuid,current_setting('lh.moved_member')::uuid);
update public.patrols set active=false,name='Archived Patrol' where id=current_setting('lh.old_patrol')::uuid;
insert into public.members(unit_id,display_name,member_type) values(current_setting('lh.unit')::uuid,'Newcomer Fixture','youth');
set local role authenticated;
do $$
declare u uuid:=current_setting('lh.unit')::uuid; prior date:=(date_trunc('month',(now() at time zone 'America/New_York'))-interval '1 month')::date;
 v jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lh.actor'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lh.actor'),'session_id',current_setting('lh.session'))::text,true);
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','scouts','month',prior);
 if v is distinct from current_setting('lh.activities')::jsonb then raise exception 'FAIL: offboarding changed past Scout activity totals %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','patrols','month',prior);
 if v is distinct from current_setting('lh.patrols')::jsonb then raise exception 'FAIL: patrol transfer or archival changed history %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'meetings','scouts','month',prior);
 if v is distinct from current_setting('lh.meetings')::jsonb then raise exception 'FAIL: meeting history changed %',v;end if;
 v:=public.get_toolbox_login_race_v2(u,'month',prior);
 if v is distinct from current_setting('lh.logins')::jsonb then raise exception 'FAIL: offboarding changed retained login totals %',v;end if;
 if v::text like '%Gamma Fixture%' or v::text like '%profile_id%' or v::text like '%session_id%' then raise exception 'FAIL: raw historical identities exposed';end if;
 denied:=false;begin perform public.get_toolbox_attendance_leaderboard(current_setting('lh.other')::uuid,'activities','scouts','month',prior);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit month read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lh.departed'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('lh.departed'),'session_id',current_setting('lh.departed_session'))::text,true);
 denied:=false;begin perform public.get_toolbox_login_race_v2(u,'month',prior);exception when insufficient_privilege then denied:=true;end;
 if not denied or public.record_toolbox_login_race(u) then raise exception 'FAIL: historical participation restored account access';end if;
end;$$;
reset role;
rollback;
