-- 095B: fictional patrol, Scout, parent, leader and admin; transaction rolled back.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p1 uuid;p2 uuid; child uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('meal_lock.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Lock Patrol A') returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Fictional Lock Patrol B') returning id into p2;
 perform set_config('meal_lock.p1',p1::text,true);perform set_config('meal_lock.p2',p2::text,true);
 foreach mode in array array['admin','scout','parent','leader','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Lock '||mode);
  perform set_config('meal_lock.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Lock '||mode,case when mode='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,mode);
  if mode='scout' then child:=m;insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,m);end if;
  if mode='parent' then insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,m,child,'parent');end if;
 end loop;
 insert into public.toolbox_band_events(unit_id,events,refreshed_at)
 values(u,jsonb_build_array(jsonb_build_object('title','Fictional Campout','event_url','fixture-lock-event','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days')),now())
 on conflict(unit_id) do update set events=excluded.events;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('meal_lock.unit')::uuid;p1 uuid:=current_setting('meal_lock.p1')::uuid;p2 uuid:=current_setting('meal_lock.p2')::uuid;
 a uuid:=gen_random_uuid();b uuid:=gen_random_uuid();c uuid:=gen_random_uuid(); d jsonb; plan_id uuid; denied boolean;
 payload jsonb:=jsonb_build_object('roster_required',true,'meals',jsonb_build_array(jsonb_build_object('id',gen_random_uuid()::text,'day','Saturday','kind','Breakfast','menu','Pancakes','duties','{}'::jsonb)),'daily_duties',jsonb_build_array(jsonb_build_object('day','Saturday','duties','{}'::jsonb)),'shoppers',jsonb_build_array(null::text,null::text),'shopping',jsonb_build_array(jsonb_build_object('item','Flour','quantity','1 bag','purchased',false)),'attending',6);
begin
 if has_table_privilege('authenticated','toolbox_private.meal_edit_locks','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.manage_toolbox_meal_lock(uuid,uuid,uuid,text)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.require_meal_edit_lease(uuid,uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: lock grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.scout'),true);
 d:=public.manage_toolbox_meal_lock(u,p1,a,'acquire');
 if not (d->>'mine')::boolean or (d->>'remaining_ms')::integer<=0 then raise exception 'FAIL: initial Scout lock';end if;
 d:=public.manage_toolbox_meal_lock(u,p1,c,'acquire');
 if (d->>'mine')::boolean or d->>'owner_name'<>'Fictional Lock scout' then raise exception 'FAIL: another tab took lock';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.parent'),true);
 d:=public.manage_toolbox_meal_lock(u,p1,b,'acquire');
 if (d->>'mine')::boolean or not (d->>'locked')::boolean or d->>'owner_name'<>'Fictional Lock scout' or d?'token'
 then raise exception 'FAIL: parent lock conflict or token leak';end if;
 perform public.manage_toolbox_meal_lock(u,p1,a,'release');
 d:=public.manage_toolbox_meal_lock(u,p1,b,'status');
 if not (d->>'locked')::boolean then raise exception 'FAIL: parent released another owner';end if;
 denied:=false;begin perform public.save_toolbox_locked_meal_plan(u,null,0,p1,'fixture-lock-event',payload,a);exception when raise_exception then if sqlerrm<>'Meal plan edit lock required or expired' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stolen token save';end if;
 denied:=false;begin perform public.save_toolbox_meal_plan(u,null,0,p1,'fixture-lock-event',payload);exception when raise_exception then if sqlerrm<>'Meal plan edit lock required or expired' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: old client bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.leader'),true);
 d:=public.manage_toolbox_meal_lock(u,p1,b,'status');
 if d->>'owner_name'<>'Fictional Lock scout' then raise exception 'FAIL: leader cannot view status';end if;
 denied:=false;begin perform public.manage_toolbox_meal_lock(u,p1,b,'acquire');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: read-only leader acquired lock';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.outsider'),true);
 denied:=false;begin perform public.manage_toolbox_meal_lock(u,p1,b,'status');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider viewed owner';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.admin'),true);
 d:=public.manage_toolbox_meal_lock(u,p2,b,'acquire');
 if not (d->>'mine')::boolean then raise exception 'FAIL: unrelated patrol blocked';end if;
 perform public.manage_toolbox_meal_lock(u,p2,b,'release');
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.scout'),true);
 d:=public.manage_toolbox_meal_lock(u,p1,a,'renew');
 if not (d->>'mine')::boolean then raise exception 'FAIL: renew';end if;
 denied:=false;begin perform public.save_toolbox_locked_meal_plan(u,null,0,p1,'fixture-lock-event','{}'::jsonb,a);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid save';end if;
 d:=public.manage_toolbox_meal_lock(u,p1,a,'status');
 if not (d->>'mine')::boolean then raise exception 'FAIL: failed save released lease';end if;
 d:=public.save_toolbox_locked_meal_plan(u,null,0,p1,'fixture-lock-event',payload,a);plan_id:=(d->>'id')::uuid;
 if d->'plan' is distinct from payload then raise exception 'FAIL: saved all sections';end if;
 d:=public.manage_toolbox_meal_lock(u,p1,a,'status');
 if (d->>'locked')::boolean then raise exception 'FAIL: save did not release';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.parent'),true);
 d:=public.manage_toolbox_meal_lock(u,p1,b,'acquire');
 if not (d->>'mine')::boolean then raise exception 'FAIL: parent could not acquire after save';end if;
 denied:=false;begin perform public.remove_toolbox_meal_plan(u,plan_id,p1,1);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: old client removed without token';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.scout'),true);
 denied:=false;begin perform public.save_toolbox_locked_meal_plan(u,plan_id,1,p1,'fixture-lock-event',payload,a);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: former editor saved';end if;
 perform set_config('meal_lock.plan',plan_id::text,true);
 perform set_config('meal_lock.a',a::text,true);perform set_config('meal_lock.b',b::text,true);
end;$$;
reset role;
-- Simulate an abandoned editor expiring without sleeping.
update toolbox_private.meal_edit_locks set expires_at=clock_timestamp()-interval '1 second'
where unit_id=current_setting('meal_lock.unit')::uuid and patrol_id=current_setting('meal_lock.p1')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('meal_lock.unit')::uuid;p uuid:=current_setting('meal_lock.p1')::uuid;
 a uuid:=current_setting('meal_lock.a')::uuid;b uuid:=current_setting('meal_lock.b')::uuid;
 plan_id uuid:=current_setting('meal_lock.plan')::uuid;d jsonb;denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.parent'),true);
 d:=public.manage_toolbox_meal_lock(u,p,b,'renew');
 if (d->>'mine')::boolean then raise exception 'FAIL: expired lock renewed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.scout'),true);
 d:=public.manage_toolbox_meal_lock(u,p,a,'acquire');
 if not (d->>'mine')::boolean then raise exception 'FAIL: expired lock not reclaimed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.parent'),true);
 perform public.manage_toolbox_meal_lock(u,p,b,'release');
 perform set_config('request.jwt.claim.sub',current_setting('meal_lock.scout'),true);
 d:=public.manage_toolbox_meal_lock(u,p,a,'status');
 if not (d->>'mine')::boolean then raise exception 'FAIL: expired owner released new lock';end if;
 if not public.remove_toolbox_locked_meal_plan(u,plan_id,p,1,a) then raise exception 'FAIL: valid removal';end if;
 d:=public.manage_toolbox_meal_lock(u,p,a,'status');
 if (d->>'locked')::boolean then raise exception 'FAIL: removal did not release';end if;
end;$$;
reset role;
rollback;
