-- Fictional data only. Run after the registered migration in a disposable reference DB.
begin;
do $$
declare u uuid; v uuid; a uuid; m uuid; k text; t uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Other Resource Unit','fictional-resources-other') returning id into v;
 perform set_config('rm.unit',u::text,true);perform set_config('rm.other',v::text,true);
 foreach k in array array['site','delegate','parent','leader','scout','youthleader','inactive','unverified','outsider','otheradmin','otherparent'] loop
  t:=case when k in ('otheradmin','otherparent') then v else u end;
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional resource actor');
  perform set_config('rm.'||k,a::text,true);
  if k='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(t,'Fictional resource member',case when k in ('scout','youthleader') then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  perform set_config('rm.'||k||'_member',m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,t,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,t,case when k in ('site','otheradmin','inactive') then 'admin'
     when k in ('delegate','unverified') then 'unit_admin'
     when k in ('scout','youthleader') then 'scout'
     when k in ('parent','otherparent') then 'parent' else 'leader' end);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('rm.parent_member')::uuid,current_setting('rm.scout_member')::uuid,'parent'),
       (u,current_setting('rm.parent_member')::uuid,current_setting('rm.youthleader_member')::uuid,'parent');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('rm.parent_member')::uuid,current_setting('rm.scout_member')::uuid,'confirmed','scout-account-pilot-v1'),
       (u,current_setting('rm.parent_member')::uuid,current_setting('rm.youthleader_member')::uuid,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
 values(u,current_setting('rm.youthleader_member')::uuid,'scribe');
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rm.unit')::uuid; v uuid:=current_setting('rm.other')::uuid;
 a jsonb; b jsonb; r jsonb; area text; k text; denied boolean; expected_starters integer;
 s1 uuid; s2 uuid; ordinary uuid; parent_only uuid; youth_only uuid; hidden_card uuid; restricted uuid; restricted_card uuid; foreign_section uuid; foreign_card uuid; copied_parent uuid; copied_hidden uuid; hidden_section uuid; hidden_section_card uuid; narrowed uuid; narrowed_card uuid; builtin_card uuid; seed_card uuid; typed_section uuid; typed_card uuid; typed_copy uuid; typed_second uuid; typed_items jsonb:='[{"id":"11111111-1111-1111-1111-111111111111","label":"Water bottle"},{"id":"22222222-2222-2222-2222-222222222222","label":"Rain jacket"}]'::jsonb;
begin
 if has_table_privilege('anon','public.toolbox_resources','SELECT')
    or has_table_privilege('authenticated','public.toolbox_resources','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.toolbox_resource_sections','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_function_privilege('anon','public.save_toolbox_resource_with_visibility(uuid,uuid,integer,text,text,text,text,text[],boolean)','EXECUTE')
    or has_function_privilege('anon','public.save_toolbox_resource_section_with_visibility(uuid,uuid,integer,text,text,text[],boolean)','EXECUTE')
    or has_function_privilege('anon','public.transfer_toolbox_resource(uuid,uuid,integer,text,boolean)','EXECUTE')
    or has_function_privilege('authenticated','toolbox_private.require_safe_resource_transfer(uuid,text,text,text[],boolean)','EXECUTE')
    or has_table_privilege('authenticated','toolbox_private.resource_builtin_overrides','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','toolbox_private.resource_starter_state','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.get_toolbox_resource_builtin_sections(uuid)','EXECUTE')
    or has_function_privilege('anon','public.save_toolbox_resource_builtin_section(uuid,text,integer,text,text[],boolean)','EXECUTE')
    or has_function_privilege('anon','public.initialize_toolbox_resource_starters(uuid)','EXECUTE')
    or has_function_privilege('anon','public.save_toolbox_resource_card(uuid,uuid,integer,text,text,text,text,text[],boolean,text,text,text,jsonb)','EXECUTE')
    or has_function_privilege('anon','public.reorder_toolbox_resource_cards(uuid,text,uuid[],integer[])','EXECUTE')
    or has_table_privilege('authenticated','toolbox_private.resource_master_checks','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.get_toolbox_resource_master_checks(uuid,uuid)','EXECUTE')
    or has_function_privilege('anon','public.set_toolbox_resource_master_check(uuid,uuid,uuid,boolean)','EXECUTE')
 then raise exception 'FAIL: direct access grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.otheradmin'),true);
 foreach area in array array['advancement','troop-desk','new-scouts-parents','packing-lists','plc-leadership'] loop
   a:=public.add_toolbox_resource_section(v,area,'Fictional '||area);
   if a->>'area'<>area or a->>'visible_roles' is null then raise exception 'FAIL: other-unit area';end if;
   r:=public.save_toolbox_resource(v,null,0,'custom-'||(a->>'id'),'Fictional other-unit card',null,'Other unit only');
   if area='advancement' then foreign_section:=(a->>'id')::uuid;foreign_card:=(r->>'id')::uuid;end if;
 end loop;
 -- A clean second unit receives its own editable generic starter resources.
 a:=public.get_toolbox_resource_builtin_sections(v);
 if a->>'legacy_unit'<>'false' or a->>'can_initialize'<>'true' or jsonb_array_length(a->'sections') not in (13,19) then raise exception 'FAIL: clean unit defaults';end if;
 if jsonb_array_length(a->'sections')=19 and not exists(select 1 from jsonb_array_elements(a->'sections') x where x->>'key'='uss-yorktown' and x->>'hidden'='true' and x->>'allowed'='false') then raise exception 'FAIL: legacy-specific packing default in new unit';end if;
 -- This fixture runs after the foundation migration and again against the final schema.
 expected_starters:=case when to_regprocedure('public.get_toolbox_admin_navigation_layout(uuid,boolean)') is null
   then 5 else 2 end;
 if public.initialize_toolbox_resource_starters(v)<>expected_starters or public.initialize_toolbox_resource_starters(v)<>0 then raise exception 'FAIL: starter initialization idempotence';end if;
 select id into strict seed_card from public.toolbox_resources where unit_id=v and category='builtin-welcome' and title='Welcome to Scouting';
 perform public.remove_toolbox_resource(v,seed_card,1);
 if public.initialize_toolbox_resource_starters(v)<>0 or exists(select 1 from public.toolbox_resources where id=seed_card) then raise exception 'FAIL: deleted starter reappeared';end if;
 r:=public.save_toolbox_resource_builtin_section(v,'playbook',0,'Other Unit Playbook',array['everyone'],false);
 if r->>'title'<>'Other Unit Playbook' or (r->>'version')::int<>1 then raise exception 'FAIL: other-unit Playbook override';end if;
 denied:=false;begin perform public.save_toolbox_resource_builtin_section(u,'playbook',0,'Wrong unit',array['everyone'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit built-in edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 a:=public.get_toolbox_resource_builtin_sections(u);
 if a->>'legacy_unit'<>'true' or a->>'can_initialize'<>'false' or not exists(select 1 from jsonb_array_elements(a->'sections') x where x->>'key'='playbook' and x->>'title'='Playbook') then raise exception 'FAIL: Troop 120 preserved';end if;
 denied:=false;begin perform public.initialize_toolbox_resource_starters(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: seeded Troop 120';end if;
 foreach k in array array['rank','merit-badges','invalid'] loop
   denied:=false;begin perform public.save_toolbox_resource_builtin_section(u,k,0,'Forbidden',array['everyone'],false);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: protected or invalid built-in %',k;end if;
 end loop;
 denied:=false;begin perform public.save_toolbox_resource_builtin_section(u,'playbook',0,'Trail Practice',array['parent'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: restricted protected Playbook';end if;
 r:=public.save_toolbox_resource_builtin_section(u,'playbook',0,'Trail Practice',array['everyone'],false);
 if r->>'title'<>'Trail Practice' then raise exception 'FAIL: Playbook rename';end if;
 denied:=false;begin perform public.save_toolbox_resource_builtin_section(u,'playbook',0,'Stale',array['everyone'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale built-in';end if;
 denied:=false;begin perform public.add_toolbox_resource_section(u,'advancement','Trail Practice');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate renamed built-in';end if;
 r:=public.save_toolbox_resource_builtin_section(u,'troop-services',0,'Family Services',array['parent'],false);
 r:=public.save_toolbox_resource(u,null,0,'troop-services','Fictional services card',null,'Fictional');builtin_card:=(r->>'id')::uuid;
 denied:=false;begin perform public.transfer_toolbox_resource(u,builtin_card,1,'advancement-resources',true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: copied restricted built-in to public section';end if;
 -- Typed checklist masters keep stable items, explicit visibility, and ordering.
 a:=public.add_toolbox_resource_section(u,'packing-lists','Fictional Native Lists');typed_section:=(a->>'id')::uuid;
 r:=public.save_toolbox_resource_card(u,null,0,'custom-'||typed_section::text,'Fictional checklist',null,'',array['parent'],false,'checklist','Weekend packing','pack',typed_items);
 typed_card:=(r->>'id')::uuid;
 if r->>'card_type'<>'checklist' or r->'checklist_items'<>typed_items or r->>'description'<>'Weekend packing' or r->>'card_icon'<>'pack' or r->>'body' not like '%Water bottle%' then raise exception 'FAIL: typed checklist save';end if;
 r:=public.save_toolbox_resource_card(u,null,0,'custom-'||typed_section::text,'Fictional guide',null,'General notes',array['everyone'],false,'written','','book','[]'::jsonb);
 typed_second:=(r->>'id')::uuid;
 r:=public.reorder_toolbox_resource_cards(u,'custom-'||typed_section::text,array[typed_second,typed_card],array[1,1]);
 if (r->0->>'id')::uuid<>typed_second or (r->1->>'id')::uuid<>typed_card or (r->1->>'sort_order')::int<>1 or (r->1->>'version')::int<>2 then raise exception 'FAIL: typed ordering';end if;
 denied:=false;begin perform public.reorder_toolbox_resource_cards(u,'custom-'||typed_section::text,array[typed_card],array[2]);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: incomplete resource order';end if;
 denied:=false;begin perform public.reorder_toolbox_resource_cards(u,'custom-'||typed_section::text,array[typed_card,typed_second],array[1,1]);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale resource order';end if;
 denied:=false;begin perform public.save_toolbox_resource(u,typed_card,2,'custom-'||typed_section::text,'Old client overwrite',null,'Unsafe');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy typed edit';end if;
 a:=public.add_toolbox_resource_section(u,'packing-lists','Fictional Native Copies');
 r:=public.transfer_toolbox_resource(u,typed_card,2,'custom-'||(a->>'id'),true);typed_copy:=(r->>'id')::uuid;
 if r->'checklist_items'<>typed_items or r->>'card_type'<>'checklist' or r->>'description'<>'Weekend packing' or r->>'card_icon'<>'pack' or r->'visible_roles'<>'["parent"]'::jsonb then raise exception 'FAIL: typed metadata copy';end if;
 denied:=false;begin perform public.save_toolbox_resource_card(u,null,0,'custom-'||typed_section::text,'Invalid checklist',null,'Notes',array['everyone'],false,'checklist','','pack',typed_items||jsonb_build_array(typed_items->0));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate checklist item IDs';end if;
 denied:=false;begin perform public.save_toolbox_resource_card(u,null,0,'custom-'||typed_section::text,'Invalid Doc','https://example.invalid/document/d/fictional','',array['everyone'],false,'google-doc','','document','[]'::jsonb);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid Google Doc URL';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
 if public.get_toolbox_resource_master_checks(u,typed_card)<>'[]'::jsonb then raise exception 'FAIL: new master progress';end if;
 r:=public.set_toolbox_resource_master_check(u,typed_card,'11111111-1111-1111-1111-111111111111',true);
 if r<>'["11111111-1111-1111-1111-111111111111"]'::jsonb or public.get_toolbox_resource_master_checks(u,typed_copy)<>'[]'::jsonb then raise exception 'FAIL: master progress copy isolation';end if;
 denied:=false;begin perform public.set_toolbox_resource_master_check(u,typed_card,gen_random_uuid(),true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unknown checklist item';end if;
 if public.set_toolbox_resource_master_check(u,typed_card,null,false)<>'[]'::jsonb then raise exception 'FAIL: manual master reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 a:=public.add_toolbox_resource_section(u,'advancement','Fictional Everyone');
 b:=public.add_toolbox_resource_section(u,'advancement','Fictional Second');
 s1:=(a->>'id')::uuid;s2:=(b->>'id')::uuid;
 a:=public.rename_toolbox_resource_section(u,s1,1,'Fictional Renamed');
 if a->>'title'<>'Fictional Renamed' or (a->>'version')::int<>2 then raise exception 'FAIL: rename';end if;
 r:=public.reorder_toolbox_resource_sections(u,'advancement',array[s2,s1],array[1,2]);
 if (r->0->>'id')::uuid<>s2 or (r->1->>'id')::uuid<>s1 or (r->1->>'version')::int<>3 then raise exception 'FAIL: reorder';end if;
 denied:=false;begin perform public.rename_toolbox_resource_section(u,s1,1,'Stale');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale rename';end if;
 denied:=false;begin perform public.reorder_toolbox_resource_sections(u,'advancement',array[s2,foreign_section],array[2,1]);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit reorder';end if;
 denied:=false;begin perform public.reorder_toolbox_resource_sections(u,'advancement',array[s2,s2],array[2,2]);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate order';end if;
 denied:=false;begin perform public.add_toolbox_resource_section(u,'advancement','Rank');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: protected Rank';end if;
 denied:=false;begin perform public.save_toolbox_resource(u,null,0,'custom-'||foreign_section::text,'Forbidden',null,'Forbidden');exception when foreign_key_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit destination';end if;
 r:=public.save_toolbox_resource(u,null,0,'custom-'||s1::text,'Everyone card',null,'Fictional body');ordinary:=(r->>'id')::uuid;
 if r->'visible_roles'<>'["everyone"]'::jsonb or r->>'hidden'<>'false' then raise exception 'FAIL: default visibility';end if;
 r:=public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||s1::text,'Parents card',null,'Fictional body',array['parent'],false);parent_only:=(r->>'id')::uuid;
 r:=public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||s1::text,'Youth leaders card',null,'Fictional body',array['youth-leadership'],false);youth_only:=(r->>'id')::uuid;
 r:=public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||s1::text,'Hidden card',null,'Fictional body',array['everyone'],true);hidden_card:=(r->>'id')::uuid;
 r:=public.save_toolbox_resource(u,parent_only,1,'custom-'||s2::text,'Parents moved',null,'Fictional body');
 if r->'visible_roles'<>'["parent"]'::jsonb then raise exception 'FAIL: legacy edit dropped visibility';end if;
 a:=public.save_toolbox_resource_section_with_visibility(u,null,0,'plc-leadership','Fictional Restricted',array['leader','youth-leadership'],false);
 restricted:=(a->>'id')::uuid;
 r:=public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||restricted::text,'Parent card in leader section',null,'Fictional body',array['parent'],false);
 restricted_card:=(r->>'id')::uuid;
 -- Copy preserves card metadata and source identity/version; move preserves it.
 r:=public.transfer_toolbox_resource(u,parent_only,2,'custom-'||s1::text,true);
 copied_parent:=(r->>'id')::uuid;
 if copied_parent=parent_only or r->'visible_roles'<>'["parent"]'::jsonb or (r->>'version')::int<>1 or not exists(select 1 from public.toolbox_resources where id=parent_only and version=2) then raise exception 'FAIL: copy metadata or source';end if;
 r:=public.transfer_toolbox_resource(u,copied_parent,1,'custom-'||s2::text,false);
 if (r->>'id')::uuid<>copied_parent or (r->>'version')::int<>2 or r->'visible_roles'<>'["parent"]'::jsonb then raise exception 'FAIL: move metadata';end if;
 r:=public.transfer_toolbox_resource(u,hidden_card,1,'custom-'||s2::text,true);copied_hidden:=(r->>'id')::uuid;
 if r->>'hidden'<>'true' then raise exception 'FAIL: hidden copy';end if;
 -- Source section restrictions must survive or the transfer is denied.
 foreach k in array array['move','copy'] loop
   denied:=false;begin perform public.transfer_toolbox_resource(u,restricted_card,1,'custom-'||s1::text,k='copy');exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: transfer broadened section visibility %',k;end if;
 end loop;
 denied:=false;begin perform public.save_toolbox_resource(u,restricted_card,1,'custom-'||s1::text,'Unsafe legacy move',null,'Fictional');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy move broadened section visibility';end if;
 denied:=false;begin perform public.save_toolbox_resource_with_visibility(u,parent_only,2,'custom-'||s1::text,'Unsafe combined move',null,'Fictional',array['everyone'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: combined visibility move';end if;
 denied:=false;begin perform public.transfer_toolbox_resource(u,copied_parent,1,'custom-'||s1::text,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale copy';end if;
 denied:=false;begin perform public.transfer_toolbox_resource(u,ordinary,1,'custom-'||foreign_section::text,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit transfer destination';end if;
 denied:=false;begin perform public.transfer_toolbox_resource(u,foreign_card,1,'custom-'||s1::text,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit transfer source';end if;
 a:=public.save_toolbox_resource_section_with_visibility(u,null,0,'plc-leadership','Fictional Narrower',array['leader'],false);narrowed:=(a->>'id')::uuid;
 r:=public.save_toolbox_resource(u,null,0,'custom-'||restricted::text,'Section restricted',null,'Fictional');
 r:=public.transfer_toolbox_resource(u,(r->>'id')::uuid,1,'custom-'||narrowed::text,true);narrowed_card:=(r->>'id')::uuid;
 a:=public.save_toolbox_resource_section_with_visibility(u,null,0,'troop-desk','Fictional Hidden Section',array['everyone'],true);hidden_section:=(a->>'id')::uuid;
 r:=public.save_toolbox_resource(u,null,0,'custom-'||hidden_section::text,'Hidden by section',null,'Fictional');hidden_section_card:=(r->>'id')::uuid;
 denied:=false;begin perform public.transfer_toolbox_resource(u,hidden_section_card,1,'custom-'||s1::text,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: copied hidden section content to visible section';end if;
 denied:=false;begin perform public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||s1::text,'Invalid roles',null,'Fictional body',array['everyone','parent'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid audience';end if;
 if not exists(select 1 from public.toolbox_resources where id=hidden_card) then raise exception 'FAIL: manager hidden read';end if;
 foreach k in array array['parent','leader','scout','youthleader','inactive','outsider','otherparent','unverified'] loop
   perform set_config('request.jwt.claim.sub',current_setting('rm.'||k),true);
   if (exists(select 1 from public.toolbox_resources where id=builtin_card)) is distinct from (k='parent') then raise exception 'FAIL: built-in section visibility %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=typed_card)) is distinct from (k='parent') or (exists(select 1 from public.toolbox_resources where id=typed_copy)) is distinct from (k='parent') then raise exception 'FAIL: typed card visibility %',k;end if;
   if k<>'parent' then
     denied:=false;begin perform public.get_toolbox_resource_master_checks(u,typed_card);exception when raise_exception then denied:=true;end;
     if not denied then raise exception 'FAIL: unauthorized master progress read %',k;end if;
     denied:=false;begin perform public.set_toolbox_resource_master_check(u,typed_card,'11111111-1111-1111-1111-111111111111',true);exception when raise_exception then denied:=true;end;
     if not denied then raise exception 'FAIL: unauthorized master progress update %',k;end if;
   end if;
   denied:=false;begin perform public.save_toolbox_resource_card(u,typed_card,2,'custom-'||typed_section::text,'Forbidden',null,'Forbidden',array['everyone'],false,'written','',null,'[]'::jsonb);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized typed edit %',k;end if;
   denied:=false;begin perform public.reorder_toolbox_resource_cards(u,'custom-'||typed_section::text,array[typed_second,typed_card],array[2,2]);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized resource ordering %',k;end if;
   denied:=false;begin perform public.save_toolbox_resource_builtin_section(u,'troop-services',1,'Forbidden',array['everyone'],false);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized built-in edit %',k;end if;
   denied:=false;begin perform public.initialize_toolbox_resource_starters(v);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized starter seed %',k;end if;
   if k in ('parent','leader','scout','youthleader') then
     a:=public.get_toolbox_resource_builtin_sections(u);
     if (select (x->>'allowed')::boolean from jsonb_array_elements(a->'sections') x where x->>'key'='troop-services') is distinct from (k='parent') then raise exception 'FAIL: built-in config read %',k;end if;
     if k<>'parent' and exists(select 1 from jsonb_array_elements(a->'sections') x where x->>'key'='troop-services' and x ? 'title') then raise exception 'FAIL: restricted title leaked';end if;
   end if;
   if (exists(select 1 from public.toolbox_resources where id=ordinary)) is distinct from (k in ('parent','leader','scout','youthleader')) then raise exception 'FAIL: everyone visibility %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=parent_only)) is distinct from (k='parent') then raise exception 'FAIL: parent visibility %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=youth_only)) is distinct from (k='youthleader') then raise exception 'FAIL: youth leadership %',k;end if;
   if (exists(select 1 from public.toolbox_resource_sections where id=restricted)) is distinct from (k in ('leader','youthleader')) then raise exception 'FAIL: section audience %',k;end if;
   if exists(select 1 from public.toolbox_resources where id in (hidden_card,restricted_card,copied_hidden,hidden_section_card)) then raise exception 'FAIL: hidden or intersection %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=copied_parent)) is distinct from (k='parent') then raise exception 'FAIL: copied card audience %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=narrowed_card)) is distinct from (k='leader') then raise exception 'FAIL: narrowed destination audience %',k;end if;
   denied:=false;begin perform public.transfer_toolbox_resource(u,ordinary,1,'custom-'||s2::text,true);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized transfer %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=foreign_card)) is distinct from (k='otherparent') then raise exception 'FAIL: unit read %',k;end if;
   denied:=false;begin perform public.save_toolbox_resource_with_visibility(u,ordinary,1,'custom-'||s1::text,'Forbidden',null,'Forbidden',array['everyone'],false);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('rm.delegate'),true);
 r:=public.save_toolbox_resource(u,null,0,'custom-'||s2::text,'Delegated admin',null,'Fictional');
 if r->>'id' is null then raise exception 'FAIL: delegated resource administration';end if;
 denied:=false;begin perform public.remove_toolbox_resource(v,foreign_card,1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: delegated cross-unit write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
 perform public.set_toolbox_unit_admin_permission(u,'resources',true,false);
 perform set_config('request.jwt.claim.sub',current_setting('rm.delegate'),true);
 denied:=false;begin perform public.add_toolbox_resource_section(u,'packing-lists','Forbidden');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: revoked resource capability';end if;
 if exists(select 1 from public.toolbox_resources where id=hidden_card) then raise exception 'FAIL: revoked manager hidden read';end if;
end;$$;
reset role;

-- A fictional outing visible from two aliases. No production calendar or
-- real member names are included in this rollback-only regression.
do $$
declare u uuid:=current_setting('rm.unit')::uuid; e jsonb;
begin
  if toolbox_private.resource_event_packing_cutoff('2026-03-07 20:00:00-05','2026-03-08 15:00:00-04',false) is distinct from '2026-03-09 00:00:00-04'::timestamptz
    or toolbox_private.resource_event_packing_cutoff('2026-10-31 00:00:00-04','2026-11-02 00:00:00-05',true) is distinct from '2026-11-02 00:00:00-05'::timestamptz
    then raise exception 'FAIL: event final local day / exclusive all-day end';end if;
  e:=jsonb_build_object('title','Fictional native packing campout','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
  insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(e||jsonb_build_object('event_url','fixture-native-packing')),now())
    on conflict(unit_id) do update set events=excluded.events;
  insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(e||jsonb_build_object('event_key','google:'||repeat('d',64))),now())
    on conflict(unit_id) do update set enabled=true,events=excluded.events;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rm.unit')::uuid; v uuid:=current_setting('rm.other')::uuid;
  k text:='band:fixture-native-packing'; alias text:='google:'||repeat('d',64);
  scout uuid:=current_setting('rm.scout_member')::uuid; sibling uuid:=current_setting('rm.youthleader_member')::uuid;
  adult uuid:=current_setting('rm.leader_member')::uuid; parent uuid:=current_setting('rm.parent_member')::uuid;
  i1 uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; i2 uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  items jsonb; r jsonb; a uuid; b uuid; c uuid; foreign_master uuid; l1 uuid; l2 uuid; denied boolean; local_category text; other_category text;
begin
  if has_table_privilege('authenticated','toolbox_private.resource_event_packing_checks','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','toolbox_private.resource_event_packing_lists','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','toolbox_private.resource_event_packing_sessions','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.get_toolbox_event_resource_packing(uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.set_toolbox_event_resource_packing_check(uuid,text,uuid,uuid,integer,uuid,boolean)','EXECUTE')
    or has_function_privilege('authenticated','toolbox_private.purge_expired_resource_event_packing()','EXECUTE')
    or has_function_privilege('authenticated','toolbox_private.install_resource_event_packing_cron()','EXECUTE')
    or has_function_privilege('anon','toolbox_private.install_resource_event_packing_cron()','EXECUTE')
    or has_function_privilege('service_role','toolbox_private.install_resource_event_packing_cron()','EXECUTE')
  then raise exception 'FAIL: event packing direct grants';end if;
  items:=jsonb_build_array(jsonb_build_object('id',i1,'label','Fictional first item'),jsonb_build_object('id',i2,'label','Fictional second item'));
  perform set_config('request.jwt.claim.sub',current_setting('rm.otheradmin'),true);
  r:=public.add_toolbox_resource_section(v,'packing-lists','Fictional other native packing');other_category:='custom-'||(r->>'id');
  r:=public.save_toolbox_resource_card(v,null,0,other_category,'Fictional other-unit checklist',null,'',array['everyone'],false,'checklist','','pack',items);foreign_master:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('rm.site'),true);
  r:=public.add_toolbox_resource_section(u,'packing-lists','Fictional event native packing');local_category:='custom-'||(r->>'id');
  r:=public.save_toolbox_resource_card(u,null,0,local_category,'Fictional camp master A',null,'',array['everyone'],false,'checklist','','pack',items);a:=(r->>'id')::uuid;
  r:=public.save_toolbox_resource_card(u,null,0,local_category,'Fictional camp master B',null,'',array['everyone'],false,'checklist','','pack',items);b:=(r->>'id')::uuid;
  r:=public.save_toolbox_resource_card(u,null,0,'advancement-resources','Fictional not-packing checklist',null,'',array['everyone'],false,'checklist','','pack',items);c:=(r->>'id')::uuid;
  perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,k,a,1);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: parent event editor';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.leader'),true);
  r:=public.get_toolbox_event_resource_packing(u,k);
  if r->>'can_manage'<>'true' or jsonb_array_length(r->'lists')<>0 or not exists(select 1 from jsonb_array_elements(r->'masters') x where x->>'id'=a::text)
  then raise exception 'FAIL: event packing available masters';end if;
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,k,foreign_master,1);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: cross-unit master attachment';end if;
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,k,c,1);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: non-packing master attachment';end if;
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,k,a,99);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: stale master attachment';end if;
  r:=public.attach_toolbox_event_resource_packing(u,k,a,1);l1:=(r#>>'{lists,0,id}')::uuid;
  r:=public.attach_toolbox_event_resource_packing(u,alias,b,1);l2:=(r#>>'{lists,1,id}')::uuid;
  if l1 is null or l2 is null or l1=l2 or jsonb_array_length(r->'lists')<>2 then raise exception 'FAIL: multiple alias-linked snapshots';end if;
  perform set_config('rm.event_list_1',l1::text,true);perform set_config('rm.event_list_2',l2::text,true);
  denied:=false;begin perform public.attach_toolbox_event_resource_packing(u,k,a,1);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: duplicate attachment';end if;
  r:=public.save_toolbox_event_resource_packing_copy(u,k,l1,1,'Fictional event copy','',items,false);
  if r#>>'{lists,0,title}'<>'Fictional event copy' or r#>>'{lists,0,version}'<>'2' or (select title from public.toolbox_resources where id=a)<>'Fictional camp master A'
  then raise exception 'FAIL: event edit changed master';end if;
  denied:=false;begin perform public.save_toolbox_event_resource_packing_copy(u,k,l1,1,'Stale event copy','',items,false);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: stale snapshot write';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
  r:=public.get_toolbox_event_resource_packing(u,alias);
  if r->>'can_manage'<>'false' or jsonb_array_length(r->'subjects')<>3 or jsonb_array_length(r->'lists')<>2 then raise exception 'FAIL: linked parent subjects / lists';end if;
  r:=public.set_toolbox_event_resource_packing_check(u,k,l1,scout,2,i1,true);
  if r<>jsonb_build_array(i1) then raise exception 'FAIL: parent check write';end if;
  if public.get_toolbox_event_resource_packing_checks(u,k,l2,scout)<>'[]'::jsonb
    or public.get_toolbox_event_resource_packing_checks(u,k,l1,parent)<>'[]'::jsonb
    or public.get_toolbox_event_resource_packing_checks(u,k,l1,sibling)<>'[]'::jsonb
  then raise exception 'FAIL: cross-list or family progress leak';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.scout'),true);
  if public.get_toolbox_event_resource_packing_checks(u,alias,l1,scout)<>jsonb_build_array(i1) then raise exception 'FAIL: scout did not share parent progress';end if;
  r:=public.set_toolbox_event_resource_packing_check(u,alias,l1,scout,2,i2,true);
  if jsonb_array_length(r)<>2 then raise exception 'FAIL: scout item write';end if;
  denied:=false;begin perform public.get_toolbox_event_resource_packing_checks(u,k,l1,sibling);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: other scout progress read';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.leader'),true);
  denied:=false;begin perform public.get_toolbox_event_resource_packing_checks(u,k,l1,scout);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated staff progress read';end if;
  denied:=false;begin perform public.set_toolbox_event_resource_packing_check(u,k,l1,scout,2,i1,false);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated staff progress write';end if;
  r:=public.set_toolbox_event_resource_packing_check(u,k,l1,adult,2,i2,true);
  if r<>jsonb_build_array(i2) then raise exception 'FAIL: adult personal progress';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.parent'),true);
  if jsonb_array_length(public.get_toolbox_event_resource_packing_checks(u,k,l1,scout))<>2 then raise exception 'FAIL: scout did not share progress with parent';end if;
  if public.set_toolbox_event_resource_packing_check(u,k,l1,scout,2,null,false)<>'[]'::jsonb then raise exception 'FAIL: event manual reset';end if;
  denied:=false;begin perform public.set_toolbox_event_resource_packing_check(u,k,l1,scout,2,gen_random_uuid(),true);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unknown event checklist item';end if;
  perform set_config('request.jwt.claim.sub',current_setting('rm.otherparent'),true);
  denied:=false;begin perform public.get_toolbox_event_resource_packing(u,k);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: cross-unit event read';end if;
