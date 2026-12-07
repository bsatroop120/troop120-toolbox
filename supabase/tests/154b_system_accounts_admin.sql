-- Fictional accounts only. Disposable reference database, rollback.
begin;
do $$
declare u uuid; other_u uuid; p uuid; m uuid; k text; target uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from toolbox_private.permanent_administrator where unit_id=u) then
  raise exception 'Use isolated reference database only';
 end if;
 insert into public.units(name,slug) values('Fictional other unit','fictional-system-account-admin-other') returning id into other_u;
 perform set_config('sysadmin_test.unit',u::text,true);
 perform set_config('sysadmin_test.other',other_u::text,true);
 foreach k in array array['site','system','delegated','leader','parent','scout','unverified','inactive','other','outsider'] loop
  p:=gen_random_uuid();target:=case when k='other' then other_u else u end;
  insert into auth.users(id,email,email_confirmed_at) values(p,p::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(p,'Fictional system accounts test');
  perform set_config('sysadmin_test.'||k,p::text,true);
  if k='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
  values(target,'Fictional system accounts test',case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(p,target,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(p,target,
   case when k in ('site','system','unverified','inactive','other') then 'admin' when k='delegated' then 'unit_admin' else k end);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sysadmin_test.unit')::uuid; data jsonb; k text; denied boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_system_accounts(uuid)','EXECUTE')
  or has_function_privilege('service_role','public.get_toolbox_system_accounts(uuid)','EXECUTE')
 then raise exception 'FAIL: unexpected grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sysadmin_test.site'),true);
 data:=public.get_toolbox_system_accounts(u);
 if data is distinct from jsonb_build_object('state','unbound','account',null) then raise exception 'FAIL: unbound response';end if;
 foreach k in array array['delegated','leader','parent','scout','unverified','inactive','other','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sysadmin_test.'||k),true);
  denied:=false;
  begin perform public.get_toolbox_system_accounts(u);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized metadata read %',k;end if;
 end loop;
end;$$;
reset role;
insert into toolbox_private.permanent_administrator(unit_id,profile_id) values(current_setting('sysadmin_test.unit')::uuid,current_setting('sysadmin_test.system')::uuid);
update auth.users set email='fictional-renamed-system@example.invalid' where id=current_setting('sysadmin_test.system')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('sysadmin_test.unit')::uuid; data jsonb; k text; denied boolean;
begin
 foreach k in array array['site','system'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sysadmin_test.'||k),true);
  data:=public.get_toolbox_system_accounts(u);
  if data is distinct from jsonb_build_object('state','bound','account',jsonb_build_object(
   'email','fictional-renamed-system@example.invalid','role','admin','active',true,'protected',true,'participation_excluded',true))
  then raise exception 'FAIL: protected identity metadata %',k;end if;
 end loop;
 foreach k in array array['delegated','leader','parent','scout','unverified','inactive','other','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sysadmin_test.'||k),true);
  denied:=false;
  begin perform public.get_toolbox_system_accounts(u);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: bound identity disclosed to %',k;end if;
 end loop;
end;$$;
reset role;
update auth.users set email_confirmed_at=null where id=current_setting('sysadmin_test.system')::uuid;
set local role authenticated;
do $$
declare data jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('sysadmin_test.site'),true);
 data:=public.get_toolbox_system_accounts(current_setting('sysadmin_test.unit')::uuid);
 if data->'account'->>'active' is distinct from 'false' or data->'account'->>'protected' is distinct from 'true'
 then raise exception 'FAIL: degraded state displayed as active or unprotected';end if;
end;$$;
reset role;
rollback;
