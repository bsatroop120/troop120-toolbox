-- Synthetic fixture, rolled back; no hosted or external document access.
begin;
do $$
declare u uuid; v uuid; actor uuid; m uuid; child uuid; k text; event jsonb; other_child uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional phase 5 permissions other','fictional-phase5-other') returning id into v;
 foreach k in array array['site','asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','delegated','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional phase 5 permission '||k);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional phase 5 permission '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case k when 'site' then 'admin' when 'parent' then 'parent' when 'scout' then 'scout' when 'delegated' then 'unit_admin' else 'leader' end);
  if k='linked' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k='delegated' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'leader');end if;
  if k not in ('site','noassignment','scout') then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,case when k in ('asm','both','linked','inactive','unverified') then 'assistant-scoutmaster' else 'committee-member' end,
    case when k in ('treasurer','both','parent') then array['treasurer'] when k='secretary' then array['secretary'] when k='delegated' then array['advancement'] else array[]::text[] end);
  end if;
  perform set_config('phase5.'||k,actor::text,true);perform set_config('phase5.'||k||'_member',m::text,true);
 end loop;
 child:=current_setting('phase5.scout_member')::uuid;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('phase5.linked_member')::uuid,child,'parent'),(u,current_setting('phase5.parent_member')::uuid,child,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('phase5.linked_member')::uuid,child,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes) values(u,child,'scribe',array['quartermaster','assistant-senior-patrol-leader']);
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'events',true),(u,'advancement',true)
 on conflict(unit_id,permission_code) do update set enabled=true;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional unrelated phase 5 Scout','youth',true) returning id into other_child;
 insert into public.toolbox_advancement_answers(unit_id,scout_id,rank_name,requirement_id,answer) values(u,other_child,'Scout','1a','Fictional unrelated private note');
 perform set_config('phase5.other_child',other_child::text,true);
 event:=jsonb_build_object('title','Fictional Phase 5 Campout','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
 insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(event||jsonb_build_object('event_url','fixture-phase5-band')),now()) on conflict(unit_id) do update set events=excluded.events;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','google:'||repeat('e',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','scoutbook:'||repeat('f',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 perform set_config('phase5.unit',u::text,true);perform set_config('phase5.other',v::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase5.unit')::uuid; v uuid:=current_setting('phase5.other')::uuid; child uuid:=current_setting('phase5.scout_member')::uuid; other_child uuid:=current_setting('phase5.other_child')::uuid; ev text:='band:fixture-phase5-band'; s jsonb; a jsonb; k text; denied boolean;
begin
 if has_function_privilege('authenticated','toolbox_private.adult_position_actor_level(uuid,text,integer)','execute')
 or has_function_privilege('authenticated','toolbox_private.event_position_staff(uuid,integer)','execute')
 or has_table_privilege('authenticated','toolbox_private.rsvp_responses','UPDATE')
 or has_table_privilege('authenticated','public.toolbox_advancement_answers','UPDATE') then raise exception 'FAIL: direct permission bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.asm'),true);
 if public.get_toolbox_event_information(u,ev)->>'can_edit'<>'true' or public.get_toolbox_advancement_access(u)->>'staff'<>'true' then raise exception 'FAIL: existing grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if not (s->'enforced_features' @> '["events","advancement"]'::jsonb) then raise exception 'FAIL: metadata';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"advancement:treasurer":"Edit"}');exception when raise_exception then if sqlerrm<>'Invalid position permission settings' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: adult workbook edit option';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"events:treasurer":"Create"}');exception when raise_exception then if sqlerrm<>'Invalid position permission settings' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid event level';end if;
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"treasurer":"Create","events:assistant-scoutmaster":"None","events:committee-member":"None","events:treasurer":"View","events:secretary":"Edit","events:advancement":"Manage","advancement:assistant-scoutmaster":"None","advancement:committee-member":"None","advancement:treasurer":"View","advancement:secretary":"View","advancement:advancement":"Manage"}');
 if s->>'revision'<>'1' or s->'overrides'->>'treasurer'<>'Create' then raise exception 'FAIL: atomic settings';end if;
 perform public.configure_toolbox_rsvp(u,ev,true,null);
 s:=public.save_toolbox_event_information(u,ev,'<p>Fictional event details</p>',0);
 if s->>'version'<>'1' then raise exception 'FAIL: admin event update';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.scout'),true);
 s:=public.save_toolbox_advancement_answer(u,child,'Scout','1a','Fictional personal workbook',0);
 if s->>'version'<>'1' then raise exception 'FAIL: Scout own edit';end if;
 s:=public.save_toolbox_rsvp(u,ev,child,'going',0);
 if not (s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',child,'status','going','personal',true))) then raise exception 'FAIL: Scout RSVP';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.asm'),true);
 s:=public.get_toolbox_rsvp(u,ev);
 if s->>'can_manage'<>'false' or s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',other_child)) or public.get_toolbox_event_information(u,ev)->>'can_edit'<>'false' or public.can_read_toolbox_advancement(u,child) then raise exception 'FAIL: None limits';end if;
 s:=public.save_toolbox_rsvp(u,ev,current_setting('phase5.asm_member')::uuid,'going',0);
 if not (s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',current_setting('phase5.asm_member')::uuid,'status','going'))) then raise exception 'FAIL: personal staff RSVP';end if;
 denied:=false;begin perform public.configure_toolbox_rsvp(u,ev,false,null);exception when raise_exception then if sqlerrm<>'Adult leadership access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: None configured RSVP';end if;
 denied:=false;begin perform public.save_toolbox_event_information(u,ev,'Forbidden',1);exception when raise_exception then if sqlerrm<>'Adult leadership access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: None edited event';end if;
 foreach k in array array['treasurer','both'] loop
  perform set_config('request.jwt.claim.sub',current_setting('phase5.'||k),true);
  s:=public.get_toolbox_rsvp(u,ev);
  if s->>'can_manage'<>'false' or not (s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',other_child,'editable',false))) or public.get_toolbox_event_information(u,ev)->>'can_edit'<>'false' or not public.can_read_toolbox_advancement(u,other_child) then raise exception 'FAIL: View scope %',k;end if;
  denied:=false;begin perform public.save_toolbox_rsvp(u,ev,other_child,'going',0);exception when raise_exception then if sqlerrm<>'You cannot RSVP for this member' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: View edited unrelated RSVP %',k;end if;
  denied:=false;begin perform public.save_toolbox_advancement_answer(u,child,'Scout','1a','Forbidden',1);exception when raise_exception then if sqlerrm<>'Workbook edit access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: staff edited personal notes %',k;end if;
  denied:=false;begin perform public.get_toolbox_scoutbook_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: View accessed raw Scoutbook report %',k;end if;
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,ev,gen_random_uuid(),1);exception when raise_exception then if sqlerrm<>'Adult leadership access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: View packing attachment %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.linked'),true);
 if not public.can_read_toolbox_advancement(u,child) or public.can_read_toolbox_advancement(u,other_child) or public.get_toolbox_advancement_access(u)->>'staff'<>'false' then raise exception 'FAIL: independent family scope';end if;
 if exists(select 1 from public.toolbox_advancement_answers where unit_id=u and scout_id=other_child) then raise exception 'FAIL: unrelated workbook rows';end if;
 s:=public.save_toolbox_advancement_answer(u,child,'Scout','1a','Fictional linked parent edit',1);
 if s->>'version'<>'2' then raise exception 'FAIL: linked parent edit';end if;
 s:=public.save_toolbox_rsvp(u,ev,child,'not-going',1);
 if not (s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',child,'status','not-going','personal',true))) then raise exception 'FAIL: linked RSVP';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.secretary'),true);
 if public.get_toolbox_event_resource_packing(u,ev)->>'can_manage'<>'true' then raise exception 'FAIL: event packing edit';end if;
 s:=public.save_toolbox_event_information_with_packing(u,ev,'<p>Fictional edited event</p>',1,null);
 if s->>'version'<>'2' then raise exception 'FAIL: event edit';end if;
 s:=public.save_toolbox_rsvp(u,ev,other_child,'going',0);
 if not (s->'roster' @> jsonb_build_array(jsonb_build_object('member_id',other_child,'status','going'))) or s->>'can_manage_external'<>'false' then raise exception 'FAIL: staff RSVP/guest boundary';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.delegated'),true);
 a:=public.get_toolbox_unit_admin_permissions(u);
 if a->'permissions'->>'events'<>'true' or a->'permissions'->>'advancement'<>'true' or public.get_toolbox_rsvp(u,ev)->>'can_manage_external'<>'true' then raise exception 'FAIL: delegated Manage';end if;
 perform public.get_toolbox_scoutbook_report(u);
 perform set_config('request.jwt.claim.sub',current_setting('phase5.noassignment'),true);
 if public.get_toolbox_event_information(u,ev)->>'can_edit'<>'true' or public.get_toolbox_advancement_access(u)->>'staff'<>'true' then raise exception 'FAIL: unchanged no-assignment access';end if;
 denied:=false;begin perform public.get_toolbox_scoutbook_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: leader elevated to report admin';end if;
 if public.can_read_toolbox_advancement(v,child) then raise exception 'FAIL: cross-unit workbook';end if;
 denied:=false;begin perform public.get_toolbox_event_information(v,ev);exception when raise_exception then if sqlerrm<>'Troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit event';end if;
