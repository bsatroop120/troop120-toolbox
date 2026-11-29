-- 029B: Rollback-only regression for optional patrol meal-plan attending count.
-- Uses fictional records and the existing administrator account for authorization.
begin;
do $$
declare u uuid; actor uuid; patrol uuid; plan_id uuid;
  payload jsonb:=jsonb_build_object('roster_required',false,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Fictional pancakes','duties','{}'::jsonb)),'daily_duties',jsonb_build_array(jsonb_build_object('day','Saturday','duties','{}'::jsonb)),'shoppers',jsonb_build_array(null::text,null::text),'shopping','[]'::jsonb);
  event_key text:='attendance-test-'||gen_random_uuid()::text;
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into actor from public.user_roles ur
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
 where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
 if actor is null then raise exception 'Active administrator required for test';end if;
 insert into public.patrols(unit_id,name) values(u,'Fictional Attendance '||gen_random_uuid()) returning id into patrol;
 insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan)
 values(u,patrol,'Fictional Attendance',event_key,'Fictional Campout',now()+interval '1 day',now()+interval '2 days',payload) returning id into plan_id;
 perform set_config('attending.test',jsonb_build_object('u',u,'actor',actor,'patrol',patrol,'plan_id',plan_id,'event_key',event_key,'payload',payload)::text,true);
end;
$$;
set local role authenticated;
do $$
declare f jsonb:=current_setting('attending.test')::jsonb; u uuid:=(f->>'u')::uuid; patrol uuid:=(f->>'patrol')::uuid; plan_id uuid:=(f->>'plan_id')::uuid;
  actor uuid:=(f->>'actor')::uuid; event_key text:=f->>'event_key'; payload jsonb:=f->'payload'; result jsonb; value jsonb; denied boolean; v integer:=1;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 result:=public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload);v:=v+1;
 if (result->'plan') ? 'attending' then raise exception 'FAIL: legacy count invented';end if;
 result:=public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload||jsonb_build_object('attending',8));v:=v+1;
 if result->'plan'->'attending' is distinct from '8'::jsonb then raise exception 'FAIL: count save';end if;
 result:=public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload);v:=v+1;
 if result->'plan'->'attending' is distinct from '8'::jsonb then raise exception 'FAIL: older client erased count';end if;
 for value in select jsonb_array_elements('[-1,501,1.25,"8",true,{},[]]'::jsonb) loop
   denied:=false;
   begin perform public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload||jsonb_build_object('attending',value));
   exception when raise_exception then if sqlerrm<>'Invalid attending count' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: invalid count accepted: %',value;end if;
 end loop;
 result:=public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload||jsonb_build_object('attending',0));v:=v+1;
 if result->'plan'->'attending' is distinct from '0'::jsonb then raise exception 'FAIL: zero count';end if;
 result:=public.save_toolbox_meal_plan(u,plan_id,v,patrol,event_key,payload||jsonb_build_object('attending',null::integer));v:=v+1;
 if result->'plan'->'attending' is distinct from 'null'::jsonb then raise exception 'FAIL: explicit unknown count';end if;
 if result->'plan'->'meals' is distinct from payload->'meals' or result->'plan'->'daily_duties' is distinct from payload->'daily_duties' then raise exception 'FAIL: unrelated plan data changed';end if;
end;
$$;
reset role;
rollback;
select 'PASS: optional count, old-client preservation, numeric validation and unchanged plan data' as result;
