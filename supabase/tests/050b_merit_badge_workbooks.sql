-- 050B: synthetic merit badge workbooks; scope, idempotence, versioning and reversible removal.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Workbook '||mode);
  perform set_config('mb.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Workbook '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  perform set_config('mb.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('parent','otherparent') then 'parent' when mode in ('scout','other') then 'scout' else mode end);
 end loop;
 insert into public.user_roles(profile_id,unit_id,role_code) values(current_setting('mb.test.admin')::uuid,u,'parent');
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values
 (u,current_setting('mb.test.member_admin')::uuid,current_setting('mb.test.member_scout')::uuid,'parent'),
 (u,current_setting('mb.test.member_parent')::uuid,current_setting('mb.test.member_scout')::uuid,'parent'),
 (u,current_setting('mb.test.member_otherparent')::uuid,current_setting('mb.test.member_other')::uuid,'guardian');
 perform set_config('mb.test.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mb.test.unit')::uuid; s uuid:=current_setting('mb.test.member_scout')::uuid; o uuid:=current_setting('mb.test.member_other')::uuid; r jsonb; w uuid; mode text; denied boolean;
 req jsonb:='[{"id":"1","number":"1","depth":0,"hint":"Study and discuss."},{"id":"2","number":"2","depth":0,"hint":"Record your activity."}]';
begin
 if has_table_privilege('anon','public.toolbox_merit_badge_workbooks','SELECT') or has_table_privilege('anon','public.toolbox_merit_badge_answers','SELECT') or has_table_privilege('authenticated','public.toolbox_merit_badge_workbooks','INSERT,UPDATE,DELETE') or has_table_privilege('authenticated','public.toolbox_merit_badge_answers','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.import_toolbox_merit_badge(uuid,uuid,text,text,text,text,text,jsonb)','EXECUTE') or has_function_privilege('anon','public.remove_toolbox_merit_badge(uuid,uuid,uuid,integer)','EXECUTE') or has_function_privilege('anon','public.save_toolbox_merit_badge_answer(uuid,uuid,uuid,text,text,integer)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mb.test.scout'),true);
 r:=public.import_toolbox_merit_badge(u,s,'fictional','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);w:=(r->>'id')::uuid;
 if (r->>'version')::int<>1 then raise exception 'FAIL: import';end if;
 r:=public.import_toolbox_merit_badge(u,s,'fictional','Fictional badge','fictional-2027','2027-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 if (r->>'id')::uuid<>w or (r->>'version')::int<>1 then raise exception 'FAIL: duplicate import';end if;
 if not exists(select 1 from public.toolbox_merit_badge_workbooks where id=w and edition='fictional-2026') then raise exception 'FAIL: pinned edition';end if;
 r:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional note',0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mb.test.parent'),true);
 r:=public.save_toolbox_merit_badge_answer(u,s,w,'1','Fictional parent note',1);
 if (r->>'version')::int<>2 then raise exception 'FAIL: parent edit';end if;
 foreach mode in array array['admin','leader','parent','otherparent','scout','other','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('mb.test.'||mode),true);
  if (exists(select 1 from public.toolbox_merit_badge_workbooks where id=w)) is distinct from (mode in ('admin','leader','parent','scout')) or (exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w)) is distinct from (mode in ('admin','leader','parent','scout')) then raise exception 'FAIL: read %',mode;end if;
  if mode not in ('parent','scout') then
   denied:=false;begin perform public.save_toolbox_merit_badge_answer(u,s,w,'1','Unauthorized',2);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized edit %',mode;end if;
   denied:=false;begin perform public.import_toolbox_merit_badge(u,s,'other-fictional','Unauthorized','other-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized import %',mode;end if;
   denied:=false;begin perform public.remove_toolbox_merit_badge(u,s,w,1);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized removal %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('mb.test.parent'),true);
 denied:=false;begin perform public.save_toolbox_merit_badge_answer(u,s,w,'1','Stale',1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale answer';end if;
 denied:=false;begin perform public.save_toolbox_merit_badge_answer(u,s,w,'99','Invalid',0);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid requirement';end if;
 denied:=false;begin perform public.import_toolbox_merit_badge(u,o,'fictional','Unauthorized','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/',req);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: other scout import';end if;
 if not public.remove_toolbox_merit_badge(u,s,w,1) then raise exception 'FAIL: remove';end if;
 if exists(select 1 from public.toolbox_merit_badge_workbooks where id=w) or exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w) then raise exception 'FAIL: archived visibility';end if;
 denied:=false;begin perform public.save_toolbox_merit_badge_answer(u,s,w,'1','Archived',2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: archived write';end if;
 r:=public.import_toolbox_merit_badge(u,s,'fictional','Fictional badge','fictional-2027','2027-01-01','https://www.scouting.org/skills/merit-badges/all/',req);
 if (r->>'id')::uuid<>w or (r->>'version')::int<>3 or not exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w and answer='Fictional parent note' and version=2) then raise exception 'FAIL: restore notes';end if;
end;$$;
reset role;
rollback;
