-- 092B: disposable unit, role, field separation, version and private worker tests.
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
declare u uuid:=current_setting('trip.test.unit')::uuid; mode text; r jsonb; id uuid; denied boolean; key text;
begin
 foreach mode in array array['admin','leader','spl','aspl','scout','parent','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('trip.test.'||mode),true);
  r:=public.get_toolbox_trip_access(u);
  if (r->>'allowed')::boolean is distinct from (mode in ('admin','leader','spl','aspl')) or (r->>'staff')::boolean is distinct from (mode in ('admin','leader')) then raise exception 'FAIL: trip role %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
 r:=public.save_toolbox_trip_plan(u,null,0,'Fictional Trip',date '2026-12-10',date '2026-12-11','planning','{"destination":"Camp","adult_count":"2","scout_count":"10"}','{"trip_leader_phone":"Fictional private phone"}');
 id:=(r->>'id')::uuid;perform set_config('trip.test.plan',id::text,true);
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.spl'),true);
 r:=public.get_toolbox_trip_plan(u,id);
 if r->'adult_details'<>'null'::jsonb or r->'document_id'<>'null'::jsonb then raise exception 'FAIL: private fields';end if;
 r:=public.save_toolbox_trip_plan(u,id,1,'Fictional Trip',date '2026-12-10',date '2026-12-11','planning','{"destination":"Camp Updated"}',null);
 if (r->>'version')::int<>2 then raise exception 'FAIL: Scout edit';end if;
 denied:=false;begin perform public.save_toolbox_trip_plan(u,id,2,'Fictional Trip',date '2026-12-10',date '2026-12-11','ready','{}',null);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: Scout approval';end if;
 denied:=false;begin perform public.save_toolbox_trip_plan(u,id,2,'Fictional Trip',date '2026-12-10',date '2026-12-11','planning','{}','{"trip_leader_phone":"Changed"}');
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: Scout private write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
 r:=public.get_toolbox_trip_plan(u,id);
 if r->'adult_details'->>'trip_leader_phone'<>'Fictional private phone' then raise exception 'FAIL: adult data preservation';end if;
 denied:=false;begin perform public.save_toolbox_trip_plan(u,id,1,'Fictional Trip',date '2026-12-10',date '2026-12-11','planning','{}','{}');
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: stale version';end if;
 r:=public.save_toolbox_trip_drive_settings(u,0,'TemplateId123456','PrivateFolder123456',true,true);key:=r->>'connection_key';if key is null then raise exception 'FAIL: pairing';end if;
 perform set_config('trip.test.key',key,true);
 if public.get_toolbox_trip_drive_settings(u) ? 'connection_key' then raise exception 'FAIL: exposed key';end if;
end;
$$;
reset role;
update toolbox_private.trip_plans set updated_at=clock_timestamp()-interval '10 seconds' where id=current_setting('trip.test.plan')::uuid;
set local role anon;
do $$
declare j jsonb; denied boolean:=false; k text:=current_setting('trip.test.key');
begin
 begin perform public.claim_toolbox_trip_drive_job(repeat('0',64));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid pairing';end if;
 j:=public.claim_toolbox_trip_drive_job(k);
 if j->>'id' is distinct from current_setting('trip.test.plan') or j->'adult_details'->>'trip_leader_phone'<>'Fictional private phone' then raise exception 'FAIL: scoped job';end if;
 if not public.finish_toolbox_trip_drive_job(k,(j->>'id')::uuid,(j->>'lease_id')::uuid,(j->>'version')::int,'DocumentId123456',true) then raise exception 'FAIL: completion';end if;
 if public.claim_toolbox_trip_drive_job(k) is not null then raise exception 'FAIL: repeated job';end if;
end;
$$;
reset role;
rollback;
