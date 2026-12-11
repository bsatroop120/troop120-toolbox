-- Patrol participation regression: present-only historical records, unequal patrol sizes,
-- excused entries, zero participation, empty/canceled sheets, duplicate entries,
-- unchanged individual scores and unit/session authorization. No live data.
begin;
do $$
declare u uuid; other_u uuid; a uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); m1 uuid;m2 uuid;m3 uuid;m4 uuid;p1 uuid;p2 uuid;p3 uuid;guardian uuid;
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
 r2:=jsonb_set(jsonb_set(r,'{1,status}','"excused"'),'{2,status}','"absent"');
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values
 (u,today-2,'troop-meeting','Meeting',r),(u,today-2,'plc','PLC',r),
 (u,today-2,'custom-hike','Custom type',r),(u,today,'service-project','Service',r2),
 (u,today-3,'campout','Before range',r),(u,today+1,'campout','Future',r),
 (u,today,'campout','Incomplete',jsonb_set(r,'{1,status}','"unmarked"')||jsonb_build_array(r->0)),
 (u,today,'campout','Unmarked only',jsonb_set(jsonb_set(jsonb_set(r,'{0,status}','"unmarked"'),'{1,status}','"unmarked"'),'{2,status}','"unmarked"'));
 -- Model historical present-only entry: unmarked members of all saved patrols
 -- are eligible opportunities, but should never be assigned an absent status.
 update public.toolbox_attendance set roster=jsonb_set(roster,'{1,status}','"unmarked"') where unit_id=u and title='Custom type';
 update public.toolbox_attendance set roster=roster||jsonb_build_array(jsonb_build_object('member_id',m4,'display_name','Delta Fixture','patrol_id',p3,'patrol_name','Zero Patrol','status','unmarked'))
  where unit_id=u and event_type not in ('troop-meeting','plc');
 -- A held but unverified historical activity was excluded by the former PLC gate.
 update public.toolbox_attendance set plc_roster_verified=false,plc_cancelled=false where unit_id=u and title='Custom type';
 if toolbox_private.plc_attendance_sheet_eligible(false,false,r) then raise exception 'FAIL: PLC eligibility must remain unchanged';end if;
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster,plc_roster_verified,plc_cancelled)
 values(u,today,'campout','Canceled',r,true,true);
 perform set_config('al.unit',u::text,true);perform set_config('al.other',other_u::text,true);
 perform set_config('al.actor',a::text,true);perform set_config('al.session',sid::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('al.unit')::uuid; today date:=(now() at time zone 'America/New_York')::date; v jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('al.actor'),true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('al.actor'),'session_id',current_setting('al.session'))::text,true);
 if has_function_privilege('anon','public.get_toolbox_attendance_leaderboard(uuid,text,text,text,date)','EXECUTE') or has_function_privilege('anon','toolbox_private.read_attendance_leaderboard(uuid,text,text,text,date)','EXECUTE') then raise exception 'FAIL: anonymous access';end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'meetings','scouts','since',today-2);
 if jsonb_array_length(v->'rows')<>2 or (v->'mine'->>'count')::int<>1 or (v->'rows'->1->>'rank')::int<>1 then raise exception 'FAIL: meeting count and ties %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','scouts','since',today-2);
 if (v->'mine'->>'count')::int<>3 or jsonb_array_length(v->'rows')<>2 or (v->'rows'->1->>'count')::int<>2 or (v->>'skipped_sheets')::int<>1 or v->>'end'<>today::text or v->>'eligibility_rule'<>'recorded-status' then raise exception 'FAIL: activity classification and dates %',v;end if;
 if v::text like '%member_id%' or v::text like '%roster%' or v::text like '%Beta Fixture%' or v::text like '%Alpha Fixture%' then raise exception 'FAIL: raw data or full names exposed';end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','patrols','since',today-2);
 if v->>'patrol_rate_rule' is distinct from 'snapshot-opportunities'
  or jsonb_array_length(v->'rows')<>3
  or (v->'rows'->0->>'name')<>'Small Patrol' or (v->'rows'->0->>'count')::numeric<>66.7
  or (v->'rows'->1->>'name')<>'Large Patrol' or (v->'rows'->1->>'count')::numeric<>60
  or (v->'rows'->2->>'name')<>'Zero Patrol' or (v->'rows'->2->>'count')::numeric<>0 or (v->'rows'->2->>'rank')::int<>3
  or (v->'mine'->>'rank')::int<>2 or (v->'mine'->>'count')::numeric<>60
  or (v->>'skipped_sheets')::int<>1 then raise exception 'FAIL: saved activity opportunities and zero-rate patrol %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','patrols','since',today);
 if (v->'rows'->0->>'name')<>'Large Patrol' or (v->'rows'->0->>'count')::numeric<>66.7
  or (v->'rows'->1->>'count')::numeric<>50 or (v->'rows'->2->>'count')::numeric<>0
 then raise exception 'FAIL: activity patrol date boundary and excused exclusion %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'meetings','patrols','since',today-2);
 if (v->'rows'->0->>'name')<>'Small Patrol' or (v->'rows'->0->>'count')::numeric<>100 then raise exception 'FAIL: patrol size fairness %',v;end if;
 v:=public.get_toolbox_attendance_leaderboard(u,'activities','scouts','since',today);
 if (v->'mine'->>'count')::int<>2 then raise exception 'FAIL: inclusive date start %',v;end if;
 denied:=false;begin perform public.get_toolbox_attendance_leaderboard(current_setting('al.other')::uuid,'activities','scouts','week');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit access';end if;
 denied:=false;begin perform public.get_toolbox_attendance_leaderboard(u,'activities','scouts','since',today+1);exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: future range';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('al.actor'),'session_id',gen_random_uuid())::text,true);
 denied:=false;begin perform public.get_toolbox_attendance_leaderboard(u,'activities','scouts','week');exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid session';end if;
end;$$;
reset role;
rollback;
