-- 108B: native event information access, shared calendar aliases and stale-write protection.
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
declare u uuid:=current_setting('rsvp_test.unit')::uuid; k text:='band:fixture-rsvp-band'; g text:='google:'||repeat('a',64); b text:='scoutbook:'||repeat('b',64); r jsonb; denied boolean; html text:='<h2>Campout details</h2><p><strong>Cost:</strong> $25</p><a href="https://example.invalid/details">Information</a>';
begin
 if has_function_privilege('anon','public.get_toolbox_event_information(uuid,text)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.event_information','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: private information grants';end if;
 if has_function_privilege('anon','public.claim_toolbox_event_doc_job(text)','EXECUTE') or has_function_privilege('authenticated','public.save_toolbox_event_doc_settings(uuid,integer,text,boolean,boolean)','EXECUTE') then raise exception 'FAIL: old worker still enabled';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.outsider'),true);
 denied:=false;begin perform public.get_toolbox_event_information(u,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.get_toolbox_event_information(u,k);
 if r->>'body_html'<>'' or (r->>'version')::int<>0 or (r->>'can_edit')::boolean then raise exception 'FAIL: blank parent view';end if;
 denied:=false;begin perform public.save_toolbox_event_information(u,k,html,0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 denied:=false;begin perform public.save_toolbox_event_information(u,k,html,0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: scout edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 r:=public.save_toolbox_event_information(u,k,html,0);
 if r->>'body_html'<>html or (r->>'version')::int<>1 or not (r->>'can_edit')::boolean then raise exception 'FAIL: leader save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 r:=public.get_toolbox_event_information(u,b);
 if r->>'body_html'<>html or (r->>'can_edit')::boolean then raise exception 'FAIL: member sees shared alias';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 denied:=false;begin perform public.save_toolbox_event_information(u,g,'stale',0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale update';end if;
 denied:=false;begin perform public.save_toolbox_event_information(u,g,repeat('x',100001),1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: oversized body';end if;
 r:=public.save_toolbox_event_information(u,g,'<p>Updated</p>',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: administrator update';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'band',false);
 denied:=false;begin perform public.get_toolbox_event_information(u,k);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: hidden source access';end if;
 r:=public.get_toolbox_event_information(u,b);
 if r->>'body_html'<>'<p>Updated</p>' then raise exception 'FAIL: hidden source lost shared text';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'band',true);
 r:=public.save_toolbox_event_information(u,k,'',2);
 if r->>'body_html'<>'' or (r->>'version')::int<>3 then raise exception 'FAIL: clearing information';end if;
end;$$;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; g text:='google:'||repeat('a',64); b text:='scoutbook:'||repeat('b',64); r jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 r:=public.save_toolbox_event_information_with_next_event(u,g,'<p>Header enabled</p>',3,true);
 if (r->>'version')::int<>4 or (r->>'show_in_next_event')::boolean is distinct from true then raise exception 'FAIL: explicit enable';end if;
 r:=public.get_toolbox_event_information(u,b);
 if (r->>'show_in_next_event')::boolean is distinct from true then raise exception 'FAIL: shared alias choice';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 denied:=false;begin perform public.save_toolbox_event_information_with_next_event(u,g,'<p>Denied</p>',4,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: non-staff header update';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 r:=public.save_toolbox_event_information_with_packing_and_next_event(u,g,'<p>Header disabled</p>',4,null,false);
 if (r->>'version')::int<>5 or (r->>'show_in_next_event')::boolean is distinct from false then raise exception 'FAIL: atomic packing/header save';end if;
 r:=public.get_toolbox_next_event_settings(u,array[g,b]);
 if (r->>g)::boolean is distinct from false or (r->>b)::boolean is distinct from false then raise exception 'FAIL: shared header settings';end if;
end;$$;reset role;
do $$begin
 if (select count(*) from toolbox_private.event_information where unit_id=current_setting('rsvp_test.unit')::uuid)<>1 then raise exception 'FAIL: duplicate information record';end if;
end;$$;
rollback;
