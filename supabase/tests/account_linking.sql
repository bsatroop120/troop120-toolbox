-- Integrated late-login regression. Fictional records only, disposable database.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('late.unit',u::text,true);
 foreach mode in array array['admin','parent','scout','second'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Late Login '||mode);
  perform set_config('late.'||mode,a::text,true);
  if mode='admin' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Late Login admin','adult',true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
  end if;
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('late.unit')::uuid;
 a uuid; s uuid; o uuid; r uuid; rid uuid; mbid uuid; w uuid; d jsonb; snapshot jsonb; matches jsonb; denied boolean; statuses jsonb;
 sample text:=E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\nFictional Late Login scout\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,,\r\nScout,,01/01/2025\r\n1a,"Oath, Law",01/01/2025\r\n6b,Personal Safety Awareness,__________\r\nStar,,\r\n3,Six Merit Badges,__________\r\n,Camping #,36%\r\n,First Aid #,01/01/2025\r\nEagle,,\r\n,First Aid #,01/01/2025\r\n\r\nFictional Late Login other\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,987654321,Current leadership position,,\r\nScout,,\r\n1a,Oath,__________';
 mb_sample text:=E'Generated: 01/01/2026 12:00:00\nMerit Badge In-Progress Report\nFictional Unit,\n\nMember ID,Scout First,Scout Last,MBC,Rank,Location,Merit Badge,Requirements,\n123456789,Fictional,Scout,,Scout,Unit,Camping (2024),"4, 4b, ",\n987654321,Fictional,Other,,Scout,Unit,Cooking (2025),"2, 2c, ",';
 req jsonb:='[{"id":"1","number":"1","depth":0,"hint":"Study and discuss."}]';
begin
 perform set_config('request.jwt.claim.sub',current_setting('late.parent'),true);
 r:=public.request_toolbox_access('Fictional Late Login parent');
 perform set_config('request.jwt.claim.sub',current_setting('late.admin'),true);
 a:=public.approve_toolbox_member_request(r,'parent',null,'Fictional Late Login parent',null,null,null,false,true);
 perform set_config('late.parent_member',a::text,true);
 o:=public.create_toolbox_member(u,'Fictional Late Login other','youth');
 perform set_config('late.other',o::text,true);
 d:=public.upload_toolbox_scoutbook_report(u,'fixture.csv',sample,null);rid:=(d->>'id')::uuid;
 d:=public.upload_toolbox_scoutbook_mb_report(u,'fixture-mb.csv',mb_sample,null);mbid:=(d->>'id')::uuid;
 matches:=jsonb_build_array(jsonb_build_object('bsa_id','987654321','scout_id',o));
 d:=public.publish_toolbox_scoutbook_reports(u,rid,mbid,matches);
 if (d->>'scout_count')::int<>1 then raise exception 'FAIL: initial match';end if;
 -- The Scout arrives later, after the parent and both stored CSV reports.
 s:=public.create_toolbox_member(u,'Fictional Late Login scout','youth');
 perform set_config('late.scout_member',s::text,true);
 perform public.set_toolbox_family_relationship(u,a,s,'parent');
 if exists(select 1 from public.member_accounts where unit_id=u and member_id=s) then raise exception 'FAIL: roster-only Scout has login';end if;
 d:=public.preview_toolbox_scoutbook_reports(u,rid);
 if not exists(select 1 from jsonb_array_elements(d->'members') x where x->>'id'=s::text)
 or not exists(select 1 from jsonb_array_elements(d->'scouts') x where x->>'prior_scout_id'=o::text and (x->>'verified')::boolean)
 then raise exception 'FAIL: roster-only Scout mapping or prior match';end if;
 matches:=matches||jsonb_build_array(jsonb_build_object('bsa_id','123456789','scout_id',s));
 d:=public.publish_toolbox_scoutbook_reports(u,rid,mbid,matches);
 if (d->>'scout_count')::int<>2 or (d->>'mb_count')::int<>2
 or (public.get_toolbox_scoutbook_report(u)->>'id')::uuid<>rid
 or (public.get_toolbox_scoutbook_mb_report(u)->>'id')::uuid<>mbid then raise exception 'FAIL: publish stored reports';end if;
 -- Attendance is recorded against roster UID even before an account exists.
 select jsonb_object_agg(x->>'member_id','present') into statuses from jsonb_array_elements(public.get_toolbox_attendance_roster(u)) x;
 d:=public.save_toolbox_attendance(u,null,date '2026-01-05','troop-meeting','Fictional Late Login attendance',statuses,0);
 perform set_config('late.attendance',d::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('late.parent'),true);
 snapshot:=public.get_toolbox_scoutbook_advancement(u,s);
 if snapshot->>'current_rank' is distinct from 'Scout' or jsonb_array_length(snapshot->'rank_rows')<1 or jsonb_array_length(snapshot->'badge_rows')<1 or snapshot->'mb_progress'->0->>'remaining' is distinct from '4, 4b,'
 then raise exception 'FAIL: parent official rank and badge data';end if;
 perform set_config('late.snapshot',snapshot::text,true);
 if public.can_read_toolbox_advancement(u,o) then raise exception 'FAIL: unrelated parent access';end if;
 d:=public.save_toolbox_advancement_answer(u,s,'Scout','1a','Fictional parent rank note',0);
 if (d->>'version')::int<>1 then raise exception 'FAIL: parent rank note';end if;
 d:=public.import_toolbox_merit_badge(u,s,'fictional-late','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 w:=(d->>'id')::uuid;perform set_config('late.workbook',w::text,true);
 d:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional parent badge note',0);
 if (d->>'version')::int<>1 then raise exception 'FAIL: parent badge note';end if;
end;
$$;
reset role;
-- Other roster-owned records are seeded before the new Scout account exists.
do $$
declare u uuid:=current_setting('late.unit')::uuid; s uuid:=current_setting('late.scout_member')::uuid; p uuid; r uuid;
begin
 insert into public.patrols(unit_id,name) values(u,'Fictional Late Login Patrol') returning id into p;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,s);
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,s,'scribe');
 insert into public.toolbox_leadership_reports(unit_id,owner_member_id,position_code,owner_name,week_of,completed,last_editor_name)
 values(u,s,'scribe','Fictional Late Login scout',date '2026-01-05','Fictional leadership history','Fictional parent') returning id into r;
 perform set_config('late.patrol',p::text,true);perform set_config('late.leadership',r::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('late.unit')::uuid; s uuid:=current_setting('late.scout_member')::uuid; a uuid:=current_setting('late.parent_member')::uuid; o uuid:=current_setting('late.other')::uuid; w uuid:=current_setting('late.workbook')::uuid; r uuid; r2 uuid; returned uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('late.scout'),true);
 r:=public.request_toolbox_access('Fictional Late Login scout');
 if public.can_read_toolbox_advancement(u,s) then raise exception 'FAIL: unapproved account access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('late.second'),true);
 r2:=public.request_toolbox_access('Fictional Late Login scout');
 perform set_config('request.jwt.claim.sub',current_setting('late.admin'),true);
 denied:=false;
 begin perform public.approve_toolbox_member_request(r,'scout',s,null,null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: consent bypass';end if;
 returned:=public.approve_toolbox_member_request(r,'scout',s,null,a,null,'parent',true,true);
 if returned is distinct from s then raise exception 'FAIL: UID changed';end if;
 if not exists(select 1 from public.member_accounts where unit_id=u and member_id=s and profile_id=current_setting('late.scout')::uuid)
 or (select count(*) from public.members where unit_id=u and display_name='Fictional Late Login scout')<>1
 or not exists(select 1 from public.family_relationships where unit_id=u and adult_member_id=a and scout_member_id=s)
 then raise exception 'FAIL: UID duplicate or family lost';end if;
 denied:=false;
 begin perform public.approve_toolbox_member_request(r2,'scout',s,null,a,null,'parent',true,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: second account claimed existing UID';end if;
 perform set_config('request.jwt.claim.sub',current_setting('late.scout'),true);
 if public.get_toolbox_scoutbook_advancement(u,s) is distinct from current_setting('late.snapshot')::jsonb
 or public.can_read_toolbox_advancement(u,o) then raise exception 'FAIL: Scout snapshot or isolation';end if;
 if not exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=s and answer='Fictional parent rank note')
 or not exists(select 1 from public.toolbox_merit_badge_answers where unit_id=u and scout_id=s and workbook_id=w and answer='Fictional parent badge note')
 then raise exception 'FAIL: Scout cannot read original notes';end if;
 perform set_config('request.jwt.claim.sub',current_setting('late.parent'),true);
 if public.get_toolbox_scoutbook_advancement(u,s) is distinct from current_setting('late.snapshot')::jsonb
 or not exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=s and answer='Fictional parent rank note')
 or not exists(select 1 from public.toolbox_merit_badge_answers where unit_id=u and scout_id=s and workbook_id=w and answer='Fictional parent badge note')
 then raise exception 'FAIL: parent access changed after Scout login';end if;