end;$$;
reset role;
update public.toolbox_adult_positions set committee_positions=array[]::text[] where member_id=current_setting('phase5.both_member')::uuid;
update toolbox_private.unit_admin_permission_overrides set enabled=false where unit_id=current_setting('phase5.unit')::uuid and permission_code in ('events','advancement');
set local role authenticated;
do $$
declare u uuid:=current_setting('phase5.unit')::uuid; ev text:='band:fixture-phase5-band'; child uuid:=current_setting('phase5.scout_member')::uuid; s jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase5.both'),true);
 if public.can_read_toolbox_advancement(u,child) or public.get_toolbox_rsvp(u,ev)->'roster' @> jsonb_build_array(jsonb_build_object('member_id',child)) then raise exception 'FAIL: assignment revocation';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.delegated'),true);
 s:=public.get_toolbox_unit_admin_permissions(u);
 if s->'permissions'->>'events'<>'false' or s->'permissions'->>'advancement'<>'false' or public.get_toolbox_rsvp(u,ev)->>'can_manage_external'<>'false' then raise exception 'FAIL: delegated account ceiling';end if;
 begin perform public.get_toolbox_scoutbook_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: delegated raw report cap';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,1,'{"treasurer":"Create"}');
 if s->>'revision'<>'2' or s->'overrides'<>'{"treasurer":"Create"}'::jsonb then raise exception 'FAIL: reset preserves earlier overrides';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase5.asm'),true);
 if public.get_toolbox_event_information(u,ev)->>'can_edit'<>'true' or not public.can_read_toolbox_advancement(u,child) then raise exception 'FAIL: reset existing grants';end if;
end;$$;
rollback;
