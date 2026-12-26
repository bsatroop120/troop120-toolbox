begin;
do $$
declare u uuid; b jsonb; page jsonb; section jsonb;
begin
 insert into public.units(name,slug) values('Packing Subpage Fixture','fixture-packing-subpage-'||gen_random_uuid()) returning id into u;
 b:='{"id":"10000000-0000-4000-8000-000000000001","label":"Packing Lists","hidden":false,"kind":"tool","target":"packing-lists","native":"packing-lists","icon":"pack","roles":["everyone"],"display":"page"}';
 if not toolbox_private.admin_layout_entry_valid(b,array['id','label','icon','roles','hidden','kind','target','dashboard','dashboardOrder']) then raise exception 'Native Packing Lists tool invalid'; end if;
 section:=jsonb_build_object('id','10000000-0000-4000-8000-000000000002','label','Planning & Preparation','hidden',false,'builtin','planning','display','both','buttons',jsonb_build_array(b));
 page:=jsonb_build_object('id','10000000-0000-4000-8000-000000000003','label','Troop Desk','anchor','desk','icon','book','hidden',false,'roles',jsonb_build_array('everyone'),'sections',jsonb_build_array(section));
 perform toolbox_private.validate_admin_layout(u,jsonb_build_array(page));
 page:=jsonb_set(jsonb_set(page,'{anchor}','"packing"'),'{sections}',jsonb_build_array(jsonb_set(jsonb_set(section,'{builtin}','"directory"'),'{label}','"Packing List Directory"')));
 begin perform toolbox_private.validate_admin_layout(u,jsonb_build_array(page)); raise exception 'Circular destination accepted'; exception when invalid_parameter_value then null; end;
end $$;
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

insert into toolbox_private.admin_navigation_layout(unit_id,revision,items)
values(current_setting('rsvp_test.unit')::uuid,1,'[{"id":"10000000-0000-4000-8000-000000000003","label":"Packing Lists","anchor":"packing","icon":"pack","hidden":false,"roles":["everyone"],"sections":[{"id":"10000000-0000-4000-8000-000000000002","label":"Packing List Directory","builtin":"directory","display":"both","hidden":false,"buttons":[{"id":"10000000-0000-4000-8000-000000000001","label":"Frontcountry fixture","kind":"google-document","target":"https://docs.google.com/document/d/fictional_doc_123/edit","icon":"file","roles":["everyone"],"hidden":false}]}]}]'::jsonb)
on conflict(unit_id) do update set items=excluded.items;
set local role authenticated;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; k text:='band:fixture-rsvp-band'; doc uuid:='10000000-0000-4000-8000-000000000001'; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 r:=public.get_toolbox_event_packing_documents(u,k);
 if r#>>'{0,label}' is distinct from 'Frontcountry fixture' then raise exception 'Google document not selectable';end if;
 r:=public.save_toolbox_event_information_with_document(u,k,'<p>Event</p>',0,null,true,doc,false);
 if r#>>'{packing_document,id}' is distinct from doc::text then raise exception 'Google document not saved';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.get_toolbox_event_information(u,k);
 if r#>>'{packing_document,id}' is distinct from doc::text then raise exception 'Event reader cannot access assigned document';end if;
 begin perform public.save_toolbox_event_information_with_document(u,k,'',1,null,true,null,false);raise exception 'Unauthorized save accepted';exception when raise_exception then if sqlerrm<>'Adult leadership access required' then raise;end if;end;
end $$;
reset role;
update toolbox_private.admin_navigation_layout set items=jsonb_set(items,'{0,sections,0,buttons,0,hidden}','true') where unit_id=current_setting('rsvp_test.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; k text:='band:fixture-rsvp-band'; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.parent'),true);
 r:=public.get_toolbox_event_information(u,k);
 if r#>>'{packing_document,label}' is distinct from 'Frontcountry fixture' then raise exception 'Hidden nav button disabled event access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.outsider'),true);
 begin perform public.get_toolbox_event_information(u,k);raise exception 'Cross-unit access accepted';exception when raise_exception then if sqlerrm<>'Troop membership required' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.leader'),true);
 r:=public.save_toolbox_event_information_with_document(u,k,'<p>Edited</p>',1,null,true,null,true);
 if r#>>'{packing_document,label}' is distinct from 'Frontcountry fixture' then raise exception 'Unrelated edit lost document';end if;
 r:=public.save_toolbox_event_information_with_document(u,k,'<p>Edited</p>',2,null,true,null,false);
 if r->'packing_document' is distinct from 'null'::jsonb then raise exception 'Document not cleared';end if;
end $$;
reset role;
rollback;
