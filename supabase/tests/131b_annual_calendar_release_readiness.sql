-- 131B: annual readiness is actor-bound, membership-scoped, read-only.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('release_test.unit',u::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Annual '||role_code_value);
  perform set_config('release_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Annual '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('release_test.unit')::uuid; a uuid:=current_setting('release_test.admin')::uuid; s uuid:=current_setting('release_test.scout')::uuid;
begin
 if has_function_privilege('anon','public.get_toolbox_annual_calendar_release_readiness(uuid,uuid)','EXECUTE') or has_function_privilege('service_role','public.get_toolbox_annual_calendar_release_readiness(uuid,uuid)','EXECUTE') then raise exception 'FAIL: unexpected readiness grant';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if public.get_toolbox_annual_calendar_release_readiness(u,a) is distinct from true then raise exception 'FAIL: active admin readiness';end if;
 if public.get_toolbox_annual_calendar_release_readiness(u,s) is distinct from false then raise exception 'FAIL: mismatched actor';end if;
 if public.get_toolbox_annual_calendar_release_readiness(gen_random_uuid(),a) is distinct from false then raise exception 'FAIL: unrelated unit';end if;
 if public.get_toolbox_annual_calendar_release_readiness(u,null) is distinct from false then raise exception 'FAIL: missing actor';end if;
 perform set_config('request.jwt.claim.sub',s::text,true);
 if public.get_toolbox_annual_calendar_release_readiness(u,s) is distinct from true then raise exception 'FAIL: active scout readiness';end if;
 perform set_config('request.jwt.claim.sub',current_setting('release_test.outsider'),true);
 if public.get_toolbox_annual_calendar_release_readiness(u,auth.uid()) is distinct from false then raise exception 'FAIL: outsider readiness';end if;
end;$$;
reset role;
update public.members m set active=false from public.member_accounts ma where ma.member_id=m.id and ma.profile_id=current_setting('release_test.scout')::uuid;
set local role authenticated;
do $$
begin
 perform set_config('request.jwt.claim.sub',current_setting('release_test.scout'),true);
 if public.get_toolbox_annual_calendar_release_readiness(current_setting('release_test.unit')::uuid,auth.uid()) is distinct from false then raise exception 'FAIL: inactive member readiness';end if;
end;$$;
reset role;
rollback;
