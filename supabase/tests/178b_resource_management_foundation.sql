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
 a jsonb; b jsonb; r jsonb; area text; k text; denied boolean;
 s1 uuid; s2 uuid; ordinary uuid; parent_only uuid; youth_only uuid; hidden_card uuid; restricted uuid; restricted_card uuid; foreign_section uuid; foreign_card uuid;
begin
 if has_table_privilege('anon','public.toolbox_resources','SELECT')
    or has_table_privilege('authenticated','public.toolbox_resources','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_table_privilege('authenticated','public.toolbox_resource_sections','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_function_privilege('anon','public.save_toolbox_resource_with_visibility(uuid,uuid,integer,text,text,text,text,text[],boolean)','EXECUTE')
    or has_function_privilege('anon','public.save_toolbox_resource_section_with_visibility(uuid,uuid,integer,text,text,text[],boolean)','EXECUTE')
 then raise exception 'FAIL: direct access grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rm.otheradmin'),true);
 foreach area in array array['advancement','troop-desk','new-scouts-parents','packing-lists','plc-leadership'] loop
   a:=public.add_toolbox_resource_section(v,area,'Fictional '||area);
   if a->>'area'<>area or a->>'visible_roles' is null then raise exception 'FAIL: other-unit area';end if;
   r:=public.save_toolbox_resource(v,null,0,'custom-'||(a->>'id'),'Fictional other-unit card',null,'Other unit only');
   if area='advancement' then foreign_section:=(a->>'id')::uuid;foreign_card:=(r->>'id')::uuid;end if;
 end loop;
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
 denied:=false;begin perform public.save_toolbox_resource_with_visibility(u,null,0,'custom-'||s1::text,'Invalid roles',null,'Fictional body',array['everyone','parent'],false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid audience';end if;
 if not exists(select 1 from public.toolbox_resources where id=hidden_card) then raise exception 'FAIL: manager hidden read';end if;
 foreach k in array array['parent','leader','scout','youthleader','inactive','outsider','otherparent','unverified'] loop
   perform set_config('request.jwt.claim.sub',current_setting('rm.'||k),true);
   if (exists(select 1 from public.toolbox_resources where id=ordinary)) is distinct from (k in ('parent','leader','scout','youthleader')) then raise exception 'FAIL: everyone visibility %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=parent_only)) is distinct from (k='parent') then raise exception 'FAIL: parent visibility %',k;end if;
   if (exists(select 1 from public.toolbox_resources where id=youth_only)) is distinct from (k='youthleader') then raise exception 'FAIL: youth leadership %',k;end if;
   if (exists(select 1 from public.toolbox_resource_sections where id=restricted)) is distinct from (k in ('leader','youthleader')) then raise exception 'FAIL: section audience %',k;end if;
   if exists(select 1 from public.toolbox_resources where id in (hidden_card,restricted_card)) then raise exception 'FAIL: hidden or intersection %',k;end if;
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
rollback;
