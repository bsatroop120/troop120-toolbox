-- 051B: synthetic accounts, rollback only; role-first onboarding is atomic.
begin;
do $$
declare u uuid; a uuid; mid uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('cleanup.test.unit',u::text,true);
 foreach mode in array array['admin','leader','scout','parent','denied','duplicate','unverified','existing','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional cleanup '||mode);
  perform set_config('cleanup.test.'||mode,a::text,true);
  if mode='admin' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional cleanup administrator','adult',true) returning id into mid;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,mid);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
   perform set_config('cleanup.test.admin_member',mid::text,true);
  end if;
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional cleanup existing adult','adult',true) returning id into mid;
 perform set_config('cleanup.test.existing_member',mid::text,true);
end;$$;
do $$
declare u uuid:=current_setting('cleanup.test.unit')::uuid; m uuid; a uuid; s uuid;
begin
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive unused','adult',false) returning id into m;
 perform set_config('cleanup.test.unused',m::text,true);
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive linked','adult',false) returning id into m;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(current_setting('cleanup.test.leader')::uuid,u,m);
 perform set_config('cleanup.test.linked',m::text,true);
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive guardian','adult',false) returning id into a;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional cleanup child','youth',true) returning id into s;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,a,s,'parent');
 perform set_config('cleanup.test.guardian',a::text,true);
end;$$;
do $$
declare u uuid:=current_setting('cleanup.test.unit')::uuid; m uuid; other uuid; p uuid; w uuid;
begin
 insert into public.patrols(unit_id,name) values(u,'Fictional cleanup patrol') returning id into p;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional same name Scout','youth',true) returning id into m;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional same name Scout','youth',true) returning id into other;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m),(u,p,other);
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,'scribe');
 insert into public.toolbox_advancement_answers(unit_id,scout_id,rank_name,requirement_id,answer) values(u,m,'Scout','1a','Fictional note'),(u,other,'Scout','1a','Retain this note');
 insert into public.toolbox_merit_badge_workbooks(unit_id,scout_id,badge_key,title,edition,effective_from,source_url,requirements)
 values(u,m,'fictional','Fictional badge','fictional-2026','2026-01-01','https://www.scouting.org/skills/merit-badges/all/','[{"id":"1","number":"1","hint":"Study","depth":0}]') returning id into w;
 insert into public.toolbox_merit_badge_answers(workbook_id,unit_id,scout_id,requirement_id,answer) values(w,u,m,'1','Fictional merit badge note');
 update public.members set active=false where unit_id=u and id=m;
 perform set_config('cleanup.test.target',m::text,true);
 perform set_config('cleanup.test.other',other::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('cleanup.test.unit')::uuid; m uuid:=current_setting('cleanup.test.target')::uuid; p jsonb; denied boolean; guard uuid:=current_setting('cleanup.test.guardian')::uuid;
begin
 if has_function_privilege('anon','public.preview_toolbox_member_deletion(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.delete_toolbox_member_with_cleanup(uuid,uuid,jsonb)','EXECUTE') then raise exception 'FAIL: anonymous grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.test.outsider'),true);
 denied:=false;begin perform public.preview_toolbox_member_deletion(u,m);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized preview';end if;
 denied:=false;begin perform public.delete_toolbox_member_with_cleanup(u,m,'{}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized deletion';end if;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.test.admin'),true);
 p:=public.preview_toolbox_member_deletion(u,guard);
 if jsonb_array_length(p->'blockers')=0 then raise exception 'FAIL: missing family blocker';end if;
 denied:=false;begin perform public.delete_toolbox_member_with_cleanup(u,guard,p);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: protected family deletion';end if;
 p:=public.preview_toolbox_member_deletion(u,m);
 if jsonb_array_length(p->'blockers')<>0 or (p->'remove'->>'Patrol assignments')::int<>1 or (p->'remove'->>'Position records')::int<>1 or (p->'remove'->>'Rank workbook answers')::int<>1 or (p->'remove'->>'Merit badge workbooks')::int<>1 or (p->'remove'->>'Merit badge answers')::int<>1 then raise exception 'FAIL: incorrect cleanup preview %',p;end if;
 denied:=false;begin perform public.delete_toolbox_member_with_cleanup(u,m,'{}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale preview accepted';end if;
 perform public.delete_toolbox_member_with_cleanup(u,m,p);
end;$$;
reset role;
do $$
declare m uuid:=current_setting('cleanup.test.target')::uuid; o uuid:=current_setting('cleanup.test.other')::uuid;
begin
 if exists(select 1 from public.members where id=m) or exists(select 1 from public.patrol_members where member_id=m) or exists(select 1 from public.toolbox_advancement_answers where scout_id=m) or exists(select 1 from public.toolbox_merit_badge_workbooks where scout_id=m) then raise exception 'FAIL: cleanup';end if;
 if not exists(select 1 from public.members where id=o) or not exists(select 1 from public.patrol_members where member_id=o) or not exists(select 1 from public.toolbox_advancement_answers where scout_id=o and answer='Retain this note') then raise exception 'FAIL: same-name member affected';end if;
end;$$;
rollback;