end;
$$;
reset role;
do $$
declare u uuid:=current_setting('late.unit')::uuid; s uuid:=current_setting('late.scout_member')::uuid; att jsonb:=current_setting('late.attendance')::jsonb;
begin
 if not exists(select 1 from public.patrol_members where unit_id=u and member_id=s and patrol_id=current_setting('late.patrol')::uuid)
 or not exists(select 1 from public.toolbox_scout_responsibilities where unit_id=u and member_id=s and position_code='scribe')
 or not exists(select 1 from public.toolbox_leadership_reports where unit_id=u and owner_member_id=s and id=current_setting('late.leadership')::uuid and completed='Fictional leadership history')
 or not exists(select 1 from public.toolbox_attendance t where t.id=(att->>'id')::uuid and to_jsonb(t)=att and exists(select 1 from jsonb_array_elements(t.roster) x where x->>'member_id'=s::text and x->>'status'='present'))
 then raise exception 'FAIL: roster-owned records changed';end if;
 if (select count(*) from toolbox_private.scoutbook_verified_matches where unit_id=u and ((bsa_id='123456789' and scout_id=s) or (bsa_id='987654321' and scout_id=current_setting('late.other')::uuid)))<>2
 then raise exception 'FAIL: durable Scoutbook identity links';end if;
end;
$$;
rollback;
