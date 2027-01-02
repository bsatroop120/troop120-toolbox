begin;
do $$
declare u uuid; s uuid; a uuid:=gen_random_uuid(); admin_member uuid; other uuid:=gen_random_uuid(); p uuid; snap jsonb; now_day date:=(now() at time zone 'America/New_York')::date; csv text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Join Scout','youth',true) returning id into s;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Join Admin','adult',true) returning id into admin_member;
 insert into auth.users(id,email) values(a,a::text||'@example.invalid'),(other,other::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Fictional Join Admin'),(other,'Unauthorized Fixture');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,admin_member);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
 insert into public.patrols(unit_id,name) values(u,'Fictional Join Patrol') returning id into p;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,s);
 insert into toolbox_private.scoutbook_verified_matches(unit_id,bsa_id,scout_id) values(u,'9999912345',s);
 csv:='Generated: fixture'||chr(10)||'Scouts BSA Individual Advancement Record'||chr(10)||'Fictional Join Scout'||chr(10)||'Birthdate:,1/1/2012,Date Joined Scouts BSA:,10/1/2025,Current rank (highest rank earned):,Scout,'||chr(10)||'BSA ID:,9999912345,Current leadership position,,'||chr(10)||'Scout,,1/1/2026';
 select snapshot into strict snap from toolbox_private.parse_scoutbook_advancement(csv);
 if snap->>'scoutbook_joined_on' is distinct from '2025-10-01' then raise exception 'Join date not parsed';end if;
 if exists(select from toolbox_private.parse_scoutbook_advancement(replace(csv,'10/1/2025','2/30/2025')) where snapshot?'scoutbook_joined_on') then raise exception 'Invalid date accepted';end if;
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot) values(u,s,'9999912345',gen_random_uuid(),now(),snap);
 if exists(select from public.toolbox_scoutbook_advancement where unit_id=u and scout_id=s and snapshot?'scoutbook_joined_on') then raise exception 'Private date exposed in snapshot';end if;
 insert into public.toolbox_attendance_types(unit_id,code,name) values(u,'campout','Campout') on conflict do nothing;
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values
 (u,'2025-09-01','campout','Prejoin fixture',jsonb_build_array(jsonb_build_object('member_id',s,'patrol_id',p,'status','absent'))),
 (u,'2025-10-01','campout','Join fixture',jsonb_build_array(jsonb_build_object('member_id',s,'patrol_id',p,'status','present'))),
 (u,'2025-11-01','campout','Later fixture',jsonb_build_array(jsonb_build_object('member_id',s,'patrol_id',p,'status','absent')));
 if (select count(*) from toolbox_private.attendance_opportunities(u,'2025-09-01','2025-11-01') e where e.member_id=s::text)<>2 then raise exception 'Imported date not applied';end if;
 perform set_config('join_test.u',u::text,true);perform set_config('join_test.s',s::text,true);perform set_config('join_test.a',a::text,true);perform set_config('join_test.other',other::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('join_test.u')::uuid;s uuid:=current_setting('join_test.s')::uuid;r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('join_test.a'),true);
 r:=public.get_toolbox_member_join_details(u,s);
 if r->>'bsa_id' is distinct from '9999912345' or r->>'effective_joined_on' is distinct from '2025-10-01' then raise exception 'Incorrect imported member details';end if;
 perform public.set_toolbox_member_join_date(u,s,'2025-11-01');
 begin perform public.set_toolbox_member_join_date(gen_random_uuid(),s,'2025-11-01');raise exception 'Cross-unit write allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',current_setting('join_test.other'),true);
 begin perform public.get_toolbox_member_join_details(u,s);raise exception 'Unauthorized read allowed';exception when insufficient_privilege then null;end;
 begin perform public.set_toolbox_member_join_date(u,s,null);raise exception 'Unauthorized write allowed';exception when insufficient_privilege then null;end;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('join_test.u')::uuid;s uuid:=current_setting('join_test.s')::uuid;
begin
 update public.toolbox_scoutbook_advancement set snapshot='{"scoutbook_joined_on":"2025-10-15"}' where unit_id=u and scout_id=s;
 update public.toolbox_scoutbook_advancement set snapshot='{}' where unit_id=u and scout_id=s;
 if not exists(select from toolbox_private.member_join_dates where unit_id=u and member_id=s and imported_joined_on='2025-10-15' and manual_joined_on='2025-11-01') then raise exception 'Override or imported date lost';end if;
 if (select count(*) from toolbox_private.attendance_opportunities(u,'2025-09-01','2025-11-01') e where e.member_id=s::text)<>1 then raise exception 'Override not applied';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('join_test.u')::uuid;s uuid:=current_setting('join_test.s')::uuid;r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('join_test.a'),true);
 perform public.set_toolbox_member_join_date(u,s,null);
 r:=public.get_toolbox_member_join_details(u,s);
 if r->>'effective_joined_on' is distinct from '2025-10-15' or r->>'manual_joined_on' is not null then raise exception 'Clear override failed';end if;
end;$$;
rollback;
