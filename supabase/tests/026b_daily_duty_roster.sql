-- 026B: Rollback-only daily duty validation and legacy conversion.
-- Run in the development database after migration 026. No real data.
begin;
do $$
declare u uuid; actor uuid; p uuid; other_patrol uuid; scout uuid; peer uuid; outsider uuid; plan_id uuid;
 event_key text:='daily-test-'||gen_random_uuid()::text; legacy_key text:='legacy-daily-test-'||gen_random_uuid()::text;
 legacy jsonb; clean jsonb; meal_id uuid:=gen_random_uuid(); meal_id2 uuid:=gen_random_uuid();
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into actor from public.user_roles ur
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members mm on mm.unit_id=ma.unit_id and mm.id=ma.member_id
 where ur.unit_id=u and ur.role_code='admin' and mm.active and mm.member_type='adult' limit 1;
 if actor is null then raise exception 'Active test administrator required';end if;
 insert into public.patrols(unit_id,name) values(u,'Daily Test Patrol '||gen_random_uuid()) returning id into p;
 insert into public.patrols(unit_id,name) values(u,'Daily Test Other '||gen_random_uuid()) returning id into other_patrol;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Daily Scout','youth') returning id into scout;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Daily Peer','youth') returning id into peer;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Other Patrol Scout','youth') returning id into outsider;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,scout),(u,p,peer),(u,other_patrol,outsider);
 insert into public.toolbox_band_events(unit_id,events,refreshed_at)
 values(u,jsonb_build_array(jsonb_build_object('title','Fictional Daily Event','event_url',event_key,'starts_at',now()+interval '1 day','ends_at',now()+interval '3 days')),now())
 on conflict(unit_id) do update set events=excluded.events;
 clean:=jsonb_build_object('roster_required',true,'meals',jsonb_build_array(
 jsonb_build_object('id',meal_id::text,'day','Saturday','kind','Breakfast','menu','Pancakes','duties',jsonb_build_object('head-cook',scout::text)),
 jsonb_build_object('id',meal_id2::text,'day','Saturday','kind','Lunch','menu','Sandwiches','duties','{}'::jsonb)
 ),'daily_duties',jsonb_build_array(jsonb_build_object('day','Saturday','duties',jsonb_build_object('fire-water',scout::text,'site-cleanup',peer::text))), 'shoppers',jsonb_build_array(null::text,null::text),'shopping','[]'::jsonb);
 legacy:=jsonb_set(jsonb_set(clean-'daily_duties','{meals,0,duties,fire-water}',to_jsonb(scout::text)),'{meals,1,duties,fire-water}',to_jsonb(peer::text));
 insert into public.toolbox_meal_plans(unit_id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,plan,duty_names)
 values(u,p,'Fictional Legacy Patrol',legacy_key,'Fictional Legacy Event',now()-interval '8 days',now()-interval '6 days',legacy,jsonb_build_object(scout::text,'Fictional Daily Scout',peer::text,'Fictional Daily Peer'))
 returning id into plan_id;
 perform set_config('daily.test',jsonb_build_object('u',u,'actor',actor,'patrol',p,'other_patrol',other_patrol,'scout',scout,'peer',peer,'outsider',outsider,'event',event_key,'legacy_event',legacy_key,'legacy_id',plan_id,'clean',clean,'legacy',legacy)::text,true);
end $$;
set local role authenticated;
do $$
declare f jsonb:=current_setting('daily.test')::jsonb; u uuid:=(f->>'u')::uuid; p uuid:=(f->>'patrol')::uuid; scout uuid:=(f->>'scout')::uuid;
 actor uuid:=(f->>'actor')::uuid; peer uuid:=(f->>'peer')::uuid; outsider uuid:=(f->>'outsider')::uuid;
 legacy_id uuid:=(f->>'legacy_id')::uuid; event_key text:=f->>'event'; clean jsonb:=f->'clean'; legacy jsonb:=f->'legacy';
 saved jsonb; plan_id uuid; payload jsonb; bad jsonb; i integer; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 saved:=public.save_toolbox_meal_plan(u,null,0,p,event_key,clean);
 plan_id:=(saved->>'id')::uuid;
 if saved->'plan' is distinct from clean or saved->'duty_names'->>peer::text is distinct from 'Fictional Daily Peer' then raise exception 'FAIL: daily assignments or names not saved';end if;
 for i in 1..5 loop
   case i
     when 1 then bad:=jsonb_set(clean,'{daily_duties}',(clean->'daily_duties')||jsonb_build_array(jsonb_build_object('day',' saturday ','duties','{}'::jsonb)));
     when 2 then bad:=jsonb_set(clean,'{daily_duties,0,duties,fire-water}',to_jsonb(outsider::text));
     when 3 then bad:=jsonb_set(clean,'{meals,0,duties,fire-water}',to_jsonb(scout::text));
     when 4 then bad:=jsonb_set(clean,'{daily_duties,0,duties,head-cook}',to_jsonb(scout::text));
     when 5 then bad:=clean-'daily_duties';
   end case;
   denied:=false;
   begin perform public.save_toolbox_meal_plan(u,plan_id,1,p,event_key,bad);
   exception when raise_exception then
     if sqlerrm not in ('Duplicate daily duty day','Select a Scout assigned to this patrol','Invalid duty','Invalid daily duty','Reload the Toolbox to use daily duties') then raise;end if;
     denied:=true;
   end;
   if not denied then raise exception 'FAIL: invalid daily payload %',i;end if;
 end loop;
 -- Transfer the peer to another patrol. The historical daily selection
 -- survives only for the same duty/day, never as a new assignment.
 perform public.assign_toolbox_patrol(u,peer,(f->>'other_patrol')::uuid);
 saved:=public.save_toolbox_meal_plan(u,plan_id,1,p,event_key,clean);
 if saved->'duty_names'->>peer::text is distinct from 'Fictional Daily Peer' then raise exception 'FAIL: historical daily assignment';end if;
 -- Legacy data has two different Fire & Water assignees. A stale client
 -- cannot delete them by sending an old payload without daily_duties.
 if (select plan from public.toolbox_meal_plans where id=legacy_id) is distinct from legacy then raise exception 'FAIL: legacy data changed';end if;
 denied:=false;
 begin perform public.save_toolbox_meal_plan(u,legacy_id,1,p,f->>'legacy_event',clean-'daily_duties');
 exception when raise_exception then if sqlerrm<>'Reload the Toolbox to use daily duties' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cached client overwrote legacy assignments';end if;
 -- Choose one of the previously assigned Scouts (now transferred).
 payload:=jsonb_set(clean,'{daily_duties}',jsonb_build_array(jsonb_build_object('day','Saturday','duties',jsonb_build_object('fire-water',peer::text))));
 saved:=public.save_toolbox_meal_plan(u,legacy_id,1,p,f->>'legacy_event',payload);
 if saved->'plan'->'daily_duties'->0->'duties'->>'fire-water' is distinct from peer::text or saved->'duty_names'->>peer::text is distinct from 'Fictional Daily Peer' then raise exception 'FAIL: legacy conversion';end if;
end $$;
reset role;
rollback;
select 'PASS: daily duty validation, historical assignment and legacy conversion' as result;
