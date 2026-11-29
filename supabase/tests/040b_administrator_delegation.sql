-- 040B: verify administrator delegation with fictional accounts; rollback all changes.
begin;
do $$
declare u uuid; other_u uuid; a uuid; m uuid; mode text; target_unit uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-other-admin-delegation') returning id into other_u;
 foreach mode in array array['admin','leader','parent','outsider','inactive','youth','unverified','target','second_target','unlinked','other_unit'] loop
   a:=gen_random_uuid(); m:=null;
   insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
   insert into public.profiles(id,display_name) values(a,'Fictional Admin Delegation Account');
   target_unit:=case when mode='other_unit' then other_u else u end;
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(target_unit,'Fictional Delegation Member',case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive')
       returning id into m;
     if mode<>'unlinked' then
       insert into public.member_accounts(profile_id,unit_id,member_id) values(a,target_unit,m);
     end if;
     if mode in ('admin','leader','parent','inactive','target') then
       insert into public.user_roles(profile_id,unit_id,role_code)
         values(a,target_unit,case when mode='inactive' then 'admin' when mode='target' then 'leader' else mode end);
     end if;
   end if;
   perform set_config('admin_delegate.profile_'||mode,a::text,true);
   perform set_config('admin_delegate.member_'||mode,coalesce(m::text,''),true);
 end loop;
 perform set_config('admin_delegate.unit',u::text,true);
 perform set_config('admin_delegate.other_unit',other_u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('admin_delegate.unit')::uuid;
 target uuid:=current_setting('admin_delegate.member_target')::uuid;
 actor uuid:=current_setting('admin_delegate.profile_admin')::uuid;
 target_profile uuid:=current_setting('admin_delegate.profile_target')::uuid;
 second_target uuid:=current_setting('admin_delegate.member_second_target')::uuid;
 mode text; denied boolean; expected_message text;
begin
 if has_function_privilege('anon','public.grant_toolbox_administrator(uuid,uuid)','EXECUTE')
 or has_function_privilege('service_role','public.grant_toolbox_administrator(uuid,uuid)','EXECUTE')
 or not has_function_privilege('authenticated','public.grant_toolbox_administrator(uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.user_roles','INSERT,UPDATE,DELETE,TRUNCATE')
 then raise exception 'FAIL: delegation privileges'; end if;

 foreach mode in array array['leader','parent','outsider','inactive','youth','target'] loop
   perform set_config('request.jwt.claim.sub',current_setting('admin_delegate.profile_'||mode),true);
   denied:=false;
   begin perform public.grant_toolbox_administrator(u,target);
   exception when raise_exception then
     if sqlerrm<>'Administrator access required' then raise; end if;
     denied:=true;
   end;
   if not denied then raise exception 'FAIL: non-admin delegated %',mode; end if;
 end loop;

 perform set_config('request.jwt.claim.sub',actor::text,true);
 foreach mode in array array['inactive','youth','unverified','unlinked','other_unit','admin'] loop
   denied:=false;
   expected_message:=case mode
    when 'unverified' then 'Applicant must have a verified email'
    when 'unlinked' then 'Member has no linked account'
    when 'admin' then 'Cannot assign your own administrator role'
    else 'Select an active adult member in this unit' end;
   begin perform public.grant_toolbox_administrator(u,current_setting('admin_delegate.member_'||mode)::uuid);
   exception when raise_exception then
     if sqlerrm<>expected_message then raise; end if;
     denied:=true;
   end;
   if not denied then raise exception 'FAIL: ineligible target %',mode; end if;
 end loop;
 denied:=false;
 begin perform public.grant_toolbox_administrator(current_setting('admin_delegate.other_unit')::uuid,current_setting('admin_delegate.member_other_unit')::uuid);
 exception when raise_exception then
   if sqlerrm<>'Administrator access required' then raise; end if;
   denied:=true;
 end;
 if not denied then raise exception 'FAIL: cross-unit delegation'; end if;

 -- The original grant path must still reject Admin; the new explicit RPC is the only new path.
 denied:=false;
 begin perform public.grant_toolbox_member_role(u,target,'admin');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: existing role assignment guard changed';end if;

 perform public.grant_toolbox_administrator(u,target);
 perform public.grant_toolbox_administrator(u,target);
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=target_profile and role_code='admin')
 or not exists(select 1 from public.user_roles where unit_id=u and profile_id=target_profile and role_code='leader')
 then raise exception 'FAIL: additive Admin assignment'; end if;
 if (select count(*) from public.audit_logs where unit_id=u and actor_profile_id=actor and entity_id=target and action='role.granted.admin')<>1
 then raise exception 'FAIL: audit or duplicate grant';end if;

 denied:=false;
 begin perform public.revoke_toolbox_member_role(u,target,'admin');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: existing Admin revocation guard changed';end if;
 denied:=false;
 begin perform public.set_toolbox_member_active(u,target,false);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: existing Admin membership protection changed';end if;

 perform set_config('request.jwt.claim.sub',target_profile::text,true);
 if not toolbox_private.has_staff_access(u,true) then raise exception 'FAIL: promoted account has no administrator access';end if;
 perform public.grant_toolbox_administrator(u,second_target);
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('admin_delegate.profile_second_target')::uuid and role_code='admin') then raise exception 'FAIL: delegated administrator cannot assign Admin';end if;
end;
$$;
reset role;
rollback;
