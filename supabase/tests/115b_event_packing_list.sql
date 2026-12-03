-- 115B: fictional event packing list permission, alias, version and deletion checks.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; child uuid; unrelated uuid; mode text; event jsonb; list_id uuid; other_unit uuid;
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
 insert into public.toolbox_packing_lists(unit_id,source_id,category,title,display_title,body_text,source_modified_at)
 values(u,'fictional_packing_doc_123','backpacking','Fictional gear','Fictional packing list','Fictional packing text',now()) returning id into list_id;
 perform set_config('rsvp_test.packing',list_id::text,true);
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-other-unit') returning id into other_unit;
 insert into public.toolbox_packing_lists(unit_id,source_id,category,title,body_text,source_modified_at)
 values(other_unit,'fictional_packing_doc_456','backpacking','Other unit list','Fictional other gear',now()) returning id into list_id;
 perform set_config('rsvp_test.other_packing',list_id::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; k text:='band:fixture-rsvp-band'; b text:='scoutbook:'||repeat('b',64); g text:='google:'||repeat('a',64); l uuid:=current_setting('rsvp_test.packing')::uuid; other_l uuid:=current_setting('rsvp_test.other_packing')::uuid; r jsonb; denied boolean; actor text;
begin
 if has_function_privilege('anon','public.save_toolbox_event_information_with_packing(uuid,text,text,integer,uuid)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.event_information','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.get_toolbox_event_information(u,b);
 if r->'packing_list' is distinct from 'null'::jsonb or (r->>'version')::int<>0 then raise exception 'FAIL: optional blank association';end if;
 foreach actor in array array['parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.'||actor),true);
  denied:=false;begin perform public.save_toolbox_event_information_with_packing(u,b,'<p>Denied</p>',0,l);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: non-staff edit';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 denied:=false;begin perform public.save_toolbox_event_information_with_packing(u,b,'<p>Wrong unit</p>',0,other_l);exception when raise_exception then if sqlerrm<>'Packing list unavailable' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit association';end if;
 r:=public.save_toolbox_event_information_with_packing(u,b,'<p>Information</p>',0,l);
 if (r->>'version')::int is distinct from 1 or r#>>'{packing_list,id}' is distinct from l::text or r#>>'{packing_list,title}' is distinct from 'Fictional packing list' then raise exception 'FAIL: save';end if;
 foreach actor in array array['parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.'||actor),true);
  r:=public.get_toolbox_event_information(u,k);
  if r#>>'{packing_list,id}' is distinct from l::text or (r->>'can_edit')::boolean is distinct from false then raise exception 'FAIL: visible shared association';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 r:=public.save_toolbox_event_information(u,g,'<p>Legacy edit</p>',1);
 if (r->>'version')::int is distinct from 2 or r#>>'{packing_list,id}' is distinct from l::text then raise exception 'FAIL: legacy edit lost association';end if;
 denied:=false;begin perform public.save_toolbox_event_information_with_packing(u,b,'',1,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale selection';end if;
 r:=public.save_toolbox_event_information_with_packing(u,b,'<p>Cleared</p>',2,null);
 if r->'packing_list' is distinct from 'null'::jsonb or (r->>'version')::int is distinct from 3 then raise exception 'FAIL: clear';end if;
 r:=public.save_toolbox_event_information_with_packing(u,b,'<p>Restored</p>',3,l);
 if (r->>'version')::int is distinct from 4 or r#>>'{packing_list,id}' is distinct from l::text then raise exception 'FAIL: reselect';end if;
end;$$;
reset role;
update public.toolbox_packing_lists set display_title='Fictional renamed list' where id=current_setting('rsvp_test.packing')::uuid;
set local role authenticated;
do $$ declare r jsonb; begin
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.get_toolbox_event_information(current_setting('rsvp_test.unit')::uuid,'scoutbook:'||repeat('b',64));
 if r#>>'{packing_list,title}' is distinct from 'Fictional renamed list' then raise exception 'FAIL: renamed list';end if;
end;$$;
reset role;
delete from public.toolbox_packing_lists where id=current_setting('rsvp_test.packing')::uuid;
set local role authenticated;
do $$ declare r jsonb;begin
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.scout'),true);
 r:=public.get_toolbox_event_information(current_setting('rsvp_test.unit')::uuid,'scoutbook:'||repeat('b',64));
 if r->'packing_list' is distinct from 'null'::jsonb or r->>'body_html' is distinct from '<p>Restored</p>' then raise exception 'FAIL: deleted list association';end if;
end;$$;
reset role;
rollback;
