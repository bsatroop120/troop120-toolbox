-- Rollback-only integration test for the adult-admin development preview.
begin;
do $$
declare u uuid; actor uuid; outsider uuid:=gen_random_uuid(); scout uuid; other_scout uuid; event_key text:='test-meal-plan-'||gen_random_uuid()::text;
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into actor from public.user_roles ur
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
 where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
 if actor is null then raise exception 'Active test admin required'; end if;
 insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
 values(outsider,'authenticated','authenticated',outsider::text||'@example.invalid',now(),now(),now(),'{}','{}');
 insert into public.profiles(id,display_name) values(outsider,'Meal Test Account') on conflict(id) do nothing;
 insert into public.members(unit_id,display_name,member_type) values(u,'Meal Test Scout A','youth') returning id into scout;
 insert into public.members(unit_id,display_name,member_type) values(u,'Meal Test Scout B','youth') returning id into other_scout;
 insert into public.toolbox_band_events(unit_id,events,refreshed_at)
 values(u,jsonb_build_array(jsonb_build_object('title','Fictional Campout','event_url',event_key,'starts_at',now()+interval '1 day','ends_at',now()+interval '3 days')),now())
 on conflict(unit_id) do update set events=excluded.events;
 perform set_config('test.meal_unit',u::text,true);
 perform set_config('test.meal_actor',actor::text,true);
 perform set_config('test.meal_outsider',outsider::text,true);
 perform set_config('test.meal_scout',scout::text,true);
 perform set_config('test.meal_other_scout',other_scout::text,true);
 perform set_config('test.meal_event',event_key,true);
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('test.meal_unit')::uuid;
 actor uuid:=current_setting('test.meal_actor')::uuid; outsider uuid:=current_setting('test.meal_outsider')::uuid;
 scout uuid:=current_setting('test.meal_scout')::uuid; other_scout uuid:=current_setting('test.meal_other_scout')::uuid;
 event_key text:=current_setting('test.meal_event'); p uuid; p2 uuid; plan_id uuid; result jsonb; plan jsonb; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_meal_plans','SELECT')
 or has_table_privilege('authenticated','public.toolbox_meal_plans','INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb)','EXECUTE')
 then raise exception 'FAIL: privileges'; end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 p:=public.save_toolbox_patrol(u,null,'Test Patrol '||gen_random_uuid()::text,true);
 p2:=public.save_toolbox_patrol(u,null,'Test Transfer '||gen_random_uuid()::text,true);
 perform public.assign_toolbox_patrol(u,scout,p);
 perform public.assign_toolbox_patrol(u,other_scout,p2);
 plan:=jsonb_build_object('roster_required',true,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Pancakes','duties',jsonb_build_object('head-cook',scout::text))),'shoppers',jsonb_build_array(scout::text,null),'shopping',jsonb_build_array(jsonb_build_object('item','Pancake mix','quantity','1 box','purchased',false)));
 result:=public.save_toolbox_meal_plan(u,null,0,p,event_key,plan);
 plan_id:=(result->>'id')::uuid;
 if (result->'plan') is distinct from plan or result->'duty_names'->>scout::text is distinct from 'Meal Test Scout A' then raise exception 'FAIL: atomic save or name snapshot'; end if;
 denied:=false;
 begin perform public.save_toolbox_meal_plan(u,plan_id,1,p,event_key,jsonb_set(plan,'{meals,0,duties,head-cook}',to_jsonb(other_scout::text)));
 exception when raise_exception then if sqlerrm<>'Select a Scout assigned to this patrol' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: foreign patrol duty';end if;
 perform public.assign_toolbox_patrol(u,scout,p2);
 result:=public.save_toolbox_meal_plan(u,plan_id,1,p,event_key,plan);
 if result->'duty_names'->>scout::text is distinct from 'Meal Test Scout A' then raise exception 'FAIL: historical assignment lost';end if;
 denied:=false;
 begin perform public.save_toolbox_meal_plan(u,plan_id,1,p,event_key,plan);
 exception when raise_exception then if sqlerrm<>'Meal plan changed; reload before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 perform public.save_toolbox_patrol(u,p,'Archived Test '||gen_random_uuid()::text,false);
 if not exists(select 1 from public.toolbox_meal_plans where id=plan_id) then raise exception 'FAIL: archive erased history';end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 if exists(select 1 from public.toolbox_meal_plans where id=plan_id) then raise exception 'FAIL: unauthorized read';end if;
 denied:=false;
 begin perform public.save_toolbox_meal_plan(u,plan_id,2,p,event_key,plan);
 exception when raise_exception then if sqlerrm not in ('Administrator access required','Meal plan edit access required') then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized write';end if;
end $$;
reset role;
rollback;
select 'PASS: patrol assignment, event plan, historical snapshot, version and admin isolation' as result;
