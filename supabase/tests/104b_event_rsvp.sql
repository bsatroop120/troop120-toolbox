-- 104B: fictional membership, permissions, family response and calendar deduplication.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; child uuid; unrelated uuid; mode text; event jsonb;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('rsvp_test.unit',u::text,true);
 foreach mode in array array['admin','parent','scout','other','outsider'] loop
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
declare u uuid:=current_setting('rsvp_test.unit')::uuid; s uuid:=current_setting('rsvp_test.member_scout')::uuid; p uuid:=current_setting('rsvp_test.member_parent')::uuid; o uuid:=current_setting('rsvp_test.member_other')::uuid; k text:='band:fixture-rsvp-band'; g text:='google:'||repeat('a',64); b text:='scoutbook:'||repeat('b',64); r jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.rsvp_responses','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_rsvp(uuid,text)','EXECUTE') then raise exception 'FAIL: direct/private grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.outsider'),true);
 denied:=false;begin perform public.list_toolbox_rsvp_events(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider roster access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 denied:=false;begin perform public.configure_toolbox_rsvp(u,k,true,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Scout enabled RSVP';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 r:=public.configure_toolbox_rsvp(u,k,true,null);
 if not (r->>'enabled')::boolean then raise exception 'FAIL: enable';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.save_toolbox_rsvp(u,b,s,'going',0);
 if not exists(select 1 from jsonb_array_elements(r->'roster') e where e->>'member_id'=s::text and e->>'status'='going') then raise exception 'FAIL: parent Scout RSVP';end if;
 r:=public.save_toolbox_rsvp(u,g,p,'going',0);
 denied:=false;begin perform public.save_toolbox_rsvp(u,k,o,'going',0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent RSVP unrelated Scout';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 denied:=false;begin perform public.save_toolbox_rsvp(u,k,s,'maybe',1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: maybe allowed';end if;
 denied:=false;begin perform public.save_toolbox_rsvp(u,k,s,'not-going',0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale response accepted';end if;
 r:=public.save_toolbox_rsvp(u,k,s,'not-going',1);
 if not exists(select 1 from jsonb_array_elements(r->'roster') e where e->>'name'='Fictional RSVP parent' and e->>'status'='going' and e->>'member_id' is null) then raise exception 'FAIL: shared roster or excessive UID access';end if;
 r:=public.list_toolbox_rsvp_events(u);
 if (select count(*) from jsonb_array_elements(r->'events') e where e->>'key' in(k,g,b) and (e->>'going')::int=1)<>3 then raise exception 'FAIL: duplicate sources/count';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 r:=public.configure_toolbox_rsvp(u,g,false,null);
 if (r->>'enabled')::boolean then raise exception 'FAIL: disable';end if;
 r:=public.configure_toolbox_rsvp(u,b,true,null);
 if not exists(select 1 from jsonb_array_elements(r->'roster') e where e->>'member_id'=s::text and e->>'status'='not-going' and (e->>'version')::int=2) then raise exception 'FAIL: response persistence';end if;
 r:=public.configure_toolbox_rsvp(u,k,true,(now() at time zone 'America/New_York')::date-1);
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 denied:=false;begin perform public.save_toolbox_rsvp(u,b,s,'going',2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deadline bypass';end if;
end;$$;
reset role;
-- All three calendar sources share exactly one saved event; deletion of a member is not blocked.
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid;
begin
 if (select count(*) from toolbox_private.rsvp_events where unit_id=u and title='Fictional RSVP Campout')<>1 then raise exception 'FAIL: duplicate event records';end if;
 if (select count(*) from toolbox_private.rsvp_responses where unit_id=u and member_id=current_setting('rsvp_test.member_scout')::uuid)<>1 then raise exception 'FAIL: duplicate Scout response';end if;
end;$$;
rollback;
