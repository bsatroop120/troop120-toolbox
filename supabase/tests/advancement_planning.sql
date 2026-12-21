-- Fictional isolated data. No production data is changed.
begin;
do $$
declare u uuid; other_unit uuid; actor uuid; outsider uuid; scout uuid; stale uuid; rid uuid; old_rid uuid:=gen_random_uuid(); matrix jsonb;
begin
 insert into public.units(name,slug) values('Fictional planning','fictional-planning') returning id into u;
 insert into public.units(name,slug) values('Fictional other planning','fictional-planning-other') returning id into other_unit;
 actor:=gen_random_uuid();outsider:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor||'@example.invalid',now()),(outsider,outsider||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(actor,'Fictional Leader'),(outsider,'Fictional outsider');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Leader','adult',true) returning id into scout;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,scout);
 insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'leader');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Current','youth',true) returning id into scout;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Stale','youth',true) returning id into stale;
 insert into public.toolbox_scoutbook_reports(unit_id,filename,csv_text,row_count,column_count) values(u,'fixture.csv','fixture',1,3) returning id into rid;
 insert into toolbox_private.scoutbook_verified_matches(unit_id,bsa_id,scout_id) values(u,'12345',scout),(u,'12346',stale);
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot) values
 (u,scout,'12345',rid,now(),'{"rank_rows":[["Second Class","2f","Sheet bend","__________"]],"badge_rows":[["Camping","42%"]],"current_rank":"Scout"}'),
 (u,stale,'12346',old_rid,now(),'{"rank_rows":[],"badge_rows":[]}');
 perform set_config('ap.unit',u::text,true);perform set_config('ap.other',other_unit::text,true);
 perform set_config('ap.actor',actor::text,true);perform set_config('ap.outsider',outsider::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('ap.unit')::uuid; d jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('ap.actor'),true);
 if not public.can_read_toolbox_advancement_planning(u) then raise exception 'Leader default missing';end if;
 if public.can_read_toolbox_advancement_planning(current_setting('ap.other')::uuid) then raise exception 'Cross unit leak';end if;
 d:=public.get_toolbox_advancement_planning(u);
 if jsonb_array_length(d->'scouts')<>1 or d->'scouts'->0->>'name'<>'Fictional Current' or d->'scouts'->0->'snapshot'->'badge_rows'<>'[]'::jsonb then raise exception 'Current report filtering failed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('ap.outsider'),true);
 begin perform public.get_toolbox_advancement_planning(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'Unauthorized planning read';end if;
end;$$;
reset role;
rollback;
