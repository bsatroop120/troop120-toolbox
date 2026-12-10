begin;
do $$
declare u uuid; guardian uuid; p1 uuid; p2 uuid; actor uuid; m uuid; other uuid; mode text; ro jsonb; aid uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional PLC Guardian','adult') returning id into guardian;
 insert into public.patrols(unit_id,name) values(u,'Fictional Participation One') returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Fictional Participation Two') returning id into p2;
 foreach mode in array array['scribe','spl','pl','other'] loop
  actor:=gen_random_uuid();insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional Participation '||mode);
  insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Participation '||mode,'youth') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  if exists(select 1 from public.members where unit_id=u and id=m and active and member_type='youth') then
   insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,m,'guardian');
   insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,m,'confirmed','scout-account-pilot-v1');
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'scout');
  if mode in ('scribe','spl') then insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case when mode='spl' then 'senior-patrol-leader' else 'scribe' end);end if;
  if mode='pl' then insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position) values(u,p1,m,'patrol-leader');perform set_config('plc.part.pl_member',m::text,true);end if;
  if mode='other' then other:=m;end if;
  perform set_config('plc.part.'||mode,actor::text,true);
 end loop;
 ro:=jsonb_build_array(jsonb_build_object('member_id',current_setting('plc.part.pl_member'),'display_name','Fictional One','patrol_id',p1,'patrol_name','One','status','present'),jsonb_build_object('member_id',other,'display_name','Fictional Two','patrol_id',p2,'patrol_name','Two','status','absent'));
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster,plc_roster_verified,plc_cancelled)
 values(u,date '2026-11-01','troop-meeting','Fictional Meeting',ro,true,false) returning id into aid;
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster,plc_roster_verified,plc_cancelled)
 values(u,date '2026-11-02','campout','Fictional Canceled',ro,true,true),(u,date '2026-11-03','campout','Fictional Unknown',ro,false,null);
 insert into public.toolbox_attendance(unit_id,event_date,event_type,title,roster) values(u,date '2026-11-24','plc','Fictional PLC Attendance',ro);
 perform set_config('plc.part.unit',u::text,true);perform set_config('plc.part.p1',p1::text,true);perform set_config('plc.part.p2',p2::text,true);perform set_config('plc.part.attendance',aid::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.part.unit')::uuid; d jsonb; result jsonb; mid uuid; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.scribe'),true);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-10-25','{}',0);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-11-24','{}',0);mid:=(d->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.pl'),true);
 result:=public.get_plc_participation_data(u,mid,current_setting('plc.part.p1')::uuid);
 if jsonb_array_length(result->'individuals')<>1 or (result->'individuals'->0->>'meeting_since_present')::integer<>1 or (result->'individuals'->0->>'event_ytd_eligible')::integer<>0 or (result->>'unverified_sheet_count')::integer<>1 then raise exception 'FAIL: participation filtering: %',result;end if;
 begin perform public.get_plc_participation_data(u,mid,current_setting('plc.part.p2')::uuid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-patrol access';end if;
 denied:=false;
 begin perform public.verify_plc_attendance(u,current_setting('plc.part.attendance')::uuid,1,true,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Patrol Leader can verify entire attendance sheet';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.other'),true);denied:=false;
 begin perform public.get_plc_participation_data(u,mid,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated troop access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.spl'),true);
 perform public.save_structured_plc_report(u,mid,'senior-patrol-leader',null,'[{"text":"Report","nothingToReport":false},{"text":"","nothingToReport":false},{"text":"","nothingToReport":false}]',0,true);
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.scribe'),true);
 d:=public.transition_structured_plc_minutes(u,mid,1,'submit',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.part.spl'),true);
 d:=public.transition_structured_plc_minutes(u,mid,2,'approve',null);
 result:=public.get_structured_plc_report_snapshots(u,mid,3);
 if jsonb_array_length(result->0->'participation_data'->'individuals')<>2 then raise exception 'FAIL: participation snapshot';end if;
 result:=public.get_structured_plc_minutes_history(u,mid);
 if (result->0->'snapshot'->'attendance_data'->>'present')::integer<>1 or (result->0->'snapshot'->'attendance_data'->>'absent')::integer<>1 then raise exception 'FAIL: PLC attendance snapshot';end if;
end;$$;
reset role;
update public.toolbox_attendance set event_date=date '2026-11-04' where id=current_setting('plc.part.attendance')::uuid;
do $$ begin if exists(select 1 from public.toolbox_attendance where id=current_setting('plc.part.attendance')::uuid and (plc_roster_verified or plc_cancelled is not null)) then raise exception 'FAIL: verification was not invalidated';end if;end;$$;
rollback;
