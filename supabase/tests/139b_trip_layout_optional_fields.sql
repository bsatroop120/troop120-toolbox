-- 139B: optional trip layout fields, permissions, restoration and required metadata.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('trip.test.unit',u::text,true);
 foreach mode in array array['admin','leader','spl','aspl','scout','parent','inactive','outsider'] loop
  a:=gen_random_uuid();insert into auth.users(id,email) values(a,a::text||'@example.invalid');insert into public.profiles(id,display_name) values(a,'Fictional Trip '||mode);
  perform set_config('trip.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Trip '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('spl','aspl','scout') then insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);end if;
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('trip.test.unit')::uuid; mode text; r jsonb; l jsonb:=$layout${"version":2,"sections":[{"id":"event-information","fields":[{"id":"general:$title","width":6,"row":1,"column":1},{"id":"general:$start","width":3,"row":1,"column":7},{"id":"general:$end","width":3,"row":1,"column":10},{"id":"general:$status","width":3,"row":2,"column":1},{"id":"general:event_type","width":3,"row":2,"column":4},{"id":"general:packing_list","width":6,"row":2,"column":7}]},{"id":"event-contacts","fields":[{"id":"adult:trip_leader","width":3,"row":1,"column":1},{"id":"adult:trip_leader_phone","width":3,"row":1,"column":4},{"id":"adult:second_adult","width":3,"row":1,"column":7},{"id":"adult:second_adult_phone","width":3,"row":1,"column":10},{"id":"adult:coordinator","width":3,"row":2,"column":1},{"id":"adult:coordinator_phone","width":3,"row":2,"column":4},{"id":"adult:emergency_contact","width":3,"row":2,"column":7},{"id":"adult:emergency_phone","width":3,"row":2,"column":10}]},{"id":"travel-plan","fields":[{"id":"general:departure_location","width":4,"row":1,"column":1},{"id":"general:pickup_location","width":4,"row":1,"column":5},{"id":"general:destination","width":4,"row":1,"column":9},{"id":"general:departure_time","width":4,"row":2,"column":1},{"id":"general:pickup_time","width":4,"row":2,"column":5},{"id":"general:address","width":4,"row":2,"column":9},{"id":"general:distance","width":2,"row":3,"column":1},{"id":"general:$maps","width":3,"row":3,"column":3}]},{"id":"trip-details","fields":[{"id":"general:details","width":12,"rows":2,"row":1,"column":1},{"id":"general:scout_count","width":2,"row":3,"column":1},{"id":"general:scout_fee","width":2,"row":3,"column":3},{"id":"general:food","width":2,"row":3,"column":5},{"id":"general:fuel","width":2,"row":3,"column":7},{"id":"general:rental","width":2,"row":3,"column":9},{"id":"general:other","width":2,"row":3,"column":11},{"id":"general:adult_count","width":2,"row":4,"column":1},{"id":"general:adult_fee","width":2,"row":4,"column":3},{"id":"general:travel_money","width":3,"row":4,"column":9},{"id":"general:permits","width":4,"rows":2,"row":5,"column":1},{"id":"general:hazards","width":6,"rows":2,"row":5,"column":7},{"id":"general:purpose","width":5,"rows":2,"row":7,"column":1},{"id":"general:$cost","width":12,"row":9,"column":1}]},{"id":"transportation","fields":[{"id":"adult:equipment","width":3,"row":1,"column":1},{"id":"adult:$vehicles","width":12,"row":2,"column":1}]},{"id":"administration","fields":[{"id":"adult:$task0","width":4,"row":1,"column":1},{"id":"adult:$task1","width":4,"row":1,"column":9},{"id":"adult:$task2","width":4,"row":2,"column":1},{"id":"adult:$task3","width":4,"row":2,"column":9},{"id":"adult:$task4","width":4,"row":3,"column":1},{"id":"adult:$task5","width":4,"row":3,"column":9},{"id":"adult:$task6","width":4,"row":4,"column":1},{"id":"adult:$task7","width":4,"row":4,"column":9}]},{"id":"safety","fields":[{"id":"adult:safety_coordinator","width":2,"row":1,"column":1},{"id":"adult:safety_phone","width":2,"row":1,"column":3},{"id":"adult:first_aid","width":3,"row":1,"column":5},{"id":"adult:medical_facility","width":3,"row":1,"column":8},{"id":"adult:nearest_town","width":2,"row":1,"column":11},{"id":"adult:police_phone","width":3,"row":2,"column":1},{"id":"adult:wfa","width":2,"row":2,"column":4},{"id":"adult:medical_address","width":3,"row":2,"column":8},{"id":"adult:medical_phone","width":2,"row":2,"column":11}]},{"id":"event-notes","fields":[{"id":"general:notes","width":12,"rows":3,"row":1,"column":1}]},{"id":"planned-itinerary","fields":[{"id":"general:itinerary","width":12,"rows":3,"row":1,"column":1}]},{"id":"weather-forecast","fields":[{"id":"general:forecast","width":12,"rows":3,"row":1,"column":1},{"id":"general:$weather","width":12,"row":3,"column":1}]}]}$layout$::jsonb; altered jsonb; denied boolean; v integer;
begin
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
 r:=public.get_toolbox_trip_layout(u);v:=(r->>'version')::integer;
 r:=public.save_toolbox_trip_layout(u,v,l);
 if r->'layout' is distinct from l or (r->>'version')::integer<>v+1 then raise exception 'FAIL: publish';end if;
 foreach mode in array array['leader','spl','aspl','scout','parent','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('trip.test.'||mode),true);
  denied:=false;begin r:=public.get_toolbox_trip_layout(u);exception when raise_exception then denied:=true;end;
  if denied is distinct from (mode not in ('leader','spl','aspl')) then raise exception 'FAIL: layout read %',mode;end if;
  if not denied and r->'layout' is distinct from l then raise exception 'FAIL: shared read';end if;
  denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,l);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: non-admin publish %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v,l);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: stale publish';end if;
 altered:=jsonb_set(l,'{sections,0,fields,1,column}','1'::jsonb);
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,altered);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: overlap';end if;
 altered:=jsonb_set(l,'{sections,0,fields,0,id}','"adult:trip_leader"'::jsonb);
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,altered);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: access separation';end if;
 altered:=l #- '{sections,0,fields,0}';
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,altered);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: missing field';end if;
 altered:=jsonb_set(l,'{sections,0,fields,0,width}','13'::jsonb);
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,altered);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: invalid width';end if;
 altered:=jsonb_set(l,'{sections,0,fields,0,value}','"private value"'::jsonb,true);
 denied:=false;begin perform public.save_toolbox_trip_layout(u,v+1,altered);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: extra field data';end if;
 if public.get_toolbox_trip_layout(u)->'layout' is distinct from l then raise exception 'FAIL: invalid publish changed layout';end if;
 altered:=l #- '{sections,0,fields,5}' #- '{sections,1,fields,0}' #- '{sections,8,fields,0}';
 r:=public.save_toolbox_trip_layout(u,v+1,altered);
 if r->'layout' is distinct from altered or (r->>'version')::integer<>v+2 then raise exception 'FAIL: optional omissions';end if;
 if public.get_toolbox_trip_layout(u)->'layout' is distinct from altered then raise exception 'FAIL: persisted omissions';end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.leader'),true);
 if public.get_toolbox_trip_layout(u)->'layout' is distinct from altered then raise exception 'FAIL: shared removed layout';end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
 r:=public.save_toolbox_trip_layout(u,v+2,l);
 if r->'layout' is distinct from l or (r->>'version')::integer<>v+3 then raise exception 'FAIL: restore fields';end if;
end;
$$;
reset role;
rollback;
