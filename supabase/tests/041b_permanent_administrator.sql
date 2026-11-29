-- 041B: fictional accounts only. Test the pinned identity and demotion safeguards.
begin;
do $$
declare u uuid; a uuid; m uuid; child uuid; mode text; other_u uuid; target_unit uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-permanent-admin-other') returning id into other_u;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Child','youth') returning id into child;
 foreach mode in array array['permanent','admin','ordinary','leader','parent','outsider','inactive','youth','other_unit','candidate'] loop
   a:=gen_random_uuid();m:=null;
   target_unit:=case when mode='other_unit' then other_u else u end;
   insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
   insert into public.profiles(id,display_name) values(a,'Fictional Role Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(target_unit,'Fictional Role Member',case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive')
       returning id into m;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(a,target_unit,m);
     if mode in ('permanent','admin','ordinary','inactive','other_unit','leader','parent') then
       insert into public.user_roles(profile_id,unit_id,role_code)
       values(a,target_unit,case when mode in ('leader','parent') then mode else 'admin' end);
     end if;
     if mode='ordinary' then insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,m,child,'parent');end if;
   end if;
   perform set_config('permanent_test.profile_'||mode,a::text,true);
   perform set_config('permanent_test.member_'||mode,coalesce(m::text,''),true);
 end loop;
 perform set_config('permanent_test.unit',u::text,true);
 perform set_config('permanent_test.other_unit',other_u::text,true);
 -- Reference environment has no real designated email; must not pin an arbitrary admin.
 if toolbox_private.bind_permanent_administrator(u) is not null then raise exception 'FAIL: matched a fictional address';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('permanent_test.unit')::uuid;
 target uuid:=current_setting('permanent_test.member_ordinary')::uuid;
 mode text; denied boolean; state jsonb;
begin
 if has_table_privilege('authenticated','toolbox_private.permanent_administrator','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.manage_toolbox_administrator_role(uuid,uuid,text,boolean)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_admin_role_protection(uuid)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.bind_permanent_administrator(uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.user_roles','INSERT,UPDATE,DELETE')
 then raise exception 'FAIL: grants';end if;
 foreach mode in array array['leader','parent','outsider','inactive','youth','other_unit','candidate'] loop
   perform set_config('request.jwt.claim.sub',current_setting('permanent_test.profile_'||mode),true);
   denied:=false;
   begin perform public.manage_toolbox_administrator_role(u,target,'admin',false);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized role management %',mode;end if;
   denied:=false;
   begin perform public.get_toolbox_admin_role_protection(u);
   exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: protection metadata leaked %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('permanent_test.profile_admin'),true);
 state:=public.get_toolbox_admin_role_protection(u);
 if state->>'permanent_profile_id' is not null or (state->>'ready')::boolean then raise exception 'FAIL: unbound protection state';end if;
 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,target,'admin',false);
 exception when raise_exception then
  if sqlerrm<>'Permanent administrator is not ready; administrator removal is disabled' then raise;end if;
  denied:=true;
 end;
 if not denied then raise exception 'FAIL: demotion before permanent binding';end if;
end;
$$;
reset role;

-- Bind a synthetic profile directly to exercise the stable-ID protection.
-- No real account ID/email is present in the disposable test.
insert into toolbox_private.permanent_administrator(unit_id,profile_id)
values(current_setting('permanent_test.unit')::uuid,current_setting('permanent_test.profile_permanent')::uuid);
update auth.users set email='fictional-renamed@example.invalid'
where id=current_setting('permanent_test.profile_permanent')::uuid;
do $$
declare u uuid:=current_setting('permanent_test.unit')::uuid;
begin
 if toolbox_private.bind_permanent_administrator(u) is distinct from current_setting('permanent_test.profile_permanent')::uuid
 or not toolbox_private.permanent_administrator_ready(u) then raise exception 'FAIL: stable binding after email change';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('permanent_test.unit')::uuid;
 target uuid:=current_setting('permanent_test.member_ordinary')::uuid;
 tprofile uuid:=current_setting('permanent_test.profile_ordinary')::uuid;
 protected uuid:=current_setting('permanent_test.member_permanent')::uuid;
 protected_profile uuid:=current_setting('permanent_test.profile_permanent')::uuid;
 actor uuid:=current_setting('permanent_test.profile_admin')::uuid;
 denied boolean; mode text; state jsonb;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 state:=public.get_toolbox_admin_role_protection(u);
 if state->>'permanent_profile_id' is distinct from protected_profile::text or not (state->>'ready')::boolean then raise exception 'FAIL: bound protection state';end if;

 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,protected,'admin',false);
 exception when raise_exception then if sqlerrm<>'Permanent administrator role is protected' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: permanent demotion';end if;
 denied:=false;
 begin perform public.set_toolbox_member_active(u,protected,false);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: permanent deactivation';end if;
 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,current_setting('permanent_test.member_admin')::uuid,'admin',false);
 exception when raise_exception then if sqlerrm<>'Cannot change your own administrator roles' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: self demotion';end if;
 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,current_setting('permanent_test.member_other_unit')::uuid,'admin',false);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit target';end if;
 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,target,'scout',true);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Scout gate';end if;
 denied:=false;
 begin perform public.manage_toolbox_administrator_role(u,protected,'parent',true);
 exception when raise_exception then if sqlerrm<>'Verified family relationship required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: parent eligibility';end if;

 perform public.manage_toolbox_administrator_role(u,target,'leader',true);
 perform public.manage_toolbox_administrator_role(u,target,'parent',true);
 perform public.manage_toolbox_administrator_role(u,target,'leader',false);
 perform public.manage_toolbox_administrator_role(u,target,'leader',true);
 -- A non-permanent Admin can manage non-admin roles on the permanent account.
 perform public.manage_toolbox_administrator_role(u,protected,'leader',true);
 perform public.manage_toolbox_administrator_role(u,protected,'leader',false);
 perform public.manage_toolbox_administrator_role(u,target,'admin',false);
 if exists(select 1 from public.user_roles where unit_id=u and profile_id=tprofile and role_code='admin')
 or (select count(*) from public.user_roles where unit_id=u and profile_id=tprofile and role_code in ('leader','parent'))<>2
 or not exists(select 1 from public.members where unit_id=u and id=target and active)
 then raise exception 'FAIL: demotion preserves other roles and membership';end if;
 if not exists(select 1 from public.audit_logs where unit_id=u and actor_profile_id=actor and entity_id=target and action='role.revoked.admin') then raise exception 'FAIL: demotion audit';end if;
 -- Original promotion path still works; ordinary administrators can be demoted again.
 perform public.grant_toolbox_administrator(u,target);
 perform public.manage_toolbox_administrator_role(u,target,'admin',false);
 perform public.set_toolbox_member_active(u,target,false);
 if exists(select 1 from public.members where unit_id=u and id=target and active) then raise exception 'FAIL: deactivation after demotion';end if;

 perform set_config('request.jwt.claim.sub',protected_profile::text,true);
 perform public.manage_toolbox_administrator_role(u,current_setting('permanent_test.member_admin')::uuid,'admin',false);
 if not toolbox_private.has_staff_access(u,true) then raise exception 'FAIL: permanent account lost access';end if;
end;
$$;
reset role;
do $$
declare u uuid:=current_setting('permanent_test.unit')::uuid; denied boolean:=false;
begin
 -- Even a direct role deletion cannot bypass the pinned role foreign key.
 begin
  delete from public.user_roles where unit_id=u and profile_id=current_setting('permanent_test.profile_permanent')::uuid and role_code='admin';
 exception when foreign_key_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: permanent role FK';end if;
end;
$$;
rollback;