end;$$;
reset role;
-- Verify a future date change extends the cutoff without losing progress.
do $$
declare u uuid:=current_setting('rm.unit')::uuid; e jsonb; expected timestamptz;
begin
  e:=jsonb_build_object('title','Fictional native packing campout','starts_at',now()+interval '3 days','ends_at',now()+interval '4 days','all_day',false);
  update public.toolbox_band_events set events=jsonb_build_array(e||jsonb_build_object('event_url','fixture-native-packing')) where unit_id=u;
  update public.toolbox_google_calendar_events set events=jsonb_build_array(e||jsonb_build_object('event_key','google:'||repeat('d',64))) where unit_id=u;
  expected:=toolbox_private.resource_event_packing_cutoff((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz,false);
  if toolbox_private.purge_expired_resource_event_packing()<>0 then raise exception 'FAIL: rescheduled event progress deleted';end if;
  if not exists(select 1 from toolbox_private.resource_event_packing_sessions s join toolbox_private.resource_event_packing_lists l on l.information_id=s.information_id where l.id=current_setting('rm.event_list_1')::uuid and s.expires_at=expected)
  then raise exception 'FAIL: live rescheduled event cutoff';end if;
end;$$;
-- Test owner-only cleanup without waiting for a real outing or cron tick.
update toolbox_private.resource_event_packing_sessions s set expires_at=clock_timestamp()-interval '1 second'
where exists(select 1 from toolbox_private.resource_event_packing_lists l where l.information_id=s.information_id and l.id=current_setting('rm.event_list_1')::uuid);
do $$ begin
  if toolbox_private.purge_expired_resource_event_packing()<>1 then raise exception 'FAIL: expired checklist cleanup';end if;
  if exists(select 1 from toolbox_private.resource_event_packing_checks where list_id in (current_setting('rm.event_list_1')::uuid,current_setting('rm.event_list_2')::uuid))
  then raise exception 'FAIL: expired progress retained';end if;
  if toolbox_private.purge_expired_resource_event_packing()<>0 then raise exception 'FAIL: cleanup not idempotent';end if;
end;$$;
rollback;
