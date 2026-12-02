-- 106B: whole-calendar visibility, shared aliases and saved RSVP preservation.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; child uuid; unrelated uuid; mode text; event jsonb;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('rsvp_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','other','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional RSVP '||mode);
  perform set_config('rsvp_test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional RSVP '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='other' then 'scout' else mode end);
  perform set_config('rsvp_test.member_'||mode,m::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('rsvp_test.member_parent')::uuid,current_setting('rsvp_test.member_scout')::uuid,'parent');
 event:=jsonb_build_object('title','Fictional RSVP Campout','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
 insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(event||jsonb_build_object('event_url','fixture-rsvp-band')),now()) on conflict(unit_id) do update set events=excluded.events;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','google:'||repeat('a',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','scoutbook:'||repeat('b',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; s uuid:=current_setting('rsvp_test.member_scout')::uuid; k text:='band:fixture-rsvp-band'; g text:='google:'||repeat('a',64); b text:='scoutbook:'||repeat('b',64); r jsonb; denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_calendar_visibility(uuid)','EXECUTE') then raise exception 'FAIL: anonymous visibility access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.outsider'),true);
 denied:=false;begin perform public.get_toolbox_calendar_visibility(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 r:=public.get_toolbox_calendar_visibility(u);
 if r<>'{"band":true,"google":true,"scoutbook":true}'::jsonb then raise exception 'FAIL: defaults';end if;
 r:=public.configure_toolbox_rsvp(u,k,true,null);
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 r:=public.save_toolbox_rsvp(u,k,s,'going',0);
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 perform public.save_toolbox_rsvp_source_setting(u,'band',false);
 r:=public.list_toolbox_rsvp_events(u);
 if exists(select 1 from jsonb_array_elements(r->'events') e where e->>'key'=k) then raise exception 'FAIL: hidden calendar still listed';end if;
 if (select count(*) from jsonb_array_elements(r->'events') e where e->>'key' in(g,b) and (e->>'going')::int=1)<>2 then raise exception 'FAIL: visible duplicate lost shared RSVP';end if;
 denied:=false;begin perform public.configure_toolbox_rsvp(u,k,true,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden source configurable';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 r:=public.get_toolbox_calendar_visibility(u);
 if r<>'{"band":false,"google":true,"scoutbook":true}'::jsonb then raise exception 'FAIL: member sees wrong visibility';end if;
 denied:=false;begin perform public.get_toolbox_rsvp(u,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden RSVP accessible';end if;
 denied:=false;begin perform public.save_toolbox_rsvp(u,k,s,'not-going',1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden RSVP editable';end if;
 r:=public.save_toolbox_rsvp(u,b,s,'not-going',1);
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 perform public.save_toolbox_rsvp_source_setting(u,'google',false);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',false);
 r:=public.list_toolbox_rsvp_events(u);
 if jsonb_array_length(r->'events')<>0 then raise exception 'FAIL: all hidden sources should produce no events';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'band',true);
 r:=public.get_toolbox_rsvp(u,k);
 if not exists(select 1 from jsonb_array_elements(r->'roster') e where e->>'member_id'=s::text and e->>'status'='not-going' and (e->>'version')::int=2) then raise exception 'FAIL: re-show lost response';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid;
begin
 if not exists(select 1 from public.toolbox_scoutbook_calendar_events where unit_id=u and enabled and jsonb_array_length(events)=1) then raise exception 'FAIL: hide removed Scoutbook snapshot';end if;
 if not exists(select 1 from public.toolbox_google_calendar_events where unit_id=u and enabled and jsonb_array_length(events)=1) then raise exception 'FAIL: hide removed Google snapshot';end if;
 if not exists(select 1 from public.toolbox_band_events where unit_id=u and jsonb_array_length(events)=1) then raise exception 'FAIL: hide removed BAND snapshot';end if;
end;$$;
rollback;
