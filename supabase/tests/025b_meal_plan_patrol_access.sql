-- 025B: Rollback-only tests of meal planning permission matrix.
-- Synthetic accounts only. Privileged fixture setup does not enable Scout approval.
begin;
do $$
declare u uuid; a uuid; p1 uuid; p2 uuid; p3 uuid; child1 uuid; child2 uuid; peer1 uuid; parent_member uuid; both_member uuid; leader_member uuid;
  parent_user uuid:=gen_random_uuid(); both_user uuid:=gen_random_uuid(); leader_user uuid:=gen_random_uuid(); scout_user uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  test_event text:='test-event-'||gen_random_uuid()::text; test_event2 text:='test-event-'||gen_random_uuid()::text; test_event3 text:='test-event-'||gen_random_uuid()::text; fixture_user uuid; plan jsonb; plan1 uuid; plan2 uuid; plan3 uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into a from public.user_roles ur join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
 if a is null then raise exception 'Active test admin required';end if;
 for fixture_user in select unnest(array[parent_user,both_user,leader_user,scout_user,outsider]) loop
   insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
   values(fixture_user,'authenticated','authenticated',fixture_user::text||'@example.invalid',now(),now(),now(),'{}','{}');
   insert into public.profiles(id,display_name) values(fixture_user,'Fictional Meal Test') on conflict(id) do nothing;
 end loop;
 insert into public.patrols(unit_id,name) values(u,'Test Patrol A '||gen_random_uuid()) returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Test Patrol B '||gen_random_uuid()) returning id into p2;
 insert into public.patrols(unit_id,name) values(u,'Test Patrol C '||gen_random_uuid()) returning id into p3;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Scout A','youth') returning id into child1;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Scout B','youth') returning id into child2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Peer A','youth') returning id into peer1;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Parent','adult') returning id into parent_member;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Leader Parent','adult') returning id into both_member;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Leader','adult') returning id into leader_member;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,child1),(u,p2,child2),(u,p1,peer1);
 insert into public.member_accounts(profile_id,unit_id,member_id) values(parent_user,u,parent_member),(both_user,u,both_member),(leader_user,u,leader_member),(scout_user,u,child1);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,parent_member,child1,'parent'),(u,parent_member,child2,'parent'),(u,both_member,child1,'parent');
 insert into public.user_roles(profile_id,unit_id,role_code) values(parent_user,u,'parent'),(both_user,u,'parent'),(both_user,u,'leader'),(leader_user,u,'leader'),(scout_user,u,'scout');
 insert into public.toolbox_band_events(unit_id,events,refreshed_at)
 values(u,jsonb_build_array(jsonb_build_object('title','Fictional Meal Event','event_url',test_event,'starts_at',now()+interval '1 day','ends_at',now()+interval '3 days'),jsonb_build_object('title','Fictional Parent Create','event_url',test_event2,'starts_at',now()+interval '8 days','ends_at',now()+interval '10 days'),jsonb_build_object('title','Fictional Scout Create','event_url',test_event3,'starts_at',now()+interval '15 days','ends_at',now()+interval '17 days')),now())
 on conflict(unit_id) do update set events=excluded.events;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 plan:=jsonb_build_object('roster_required',true,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Pancakes','duties','{}'::jsonb)),'shoppers',jsonb_build_array(null::text,null::text),'shopping','[]'::jsonb);
 plan1:=(public.save_toolbox_meal_plan(u,null,0,p1,test_event,plan)->>'id')::uuid;
 plan2:=(public.save_toolbox_meal_plan(u,null,0,p2,test_event,plan)->>'id')::uuid;
 plan3:=(public.save_toolbox_meal_plan(u,null,0,p3,test_event,plan)->>'id')::uuid;
 perform set_config('meal.test_fixture',jsonb_build_object('u',u,'a',a,'p1',p1,'p2',p2,'p3',p3,'child1',child1,'child2',child2,'peer1',peer1,'parent_member',parent_member,'parent',parent_user,'both',both_user,'leader',leader_user,'scout',scout_user,'outsider',outsider,'event',test_event,'event2',test_event2,'event3',test_event3,'plan',plan,'plan1',plan1,'plan2',plan2,'plan3',plan3)::text,true);
end $$;

set local role authenticated;
do $$
declare f jsonb:=current_setting('meal.test_fixture')::jsonb; u uuid:=(f->>'u')::uuid; p1 uuid:=(f->>'p1')::uuid;p2 uuid:=(f->>'p2')::uuid;p3 uuid:=(f->>'p3')::uuid;
  actor uuid; perm jsonb; mode text; pid uuid; plan_id uuid; i integer; expected_read boolean; expected_edit boolean; expected_version integer; denied boolean; payload jsonb;
begin
 if has_table_privilege('anon','public.toolbox_meal_plans','SELECT') or has_table_privilege('authenticated','public.toolbox_meal_plans','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_meal_access(uuid)','EXECUTE') then raise exception 'FAIL: grants';end if;
 for mode in select unnest(array['a','parent','both','leader','scout','outsider']) loop
   actor:=(f->>mode)::uuid;
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   perm:=public.get_toolbox_meal_access(u);
   for i in 1..3 loop
     pid:=(f->>('p'||i))::uuid;plan_id:=(f->>('plan'||i))::uuid;
     expected_read:=mode in ('a','both','leader') or (mode='parent' and i in (1,2)) or (mode='scout' and i=1);
     expected_edit:=mode='a' or (mode='parent' and i in (1,2)) or (mode in ('both','scout') and i=1);
     if exists(select 1 from public.toolbox_meal_plans where id=plan_id) is distinct from expected_read then raise exception 'FAIL: % read patrol %',mode,i;end if;
     if exists(select 1 from jsonb_array_elements(perm->'patrols') x where x->>'id'=pid::text) is distinct from expected_read then raise exception 'FAIL: % patrol list %',mode,i;end if;
     if exists(select 1 from jsonb_array_elements(perm->'patrols') x where x->>'id'=pid::text and (x->>'can_edit')::boolean) is distinct from expected_edit then raise exception 'FAIL: % edit flag %',mode,i;end if;
     if not expected_edit and exists(select 1 from jsonb_array_elements(perm->'roster') x where x->>'patrol_id'=pid::text) then raise exception 'FAIL: % roster leak %',mode,i;end if;
     if i=1 and expected_edit and not exists(select 1 from jsonb_array_elements(perm->'roster') x where x->>'member_id'=f->>'peer1') then raise exception 'FAIL: editable patrol roster missing';end if;
     select version into expected_version from public.toolbox_meal_plans where id=plan_id;
     denied:=false;
     begin perform public.save_toolbox_meal_plan(u,plan_id,coalesce(expected_version,1),pid,f->>'event',f->'plan');
     exception when raise_exception then if sqlerrm<>'Meal plan edit access required' then raise;end if;denied:=true;end;
     if denied=expected_edit then raise exception 'FAIL: % save patrol %',mode,i;end if;
     if not expected_edit then
       denied:=false;
       begin perform public.save_toolbox_meal_plan(u,null,0,pid,f->>'event',f->'plan');
       exception when raise_exception then if sqlerrm<>'Meal plan edit access required' then raise;end if;denied:=true;end;
       if not denied then raise exception 'FAIL: unauthorized create % patrol %',mode,i;end if;
     end if;
   end loop;
   if mode='parent' then
     if public.save_toolbox_meal_plan(u,null,0,p2,f->>'event2',f->'plan')->>'id' is null then raise exception 'FAIL: parent create';end if;
     if exists(select 1 from public.members where id=(f->>'peer1')::uuid) then raise exception 'FAIL: general directory expanded';end if;
     payload:=jsonb_set(f->'plan','{meals,0,duties,head-cook}',to_jsonb(f->>'peer1'));
     select version into expected_version from public.toolbox_meal_plans where id=(f->>'plan1')::uuid;
     perform public.save_toolbox_meal_plan(u,(f->>'plan1')::uuid,expected_version,p1,f->>'event',payload);
     payload:=jsonb_set(f->'plan','{meals,0,duties,head-cook}',to_jsonb(f->>'child2'));
     select version into expected_version from public.toolbox_meal_plans where id=(f->>'plan1')::uuid;
     denied:=false;
     begin perform public.save_toolbox_meal_plan(u,(f->>'plan1')::uuid,expected_version,p1,f->>'event',payload);
     exception when raise_exception then if sqlerrm<>'Select a Scout assigned to this patrol' then raise;end if;denied:=true;end;
     if not denied then raise exception 'FAIL: cross-patrol assignment';end if;
   end if;
   if mode='scout' then
     if public.save_toolbox_meal_plan(u,null,0,p1,f->>'event3',f->'plan')->>'id' is null then raise exception 'FAIL: Scout create';end if;
   end if;
 end loop;
 -- Transfer Scout A; parent loses A and gains C, Scout follows C.
 actor:=(f->>'a')::uuid;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 perform public.assign_toolbox_patrol(u,(f->>'child1')::uuid,p3);
 for mode in select unnest(array['parent','scout','both']) loop
   actor:=(f->>mode)::uuid;
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   perm:=public.get_toolbox_meal_access(u);
   if not exists(select 1 from jsonb_array_elements(perm->'patrols') x where x->>'id'=p3::text and (x->>'can_edit')::boolean) or exists(select 1 from jsonb_array_elements(perm->'patrols') x where x->>'id'=p1::text and (x->>'can_edit')::boolean) then raise exception 'FAIL: transfer access %',mode;end if;
   if mode<>'both' and exists(select 1 from public.toolbox_meal_plans where id=(f->>'plan1')::uuid) then raise exception 'FAIL: old patrol access after transfer';end if;
 end loop;
end $$;
reset role;
rollback;
select 'PASS: administrator, parent with two Scouts, Leader, Leader+Parent, synthetic Scout, outsider, roster privacy and transfer' as result;
