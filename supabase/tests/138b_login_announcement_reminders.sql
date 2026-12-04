-- 138B: Personal reminder intervals, expiration and new revisions.
begin;
do $$
declare u uuid; other_u uuid; p uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Announcement Other Unit','fictional-announcement-other') returning id into other_u;
 insert into public.patrols(unit_id,name) values(u,'Fictional Announcement Patrol '||gen_random_uuid()) returning id into p;
 perform set_config('announce_test.unit',u::text,true);
 perform set_config('announce_test.other',other_u::text,true);
 foreach mode in array array['admin','leader','spl','aspl','apl','pl','scribe','scout','parent','inactive','outsider','former','no_role'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Announcement '||mode);
  perform set_config('announce_test.'||mode,actor::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional Announcement '||mode,case when mode in ('admin','leader','parent') then 'adult' else 'youth' end,mode<>'inactive') returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  if mode<>'no_role' then
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin','leader','parent') then mode else 'scout' end);
  end if;
  perform set_config('announce_test.member_'||mode,member::text,true);
  if mode in ('spl','aspl','inactive','no_role','scribe','former') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
    values(u,member,case when mode='aspl' then 'assistant-senior-patrol-leader' when mode='scribe' then 'scribe' when mode='former' then null else 'senior-patrol-leader' end);
  elsif mode in ('pl','apl') then
   insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position)
     values(u,p,member,case when mode='apl' then 'assistant-patrol-leader' else 'patrol-leader' end);
  end if;
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
   values(u,current_setting('announce_test.member_parent')::uuid,current_setting('announce_test.member_spl')::uuid,'parent');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('announce_test.unit')::uuid; a uuid; b uuid; c uuid; v uuid; items jsonb; shown jsonb; days int; denied boolean;
begin
 if has_function_privilege('anon','public.ack_toolbox_login_announcements_with_reminder(uuid,jsonb,integer)','EXECUTE') then raise exception 'FAIL: anonymous reminders';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 a:=public.save_toolbox_announcement_with_login(u,null,'Reminder fixture',null,null,null,true,null);
 b:=public.save_toolbox_announcement_with_login(u,null,'Permanent fixture',null,null,null,true,null);
 perform set_config('announce_test.a',a::text,true);perform set_config('announce_test.b',b::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 shown:=public.get_toolbox_login_announcements(u);
 select jsonb_agg(x) into items from jsonb_array_elements(shown) x where x->>'id'=a::text;
 foreach days in array array[1,2,5,7] loop
  if public.ack_toolbox_login_announcements_with_reminder(u,items,days)<>1 then raise exception 'FAIL: valid interval %',days;end if;
 end loop;
 denied:=false;begin perform public.ack_toolbox_login_announcements_with_reminder(u,items,3);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid interval';end if;
 select jsonb_agg(x) into items from jsonb_array_elements(shown) x where x->>'id'=b::text;
 if public.ack_toolbox_login_announcements(u,items)<>1 then raise exception 'FAIL: old permanent dismissal';end if;
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>0 then raise exception 'FAIL: suppression before due';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.scout'),true);
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>2 then raise exception 'FAIL: other member affected';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.outsider'),true);
 denied:=false;begin perform public.ack_toolbox_login_announcements_with_reminder(u,shown,1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized reminder';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('announce_test.unit')::uuid; a uuid:=current_setting('announce_test.a')::uuid; b uuid:=current_setting('announce_test.b')::uuid; p uuid:=current_setting('announce_test.parent')::uuid;
begin
 if not exists(select 1 from toolbox_private.login_announcement_acknowledgments where unit_id=u and profile_id=p and announcement_id=a and remind_at between now()+interval '167 hours' and clock_timestamp()+interval '169 hours') then raise exception 'FAIL: server reminder date';end if;
 if not exists(select 1 from toolbox_private.login_announcement_acknowledgments where unit_id=u and profile_id=p and announcement_id=b and remind_at is null) then raise exception 'FAIL: permanent dismissal';end if;
 update toolbox_private.login_announcement_acknowledgments set remind_at=now()-interval '1 second' where unit_id=u and profile_id=p and announcement_id=a;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('announce_test.unit')::uuid; a uuid:=current_setting('announce_test.a')::uuid; b uuid:=current_setting('announce_test.b')::uuid; c uuid; v uuid; shown jsonb; items jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>1 or shown->0->>'id'<>a::text then raise exception 'FAIL: due reminder visibility';end if;
 if public.ack_toolbox_login_announcements_with_reminder(u,shown,5)<>1 then raise exception 'FAIL: re-snooze';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 c:=public.save_toolbox_announcement_with_login(u,null,'New fixture',null,null,null,true,null);
 select login_revision into v from public.toolbox_announcements where id=a;
 perform public.save_toolbox_announcement_with_login(u,a,'Edited reminder fixture',null,'Reminder fixture',null,true,v);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>2 or not shown @> jsonb_build_array(jsonb_build_object('id',a),jsonb_build_object('id',c)) then raise exception 'FAIL: new and edited messages must bypass snooze';end if;
 if public.ack_toolbox_login_announcements_with_reminder(u,shown,2)<>2 then raise exception 'FAIL: dismiss updated revisions';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 select login_revision into v from public.toolbox_announcements where id=a;
 perform public.save_toolbox_announcement_with_login(u,a,'Edited reminder fixture',(now() at time zone 'America/New_York')-interval '1 hour','Edited reminder fixture',null,true,v);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>0 then raise exception 'FAIL: expired message reappeared';end if;
end;$$;
reset role;
rollback;
