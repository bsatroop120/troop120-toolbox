-- Fictional data only; rollback. Run only in disposable PostgreSQL.
begin;
do $$
declare
 u uuid; other_u uuid; a uuid; m uuid; k text;
begin
 insert into public.units(name,slug) values('Fictional Role Unit','fictional-role-unit') returning id into u;
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-role-other') returning id into other_u;
 perform set_config('role_test.unit',u::text,true);
 perform set_config('role_test.other',other_u::text,true);
 foreach k in array array['site','second_site','candidate','leader','parent','scout','inactive','unverified','other_site'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',
   case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional '||k);
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when k='other_site' then other_u else u end,'Fictional '||k,
    case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id)
   values(a,case when k='other_site' then other_u else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,case when k='other_site' then other_u else u end,
    case when k in ('site','second_site','other_site') then 'admin' when k='parent' then 'parent'
     when k='scout' then 'scout' else 'leader' end);
  perform set_config('role_test.'||k,a::text,true);
  perform set_config('role_test.member_'||k,m::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('role_test.unit')::uuid; other_u uuid:=current_setting('role_test.other')::uuid;
 candidate uuid:=current_setting('role_test.member_candidate')::uuid; k text; denied boolean;
begin
 if has_function_privilege('anon','public.set_toolbox_unit_admin_role(uuid,uuid,boolean)','EXECUTE')
  or has_table_privilege('authenticated','public.user_roles','INSERT')
  or has_function_privilege('authenticated','toolbox_private.has_site_admin_access(uuid)','EXECUTE') then
  raise exception 'FAIL: direct role or private helper access';
 end if;
 perform set_config('request.jwt.claim.sub',current_setting('role_test.site'),true);
 perform public.set_toolbox_unit_admin_role(u,candidate,true);
 -- Idempotence and additive adult leader role retention.
 perform public.set_toolbox_unit_admin_role(u,candidate,true);
 foreach k in array array['second_site','scout','inactive','unverified','other_site'] loop
  denied:=false;
  begin
   perform public.set_toolbox_unit_admin_role(u,current_setting('role_test.member_'||k)::uuid,true);
  exception when others then denied:=true;end;
  if not denied then raise exception 'FAIL: invalid target %',k;end if;
 end loop;
 foreach k in array array['candidate','leader','parent','scout','inactive','unverified','other_site'] loop
  perform set_config('request.jwt.claim.sub',current_setting('role_test.'||k),true);
  denied:=false;
  begin perform public.set_toolbox_unit_admin_role(u,current_setting('role_test.member_leader')::uuid,true);
  exception when others then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized grant by %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('role_test.candidate'),true);
 denied:=false;
 begin perform public.grant_toolbox_administrator(u,current_setting('role_test.member_leader')::uuid);
 exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy Site Admin elevation';end if;
 denied:=false;
 begin perform public.get_toolbox_admin_role_protection(u);
 exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: legacy Site Admin protection endpoint';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('role_test.unit')::uuid; other_u uuid:=current_setting('role_test.other')::uuid;
 a uuid:=current_setting('role_test.candidate')::uuid;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not toolbox_private.has_unit_admin_access(u)
  or toolbox_private.has_site_admin_access(u)
  or toolbox_private.has_unit_admin_access(other_u)
  or toolbox_private.has_staff_access(u,true) then raise exception 'FAIL: admin scope or legacy privilege separation';end if;
 if not exists(select 1 from public.user_roles where profile_id=a and unit_id=u and role_code='leader')
  or (select count(*) from public.audit_logs where unit_id=u and action='role.granted.unit_admin')<>1
 then raise exception 'FAIL: existing role or audit idempotence';end if;
 perform set_config('request.jwt.claim.sub','',true);
 update public.members set active=false where id=current_setting('role_test.member_candidate')::uuid;
 perform set_config('request.jwt.claim.sub',a::text,true);
 if toolbox_private.has_unit_admin_access(u) then raise exception 'FAIL: inactive account';end if;
 perform set_config('request.jwt.claim.sub','',true);
 update public.members set active=true where id=current_setting('role_test.member_candidate')::uuid;
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('role_test.site'),true);
select public.set_toolbox_unit_admin_role(current_setting('role_test.unit')::uuid,current_setting('role_test.member_candidate')::uuid,false);
reset role;
do $$
declare u uuid:=current_setting('role_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('role_test.candidate'),true);
 if toolbox_private.has_unit_admin_access(u)
  or (select count(*) from public.audit_logs where unit_id=u and action='role.revoked.unit_admin')<>1
 then raise exception 'FAIL: revocation or audit';end if;
end;$$;


set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('role_test.site'),true);
select public.set_toolbox_unit_admin_role(current_setting('role_test.unit')::uuid,current_setting('role_test.member_candidate')::uuid,true);
do $$
declare u uuid:=current_setting('role_test.unit')::uuid; other_u uuid:=current_setting('role_test.other')::uuid;
 denied boolean; data jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('role_test.candidate'),true);
 data:=public.get_toolbox_unit_admin_permissions(u);
 if data->>'site_admin'<>'false' or data->>'can_edit'<>'false' or data->'permissions'->>'patrols'<>'true' then raise exception 'FAIL: role metadata';end if;
 perform public.create_toolbox_member(u,'Fictional new roster member','adult');
 if not exists(select 1 from public.members where unit_id=u and display_name='Fictional new roster member') then raise exception 'FAIL: unit member creation';end if;
 perform public.save_toolbox_patrol(u,null,'Fictional New Patrol',true);
 if not exists(select 1 from public.patrols where unit_id=u and name='Fictional New Patrol') then raise exception 'FAIL: unit patrol creation';end if;
 denied:=false;begin perform public.update_toolbox_member_name(u,current_setting('role_test.member_site')::uuid,'Not allowed');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: Site Admin name change';end if;
 denied:=false;begin perform public.set_toolbox_member_active(u,current_setting('role_test.member_site')::uuid,false);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: Site Admin deactivation';end if;
 denied:=false;begin perform public.update_toolbox_member_name(u,current_setting('role_test.member_candidate')::uuid,'Not allowed');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: self change';end if;
 denied:=false;begin perform public.set_toolbox_unit_admin_permission(u,'patrols',true,false);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: Unit Admin permission editing';end if;
 denied:=false;begin perform public.create_toolbox_member(other_u,'Not allowed','adult');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit member create';end if;
 perform set_config('request.jwt.claim.sub',current_setting('role_test.site'),true);
 perform public.set_toolbox_unit_admin_permission(u,'patrols',true,false);
 denied:=false;begin perform public.set_toolbox_unit_admin_permission(u,'members',true,false);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: mandatory member administration toggle';end if;
 perform set_config('request.jwt.claim.sub',current_setting('role_test.candidate'),true);
 denied:=false;begin perform public.save_toolbox_patrol(u,null,'Forbidden Patrol',true);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: disabled capability';end if;
 perform set_config('request.jwt.claim.sub',current_setting('role_test.site'),true);
 perform public.set_toolbox_unit_admin_permission(u,'patrols',false,true);
 perform set_config('request.jwt.claim.sub',current_setting('role_test.candidate'),true);
 perform public.save_toolbox_patrol(u,null,'Fictional Reenabled Patrol',true);
end;$$;
reset role;
rollback;
