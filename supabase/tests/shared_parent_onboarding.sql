-- Shared-family onboarding regression: synthetic accounts, rollback only.
begin;
do $$
declare u uuid; a uuid; mid uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('shared_family.test.unit',u::text,true);
 foreach mode in array array['admin','leader','scout','parent','second_parent','denied','duplicate','unverified','existing','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional UID '||mode);
  perform set_config('shared_family.test.'||mode,a::text,true);
  if mode='admin' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional UID administrator','adult',true) returning id into mid;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,mid);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
   perform set_config('shared_family.test.admin_member',mid::text,true);
  end if;
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional UID existing adult','adult',true) returning id into mid;
 perform set_config('shared_family.test.existing_member',mid::text,true);
end;$$;
set local role authenticated;
do $$
declare mode text; r uuid;
begin
 foreach mode in array array['leader','scout','parent','second_parent','denied','duplicate','existing'] loop
  perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.'||mode),true);
  r:=public.request_toolbox_access('Fictional UID '||mode);
  perform set_config('shared_family.test.request_'||mode,r::text,true);
 end loop;
end;$$;
do $$
declare u uuid:=current_setting('shared_family.test.unit')::uuid; s uuid; l uuid; p uuid; p2 uuid; g uuid; r uuid; denied boolean;
begin
 if has_function_privilege('anon','public.approve_toolbox_member_request(uuid,text,uuid,text,uuid,text,text,boolean,boolean)','EXECUTE') then raise exception 'FAIL: anon grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.outsider'),true);
 denied:=false;
 begin perform public.approve_toolbox_member_request(current_setting('shared_family.test.request_leader')::uuid,'leader',null,'Unauthorized',null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized approval';end if;
 perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.admin'),true);
 l:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_leader')::uuid,'leader',null,'Fictional UID new leader',null,null,null,false,true);
 if not exists(select 1 from public.member_accounts where unit_id=u and member_id=l and profile_id=current_setting('shared_family.test.leader')::uuid) then raise exception 'FAIL: leader linkage';end if;
 r:=current_setting('shared_family.test.request_denied')::uuid;
 denied:=false;
 begin perform public.approve_toolbox_member_request(r,'scout',null,'Fictional UID no consent',null,'Fictional UID no consent guardian','parent',false,true);exception when raise_exception then denied:=true;end;
 if not denied or exists(select 1 from public.members where unit_id=u and display_name in ('Fictional UID no consent','Fictional UID no consent guardian')) then raise exception 'FAIL: consent or atomicity';end if;
 denied:=false;
 begin perform public.approve_toolbox_member_request(r,'parent',null,'Fictional UID no child',null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied or exists(select 1 from public.members where unit_id=u and display_name='Fictional UID no child') then raise exception 'FAIL: parent family required';end if;
 s:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_scout')::uuid,'scout',null,'Fictional UID new scout',null,'Fictional UID new guardian','parent',true,true);
 select adult_member_id into strict g from public.family_relationships where unit_id=u and scout_member_id=s;
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('shared_family.test.scout')::uuid and role_code='scout') then raise exception 'FAIL: Scout role';end if;
 if not exists(select 1 from public.list_toolbox_scout_consent(u,s,0) where decision='confirmed' and adult_member_id=g) then raise exception 'FAIL: recorded actual permission';end if;
 p:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_parent')::uuid,'parent',g,null,s,null,'parent',false,true);
 if p<>g or not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('shared_family.test.parent')::uuid and role_code='parent') then raise exception 'FAIL: parent linkage';end if;
 p2:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_second_parent')::uuid,'parent',null,'Fictional UID second parent',s,null,'parent',false,true);
 if p2=p or (select count(*) from public.family_relationships where unit_id=u and scout_member_id=s and adult_member_id in (p,p2))<>2 then raise exception 'FAIL: approval replaced first parent relationship';end if;
 if (select count(*) from public.user_roles where unit_id=u and role_code='parent' and profile_id in (current_setting('shared_family.test.parent')::uuid,current_setting('shared_family.test.second_parent')::uuid))<>2 then raise exception 'FAIL: approval removed parent role';end if;
 perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.parent'),true);
 if not exists(select 1 from public.family_relationships where unit_id=u and scout_member_id=s and adult_member_id=p) or not exists(select 1 from public.members where unit_id=u and id=s) then raise exception 'FAIL: first parent lost Scout access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.second_parent'),true);
 if not exists(select 1 from public.family_relationships where unit_id=u and scout_member_id=s and adult_member_id=p2) or not exists(select 1 from public.members where unit_id=u and id=s) then raise exception 'FAIL: second parent lacks Scout access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('shared_family.test.admin'),true);
 r:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_duplicate')::uuid,'leader',null,'Fictional UID new leader',null,null,null,false,true);
 if r=l or not exists(select 1 from public.member_accounts where unit_id=u and member_id=r and profile_id=current_setting('shared_family.test.duplicate')::uuid) then raise exception 'FAIL: same-name accounts must have distinct member UIDs';end if;
 if (select count(*) from public.members where unit_id=u and display_name='Fictional UID new leader')<>2 then raise exception 'FAIL: same-name members';end if;
 denied:=false;
 begin perform public.approve_toolbox_member_request(current_setting('shared_family.test.request_existing')::uuid,'leader',l,null,null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: already linked UID reassigned';end if;
 r:=public.approve_toolbox_member_request(current_setting('shared_family.test.request_existing')::uuid,'leader',current_setting('shared_family.test.existing_member')::uuid,null,null,null,null,false,true);
 if r<>current_setting('shared_family.test.existing_member')::uuid then raise exception 'FAIL: existing member';end if;
 perform public.record_toolbox_scout_consent(u,s,g,false);
 if exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('shared_family.test.scout')::uuid and role_code='scout') then raise exception 'FAIL: withdrawal';end if;
end;$$;
reset role;
rollback;
