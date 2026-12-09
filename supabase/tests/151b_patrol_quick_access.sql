-- 079B: Attendance shortcut persistence with existing account isolation, limits and patrol checks.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; patrol_id uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('quick_test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Quick Access Patrol '||gen_random_uuid()) returning id into patrol_id;
 perform set_config('quick_test.patrol',patrol_id::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Quick Access Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional Quick Access Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('quick_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid; mode text; denied boolean; choices text[]; p text:=current_setting('quick_test.patrol'); c text;
begin
 if has_table_privilege('anon','public.toolbox_personal_quick_access','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_quick_access','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_quick_access(uuid,text[])','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('quick_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: cross-account read';end if;
  perform public.save_toolbox_personal_quick_access(u,array['band','calendar','photos','packing','events','handbook']);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and profile_id=auth.uid() and shortcuts=array['band','calendar','photos','packing','events','handbook']) then raise exception 'FAIL: ordered six shortcuts';end if;
  choices:=array['annual-calendar','attendance','rank-scout','merit-badges','study-guide','packing-summer-camp'];
  perform public.save_toolbox_personal_quick_access(u,choices);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and shortcuts=choices) then raise exception 'FAIL: expanded choices';end if;
  foreach c in array array['center','menu','roster','chuck-box'] loop
   denied:=false;
   begin perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p||':'||c]);
   exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
   if denied is distinct from (mode not in ('admin','leader')) then raise exception 'FAIL: patrol shortcut scope %',mode;end if;
  end loop;
  denied:=false;
  begin perform public.save_toolbox_personal_quick_access(u,array['all-patrols']);
  exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
  if denied is distinct from (mode not in ('admin','leader')) then raise exception 'FAIL: overview shortcut scope %',mode;end if;
  perform public.save_toolbox_personal_quick_access(u,array[]::text[]);
  if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and cardinality(shortcuts)=0) then raise exception 'FAIL: explicit empty selection';end if;
  perform public.save_toolbox_personal_quick_access(u,array['calendar','band']);
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.parent'),true);
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['band','calendar','photos','packing','events','handbook','minutes']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: over limit';end if;
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['band','band']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate';end if;
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['patrol:bad:menu']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid key';end if;
 perform public.save_toolbox_personal_quick_access(u,null);
 if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.admin'),true);
 if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and shortcuts=array['calendar','band']) then raise exception 'FAIL: parent reset affected admin';end if;
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('quick_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_quick_access where unit_id=u) then raise exception 'FAIL: unauthorized read';end if;
  denied:=false;
  begin perform public.save_toolbox_personal_quick_access(u,array['band']);
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save';end if;
 end loop;
end;
$$;
reset role;
-- Additional fictional parent/scout membership and lifecycle checks.
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid; p1 uuid:=current_setting('quick_test.patrol')::uuid;
 p2 uuid; p3 uuid; parent_member uuid; scout_member uuid; child2 uuid; child3 uuid;
begin
 select member_id into strict parent_member from public.member_accounts where unit_id=u and profile_id=current_setting('quick_test.parent')::uuid;
 select member_id into strict scout_member from public.member_accounts where unit_id=u and profile_id=current_setting('quick_test.scout')::uuid;
 insert into public.patrols(unit_id,name) values(u,'Fictional second patrol '||gen_random_uuid()) returning id into p2;
 insert into public.patrols(unit_id,name) values(u,'Fictional unauthorized patrol '||gen_random_uuid()) returning id into p3;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional second child','youth') returning id into child2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional third child','youth') returning id into child3;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,scout_member),(u,p1,child2),(u,p2,child3);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,parent_member,scout_member,'parent'),(u,parent_member,child2,'parent'),(u,parent_member,child3,'parent');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,scout_member,'senior-patrol-leader');
 perform set_config('quick_extra.p2',p2::text,true);perform set_config('quick_extra.p3',p3::text,true);
 perform set_config('quick_extra.child2',child2::text,true);perform set_config('quick_extra.child3',child3::text,true);
 perform set_config('quick_extra.scout',scout_member::text,true);perform set_config('quick_extra.parent_member',parent_member::text,true);
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid;p1 text:=current_setting('quick_test.patrol');p2 text:=current_setting('quick_extra.p2');p3 text:=current_setting('quick_extra.p3');d jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.parent'),true);
 d:=public.get_toolbox_meal_access(u);
 if (select count(*) from jsonb_array_elements(d->'patrols') x where x->>'id'=p1)<>1 or not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p2) or exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p3) then raise exception 'FAIL: parent patrol deduplication and scope';end if;
 perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p1||':center','patrol:'||p2||':center']);
 denied:=false;begin perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p3||':center']);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized parent shortcut';end if;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.scout'),true);
 d:=public.get_toolbox_meal_access(u);
 if not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p1) or exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id' in (p2,p3)) then raise exception 'FAIL: SPL patrol scope';end if;
 perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p1||':center']);
end $$;
reset role;
update public.toolbox_scout_responsibilities set position_code='assistant-senior-patrol-leader' where unit_id=current_setting('quick_test.unit')::uuid and member_id=current_setting('quick_extra.scout')::uuid;
insert into public.user_roles(unit_id,profile_id,role_code) values(current_setting('quick_test.unit')::uuid,current_setting('quick_test.parent')::uuid,'leader');
set local role authenticated;
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid;p1 text:=current_setting('quick_test.patrol');p2 text:=current_setting('quick_extra.p2');p3 text:=current_setting('quick_extra.p3');d jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.scout'),true);d:=public.get_toolbox_meal_access(u);
 if not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p1) or exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id' in (p2,p3)) then raise exception 'FAIL: ASPL patrol scope';end if;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.parent'),true);d:=public.get_toolbox_meal_access(u);
 if not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p3) then raise exception 'FAIL: combined parent and leader access';end if;
 perform public.save_toolbox_personal_quick_access(u,array['all-patrols','patrol:'||p3||':center']);
end $$;
reset role;
delete from public.user_roles where unit_id=current_setting('quick_test.unit')::uuid and profile_id=current_setting('quick_test.parent')::uuid and role_code='leader';
update public.patrol_members set patrol_id=current_setting('quick_extra.p2')::uuid where unit_id=current_setting('quick_test.unit')::uuid and member_id=current_setting('quick_extra.scout')::uuid;
update public.members set active=false where unit_id=current_setting('quick_test.unit')::uuid and id=current_setting('quick_extra.child2')::uuid;
delete from public.family_relationships where unit_id=current_setting('quick_test.unit')::uuid and adult_member_id=current_setting('quick_extra.parent_member')::uuid and scout_member_id=current_setting('quick_extra.child3')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('quick_test.unit')::uuid;p1 text:=current_setting('quick_test.patrol');p2 text:=current_setting('quick_extra.p2');d jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.parent'),true);d:=public.get_toolbox_meal_access(u);
 if exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p1) or not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p2) then raise exception 'FAIL: parent transfer/deactivation refresh';end if;
 denied:=false;begin perform public.save_toolbox_personal_quick_access(u,array['patrol:'||p1||':center']);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: revoked patrol shortcut';end if;
 perform set_config('request.jwt.claim.sub',current_setting('quick_test.scout'),true);d:=public.get_toolbox_meal_access(u);
 if exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p1) or not exists(select 1 from jsonb_array_elements(d->'patrols') x where x->>'id'=p2) then raise exception 'FAIL: scout transfer refresh';end if;
end $$;
reset role;
rollback;
