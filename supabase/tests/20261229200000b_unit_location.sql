-- Disposable fixture regression: location, permissions and unit isolation.
begin;
do $$
declare u uuid; v uuid; a uuid; m uuid; mode text; target uuid;
begin
 if not exists(select 1 from toolbox_private.unit_locations l join public.units u on u.id=l.unit_id
  where u.slug='troop-120' and l.city='Seneca' and l.state='SC') then raise exception 'FAIL: seed';end if;
 if exists(select 1 from toolbox_private.unit_locations l join public.units u on u.id=l.unit_id where u.slug<>'troop-120')
 then raise exception 'FAIL: seed isolation';end if;
 insert into public.units(name,slug) values('Troop 701','location-test-a') returning id into u;
 insert into public.units(name,slug) values('Troop 702','location-test-b') returning id into v;
 perform set_config('location.test.a',u::text,true);perform set_config('location.test.b',v::text,true);
 foreach mode in array array['admin_a','parent_a','admin_b','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Location Fixture '||mode);
  perform set_config('location.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  target:=case when mode='admin_b' then v else u end;
  insert into public.members(unit_id,display_name,member_type,active)
   values(target,'Location Fixture '||mode,'adult',true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,target,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,target,case when mode='parent_a' then 'parent' else 'unit_admin' end);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('location.test.a')::uuid; v uuid:=current_setting('location.test.b')::uuid;
 r jsonb; mode text; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.unit_locations','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_unit_location(uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_unit_location(uuid,integer,text,text)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('location.test.admin_a'),true);
 r:=public.get_toolbox_unit_location(u);
 if r is distinct from '{"unit_name":"Troop 701","city":null,"state":null,"version":0}'::jsonb then raise exception 'FAIL: missing location';end if;
 r:=public.save_toolbox_unit_location(u,0,' Raleigh ','NC');
 if r is distinct from '{"unit_name":"Troop 701","city":"Raleigh","state":"NC","version":1}'::jsonb
 or public.get_toolbox_unit_location(u) is distinct from r then raise exception 'FAIL: save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('location.test.parent_a'),true);
 if public.get_toolbox_unit_location(u) is distinct from r then raise exception 'FAIL: member read';end if;
 foreach mode in array array['parent_a','admin_b','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('location.test.'||mode),true);
  denied:=false;begin perform public.save_toolbox_unit_location(u,1,'Other','SC');
  exception when raise_exception then if sqlerrm<>'Unit administration permission required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save %',mode;end if;
  if mode<>'parent_a' then
   denied:=false;begin perform public.get_toolbox_unit_location(u);
   exception when raise_exception then if sqlerrm<>'Unit membership required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: cross-unit read %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('location.test.admin_b'),true);
 if public.get_toolbox_unit_location(v) is distinct from '{"unit_name":"Troop 702","city":null,"state":null,"version":0}'::jsonb then raise exception 'FAIL: independent unit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('location.test.admin_a'),true);
 denied:=false;begin perform public.save_toolbox_unit_location(u,1,'Raleigh','ZZ');
 exception when raise_exception then if sqlerrm<>'Enter a valid city and state or clear both' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid state';end if;
 denied:=false;begin perform public.save_toolbox_unit_location(u,0,'Raleigh','NC');
 exception when raise_exception then if sqlerrm<>'Location changed; reload before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 r:=public.save_toolbox_unit_location(u,1,null,null);
 if r is distinct from '{"unit_name":"Troop 701","city":null,"state":null,"version":2}'::jsonb then raise exception 'FAIL: clear';end if;
end;$$;
rollback;
