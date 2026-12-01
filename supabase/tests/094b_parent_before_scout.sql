-- 094B: synthetic adults, role assignment before Scout registration, family isolation.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; child uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('early_parent.unit',u::text,true);
 foreach mode in array array['admin','otheradmin','leader','adult','unverified','inactive','youth','applicant','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional early parent '||mode);
  perform set_config('early_parent.profile_'||mode,a::text,true);
  if mode in ('applicant','outsider') then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional early parent '||mode,case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  perform set_config('early_parent.member_'||mode,m::text,true);
  if mode in ('admin','otheradmin','leader') then insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='leader' then 'leader' else 'admin' end);end if;
  if mode='otheradmin' then insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'leader');end if;
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional later Scout','youth',true) returning id into child;
 perform set_config('early_parent.child',child::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('early_parent.unit')::uuid;
 adult uuid:=current_setting('early_parent.member_adult')::uuid;
 target uuid:=current_setting('early_parent.member_otheradmin')::uuid;
 child uuid:=current_setting('early_parent.child')::uuid;
 a uuid:=current_setting('early_parent.profile_adult')::uuid;
 r uuid; p uuid; mode text; denied boolean; info jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('early_parent.profile_applicant'),true);
 r:=public.request_toolbox_access('Fictional early parent applicant');
 perform set_config('request.jwt.claim.sub',current_setting('early_parent.profile_leader'),true);
 denied:=false;begin perform public.grant_toolbox_member_role(u,adult,'parent');exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: non-admin parent assignment';end if;
 denied:=false;begin perform public.manage_toolbox_administrator_role(u,target,'parent',true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: non-admin protected assignment';end if;
 perform set_config('request.jwt.claim.sub',current_setting('early_parent.profile_admin'),true);
 foreach mode in array array['unverified','inactive','youth'] loop
  denied:=false;begin perform public.grant_toolbox_member_role(u,current_setting('early_parent.member_'||mode)::uuid,'parent');exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: ineligible parent %',mode;end if;
 end loop;
 perform public.grant_toolbox_member_role(u,adult,'parent');
 perform public.manage_toolbox_administrator_role(u,target,'parent',true);
 if (select count(*) from public.user_roles where unit_id=u and profile_id=current_setting('early_parent.profile_otheradmin')::uuid and role_code in ('admin','leader','parent'))<>3 then raise exception 'FAIL: additive administrator parent role';end if;
 if exists(select 1 from public.family_relationships where unit_id=u and adult_member_id in (adult,target)) then raise exception 'FAIL: invented family link';end if;
 denied:=false;begin perform public.approve_toolbox_member_request(r,'scout',null,'Fictional denied Scout',null,null,null,false,true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: Scout guardian protection';end if;
 p:=public.approve_toolbox_member_request(r,'parent',null,'Fictional approved early parent',null,null,null,false,true);
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('early_parent.profile_applicant')::uuid and role_code='parent') or exists(select 1 from public.family_relationships where unit_id=u and adult_member_id=p) then raise exception 'FAIL: unlinked approval';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 info:=public.get_toolbox_advancement_access(u);
 if jsonb_array_length(info->'scouts')<>0 or public.can_read_toolbox_advancement(u,child) then raise exception 'FAIL: unlinked parent Scout read';end if;
 denied:=false;begin perform public.save_toolbox_advancement_answer(u,child,'Scout','1a','Unauthorized',0);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: unlinked parent Scout write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('early_parent.profile_admin'),true);
 perform public.set_toolbox_family_relationship(u,adult,child,'parent');
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not public.can_read_toolbox_advancement(u,child) then raise exception 'FAIL: later family link';end if;
 perform set_config('request.jwt.claim.sub',current_setting('early_parent.profile_admin'),true);
 perform public.remove_toolbox_family_relationship(u,adult,child);
 perform set_config('request.jwt.claim.sub',a::text,true);
 if public.can_read_toolbox_advancement(u,child) then raise exception 'FAIL: removed link still readable';end if;
end;
$$;
reset role;
rollback;
