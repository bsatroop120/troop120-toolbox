-- 097B: fictional trip deletion role, version, sync and audit regression tests.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('trip.delete.test.unit',u::text,true);
 foreach mode in array array['admin','leader','spl','aspl','scout','parent','inactive','outsider'] loop
  a:=gen_random_uuid();insert into auth.users(id,email) values(a,a::text||'@example.invalid');insert into public.profiles(id,display_name) values(a,'Fictional Trip '||mode);
  perform set_config('trip.delete.test.'||mode,a::text,true);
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
declare u uuid:=current_setting('trip.delete.test.unit')::uuid; mode text; r jsonb; id uuid; denied boolean;
begin
 if has_function_privilege('anon','public.delete_toolbox_trip_plan(uuid,uuid,integer)','EXECUTE') then raise exception 'FAIL: anonymous delete grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip.delete.test.admin'),true);
 r:=public.save_toolbox_trip_plan(u,null,0,'Fictional Delete Target',date '2026-12-10',date '2026-12-11','draft','{}','{}');
 id:=(r->>'id')::uuid;perform set_config('trip.delete.test.plan',id::text,true);
 foreach mode in array array['leader','spl','aspl','scout','parent','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('trip.delete.test.'||mode),true);
  denied:=false;begin perform public.delete_toolbox_trip_plan(u,id,1);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized delete %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('trip.delete.test.admin'),true);
 denied:=false;begin perform public.delete_toolbox_trip_plan(gen_random_uuid(),id,1);
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: other unit';end if;
 denied:=false;begin perform public.delete_toolbox_trip_plan(u,id,0);
 exception when raise_exception then if sqlerrm<>'Trip plan changed; refresh before deleting' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 if public.get_toolbox_trip_plan(u,id)->>'title'<>'Fictional Delete Target' then raise exception 'FAIL: target changed';end if;
end;
$$;
reset role;
update toolbox_private.trip_plans set lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '5 minutes',lease_version=1,doc_id='FictionalDeleteDoc123456' where id=current_setting('trip.delete.test.plan')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('trip.delete.test.unit')::uuid;id uuid:=current_setting('trip.delete.test.plan')::uuid;denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('trip.delete.test.admin'),true);
 begin perform public.delete_toolbox_trip_plan(u,id,1);
 exception when raise_exception then if sqlerrm<>'Trip plan is synchronizing; retry later' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: active synchronization';end if;
end;
$$;
reset role;
update toolbox_private.trip_plans set lease_until=clock_timestamp()-interval '1 second' where id=current_setting('trip.delete.test.plan')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('trip.delete.test.unit')::uuid;id uuid:=current_setting('trip.delete.test.plan')::uuid;denied boolean:=false; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('trip.delete.test.admin'),true);
 if not public.delete_toolbox_trip_plan(u,id,1) then raise exception 'FAIL: delete';end if;
 r:=public.list_toolbox_trip_plans(u);
 if exists(select 1 from jsonb_array_elements(r) item where item->>'id'=id::text) then raise exception 'FAIL: deleted trip listed';end if;
 begin perform public.get_toolbox_trip_plan(u,id);
 exception when raise_exception then if sqlerrm<>'Trip plan unavailable' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: deleted trip accessible';end if;
end;
$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.trip_plans where id=current_setting('trip.delete.test.plan')::uuid) then raise exception 'FAIL: row remains';end if;
 if not exists(select 1 from public.audit_logs where entity_id=current_setting('trip.delete.test.plan')::uuid and actor_profile_id=current_setting('trip.delete.test.admin')::uuid and action='trip_plan.deleted') then raise exception 'FAIL: missing deletion audit';end if;
end;
$$;
rollback;
