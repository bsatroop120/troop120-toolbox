-- 028B: Rollback-only test of plan removal authorization and stale-version guard.
-- Fictional fixtures only; does not enable Scout sign-in.
begin;
do $$
declare u uuid; admin_id uuid; p1 uuid; p2 uuid; child uuid; other_scout uuid;
 parent_id uuid:=gen_random_uuid(); leader_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid(); actor uuid;
 parent_member uuid; leader_member uuid; plan1 uuid; plan2 uuid;
 plan jsonb:=jsonb_build_object('roster_required',false,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Fictional Pancakes','duties','{}'::jsonb)),'daily_duties',jsonb_build_array(jsonb_build_object('day','Saturday','duties','{}'::jsonb)),'shoppers',jsonb_build_array(null::text,null::text),'shopping','[]'::jsonb);
 event_key text:='remove-test-'||gen_random_uuid()::text;
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into admin_id from public.user_roles ur
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
 where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
 if admin_id is null then raise exception 'Active test administrator required';end if;
 for actor in select unnest(array[parent_id,leader_id,outsider_id]) loop
   insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
   values(actor,'authenticated','authenticated',actor::text||'@example.invalid',now(),now(),now(),'{}','{}');
   insert into public.profiles(id,display_name) values(actor,'Fictional Removal Account') on conflict(id) do nothing;
 end loop;
 insert into public.patrols(unit_id,name) values(u,'Fictional Remove A '||gen_random_uuid()) returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Fictional Remove B '||gen_random_uuid()) returning id into p2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Remove Scout','youth') returning id into child;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Other Scout','youth') returning id into other_scout;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Remove Parent','adult') returning id into parent_member;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Remove Leader','adult') returning id into leader_member;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,child),(u,p2,other_scout);
 insert into public.member_accounts(profile_id,unit_id,member_id) values(parent_id,u,parent_member),(leader_id,u,leader_member);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,parent_member,child,'parent');
 insert into public.user_roles(profile_id,unit_id,role_code) values(parent_id,u,'parent'),(leader_id,u,'leader');
 insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan)
 values(u,p1,'Fictional Remove A',event_key,'Fictional Campout',now()+interval '1 day',now()+interval '2 days',plan) returning id into plan1;
 insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan)
 values(u,p2,'Fictional Remove B',event_key,'Fictional Campout',now()+interval '1 day',now()+interval '2 days',plan) returning id into plan2;
 perform set_config('remove.test',jsonb_build_object('u',u,'admin',admin_id,'parent',parent_id,'leader',leader_id,'outsider',outsider_id,'p1',p1,'p2',p2,'plan1',plan1,'plan2',plan2,'event',event_key,'plan',plan)::text,true);
end;
$$;
set local role authenticated;
do $$
declare f jsonb:=current_setting('remove.test')::jsonb; u uuid:=(f->>'u')::uuid; p1 uuid:=(f->>'p1')::uuid; p2 uuid:=(f->>'p2')::uuid;
 plan1 uuid:=(f->>'plan1')::uuid; plan2 uuid:=(f->>'plan2')::uuid;
 actor uuid; mode text; denied boolean; i integer;
begin
 if has_function_privilege('anon','public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer)','EXECUTE')
 or not has_function_privilege('authenticated','public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_meal_plans','DELETE')
 then raise exception 'FAIL: removal privileges';end if;
 for mode in select unnest(array['leader','outsider','parent']) loop
   actor:=(f->>mode)::uuid;
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   denied:=false;
   begin perform public.remove_toolbox_meal_plan(u,plan2,p2,1);
   exception when raise_exception then if sqlerrm<>'Meal plan edit access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized removal %',mode;end if;
 end loop;
 -- Parent owns edit access to patrol A, not B.
 for i in 1..2 loop
   denied:=false;
   begin
     if i=1 then perform public.remove_toolbox_meal_plan(u,plan1,p1,2);
     else perform public.remove_toolbox_meal_plan(u,plan2,p1,1);end if;
   exception when raise_exception then
     if sqlerrm not in ('Meal plan changed; reload before removing','Meal plan unavailable') then raise;end if;denied:=true;
   end;
   if not denied then raise exception 'FAIL: stale or wrong patrol removal';end if;
 end loop;
 if not public.remove_toolbox_meal_plan(u,plan1,p1,1) then raise exception 'FAIL: authorized parent removal';end if;
 if exists(select 1 from public.toolbox_meal_plans where id=plan1) then raise exception 'FAIL: removed plan still present';end if;
 actor:=(f->>'admin')::uuid;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 if not exists(select 1 from public.toolbox_meal_plans where id=plan2 and version=1) then raise exception 'FAIL: other patrol plan changed';end if;
 if not public.remove_toolbox_meal_plan(u,plan2,p2,1) then raise exception 'FAIL: admin removal';end if;
end;
$$;
reset role;
do $$
declare f jsonb:=current_setting('remove.test')::jsonb;
begin
 if (select count(*) from public.audit_logs where action='meal_plan.removed' and entity_id in ((f->>'plan1')::uuid,(f->>'plan2')::uuid))<>2 then raise exception 'FAIL: audit entries';end if;
 if exists(select 1 from public.toolbox_meal_plans where id in ((f->>'plan1')::uuid,(f->>'plan2')::uuid)) then raise exception 'FAIL: plans not removed';end if;
 -- The unique event/patrol slot is available again.
 insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan)
 values((f->>'u')::uuid,(f->>'p1')::uuid,'Fictional Remove A',f->>'event','Fictional Campout',now()+interval '1 day',now()+interval '2 days',f->'plan');
end;
$$;
rollback;
select 'PASS: scoped removal, stale version, audit, and reusable plan slot' as result;
