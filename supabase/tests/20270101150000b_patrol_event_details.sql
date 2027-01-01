begin;
do $$
declare u uuid; other_u uuid; p uuid; q uuid; s uuid; t uuid; former uuid; guardian uuid;
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 today date:=(now() at time zone 'America/New_York')::date; r jsonb;
begin
 insert into public.units(name,slug) values('Patrol report fixture','patrol-report-'||gen_random_uuid()) returning id into u;
 insert into public.units(name,slug) values('Other unit','patrol-other-'||gen_random_uuid()) returning id into other_u;
 insert into public.toolbox_attendance_types(unit_id,code,name) values(u,'troop-meeting','Troop Meeting'),(u,'campout','Campout') on conflict do nothing;
 insert into public.patrols(unit_id,name) values(u,'A Patrol') returning id into p;
 insert into public.patrols(unit_id,name) values(u,'B Patrol') returning id into q;
 insert into public.members(unit_id,display_name,member_type) values(u,'Scout Alpha','youth') returning id into s;
 insert into public.members(unit_id,display_name,member_type) values(u,'Scout Beta','youth') returning id into t;
 insert into public.members(unit_id,display_name,member_type) values(u,'Former Scout','youth') returning id into former;
 insert into public.members(unit_id,display_name,member_type) values(u,'Guardian','adult') returning id into guardian;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,s),(u,p,t),(u,q,former);
 insert into auth.users(id,email) values(a,a::text||'@example.invalid'),(b,b::text||'@example.invalid'),(c,c::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Alpha'),(b,'Guardian'),(c,'Former');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,s),(b,u,guardian),(c,u,former);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,s,'guardian'),(u,guardian,former,'guardian');
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout'),(b,u,'parent'),(c,u,'scout');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,s,'confirmed','scout-account-pilot-v1'),(u,guardian,former,'confirmed','scout-account-pilot-v1');
 r:=jsonb_build_array(jsonb_build_object('member_id',s,'patrol_id',p,'patrol_name','A Patrol','status','present'),
 jsonb_build_object('member_id',t,'patrol_id',p,'patrol_name','A Patrol','status','unmarked','notes','PRIVATE NOTES'),
 jsonb_build_object('member_id',former,'patrol_id',p,'patrol_name','A Patrol','status','present'));
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster,plc_roster_verified,plc_cancelled) values
 (u,today-2,'troop-meeting','Recorded meeting',r,false,false),
 (u,today-1,'campout','Recorded activity',jsonb_build_array(jsonb_build_object('member_id',s,'patrol_id',q,'status','present'),jsonb_build_object('member_id',t,'patrol_id',p,'status','excused')),false,false),
 (u,today-1,'campout','No attendance',jsonb_build_array(jsonb_build_object('member_id',t,'status','unmarked')),false,false),
 (u,today-1,'campout','Canceled outing',r,true,true),
 (u,today+1,'campout','Future outing',r,true,false);
 perform set_config('patrol_test.u',u::text,true);perform set_config('patrol_test.other',other_u::text,true);
 perform set_config('patrol_test.p',p::text,true);perform set_config('patrol_test.q',q::text,true);
 perform set_config('patrol_test.a',a::text,true);perform set_config('patrol_test.b',b::text,true);perform set_config('patrol_test.c',c::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('patrol_test.u')::uuid;p uuid:=current_setting('patrol_test.p')::uuid;q uuid:=current_setting('patrol_test.q')::uuid;
 today date:=(now() at time zone 'America/New_York')::date; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('patrol_test.a'),true);
 r:=public.get_toolbox_patrol_attendance_report(u,p,today-10,today);
 if jsonb_array_length(r->'members')<>2 or jsonb_array_length(r->'rows')<>3 or jsonb_array_length(r->'history')<>1
 or r->'history'->0->'attended_scouts' is distinct from '["Former Scout","Scout Alpha"]'::jsonb or r->'history'->0->'absent_scouts' is distinct from '["Scout Beta"]'::jsonb
 or (r->'history'->0->>'total')::int<>3 or (r->'history'->0->>'attended')::int<>2
 or not exists(select from jsonb_array_elements(r->'rows') e where e->>'status'='absent')
 or r::text like '%PRIVATE NOTES%' or (r->'members')::text like '%Former Scout%' or (r->'rows')::text like '%Former Scout%'
 then raise exception 'Incorrect patrol projection: %',r;end if;
 begin perform public.get_toolbox_patrol_attendance_report(u,q,today-10,today);raise exception 'Other patrol access allowed';exception when insufficient_privilege then null;end;
 begin perform public.get_toolbox_patrol_attendance_report(current_setting('patrol_test.other')::uuid,p,today-10,today);raise exception 'Cross-unit access allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',current_setting('patrol_test.b'),true);
 if public.get_toolbox_patrol_attendance_report(u,p,today-10,today)<>r then raise exception 'Parent scope mismatch';end if;
 perform public.get_toolbox_patrol_attendance_report(u,q,today-10,today);
 perform set_config('request.jwt.claim.sub',current_setting('patrol_test.c'),true);
 begin perform public.get_toolbox_patrol_attendance_report(u,p,today-10,today);raise exception 'Former patrol access allowed';exception when insufficient_privilege then null;end;
 if has_function_privilege('anon','public.get_toolbox_patrol_attendance_report(uuid,uuid,date,date)','execute') then raise exception 'Anonymous access';end if;
end;$$;
rollback;
