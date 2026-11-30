-- 080B: exercise real approvals, no messages for failed approvals, worker isolation and revoked access.
begin;
do $$
declare u uuid; a uuid; mid uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('uid.test.unit',u::text,true);
 foreach mode in array array['admin','leader','scout','parent','denied','duplicate','unverified','existing','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional UID '||mode);
  perform set_config('uid.test.'||mode,a::text,true);
  if mode='admin' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional UID administrator','adult',true) returning id into mid;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,mid);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
   perform set_config('uid.test.admin_member',mid::text,true);
  end if;
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional UID existing adult','adult',true) returning id into mid;
 perform set_config('uid.test.existing_member',mid::text,true);
end;$$;
set local role authenticated;
do $$
declare mode text; r uuid;
begin
 foreach mode in array array['leader','scout','parent','denied','duplicate','existing'] loop
  perform set_config('request.jwt.claim.sub',current_setting('uid.test.'||mode),true);
  r:=public.request_toolbox_access('Fictional UID '||mode);
  perform set_config('uid.test.request_'||mode,r::text,true);
 end loop;
end;$$;
do $$
declare u uuid:=current_setting('uid.test.unit')::uuid; s uuid; l uuid; p uuid; g uuid; r uuid; denied boolean;
begin
 if has_function_privilege('anon','public.approve_toolbox_member_request(uuid,text,uuid,text,uuid,text,text,boolean,boolean)','EXECUTE') then raise exception 'FAIL: anon grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('uid.test.outsider'),true);
 denied:=false;
 begin perform public.approve_toolbox_member_request(current_setting('uid.test.request_leader')::uuid,'leader',null,'Unauthorized',null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized approval';end if;
 perform set_config('request.jwt.claim.sub',current_setting('uid.test.admin'),true);
 l:=public.approve_toolbox_member_request(current_setting('uid.test.request_leader')::uuid,'leader',null,'Fictional UID new leader',null,null,null,false,true);
 if not exists(select 1 from public.member_accounts where unit_id=u and member_id=l and profile_id=current_setting('uid.test.leader')::uuid) then raise exception 'FAIL: leader linkage';end if;
 r:=current_setting('uid.test.request_denied')::uuid;
 denied:=false;
 begin perform public.approve_toolbox_member_request(r,'scout',null,'Fictional UID no consent',null,'Fictional UID no consent guardian','parent',false,true);exception when raise_exception then denied:=true;end;
 if not denied or exists(select 1 from public.members where unit_id=u and display_name in ('Fictional UID no consent','Fictional UID no consent guardian')) then raise exception 'FAIL: consent or atomicity';end if;
 denied:=false;
 begin perform public.approve_toolbox_member_request(r,'parent',null,'Fictional UID no child',null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied or exists(select 1 from public.members where unit_id=u and display_name='Fictional UID no child') then raise exception 'FAIL: parent family required';end if;
 s:=public.approve_toolbox_member_request(current_setting('uid.test.request_scout')::uuid,'scout',null,'Fictional UID new scout',null,'Fictional UID new guardian','parent',true,true);
 select adult_member_id into strict g from public.family_relationships where unit_id=u and scout_member_id=s;
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('uid.test.scout')::uuid and role_code='scout') then raise exception 'FAIL: Scout role';end if;
 if not exists(select 1 from public.list_toolbox_scout_consent(u,s,0) where decision='confirmed' and adult_member_id=g) then raise exception 'FAIL: recorded actual permission';end if;
 p:=public.approve_toolbox_member_request(current_setting('uid.test.request_parent')::uuid,'parent',g,null,s,null,'parent',false,true);
 if p<>g or not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('uid.test.parent')::uuid and role_code='parent') then raise exception 'FAIL: parent linkage';end if;
 r:=public.approve_toolbox_member_request(current_setting('uid.test.request_duplicate')::uuid,'leader',null,'Fictional UID new leader',null,null,null,false,true);
 if r=l or not exists(select 1 from public.member_accounts where unit_id=u and member_id=r and profile_id=current_setting('uid.test.duplicate')::uuid) then raise exception 'FAIL: same-name accounts must have distinct member UIDs';end if;
 if (select count(*) from public.members where unit_id=u and display_name='Fictional UID new leader')<>2 then raise exception 'FAIL: same-name members';end if;
 denied:=false;
 begin perform public.approve_toolbox_member_request(current_setting('uid.test.request_existing')::uuid,'leader',l,null,null,null,null,false,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: already linked UID reassigned';end if;
 r:=public.approve_toolbox_member_request(current_setting('uid.test.request_existing')::uuid,'leader',current_setting('uid.test.existing_member')::uuid,null,null,null,null,false,true);
 if r<>current_setting('uid.test.existing_member')::uuid then raise exception 'FAIL: existing member';end if;
 perform public.record_toolbox_scout_consent(u,s,g,false);
 if exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('uid.test.scout')::uuid and role_code='scout') then raise exception 'FAIL: withdrawal';end if;
end;$$;

do $$
declare u uuid:=current_setting('uid.test.unit')::uuid; v jsonb; denied boolean:=false;
begin
 if has_function_privilege('authenticated','toolbox_private.claim_approval_mail()','EXECUTE') or has_function_privilege('anon','toolbox_private.claim_approval_mail()','EXECUTE') or has_function_privilege('authenticated','toolbox_private.finish_approval_mail(uuid,uuid,text)','EXECUTE') or has_table_privilege('authenticated','toolbox_private.approval_mail_queue','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: worker privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('uid.test.admin'),true);
 v:=public.get_toolbox_approval_mail_status(u);
 if v->>current_setting('uid.test.request_leader') is distinct from 'pending' or v ? current_setting('uid.test.request_denied') then raise exception 'FAIL: approval queue';end if;
 perform set_config('request.jwt.claim.sub',current_setting('uid.test.parent'),true);
 begin perform public.get_toolbox_approval_mail_status(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: status access';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('uid.test.unit')::uuid; v jsonb; n integer:=0; rid uuid; lease uuid; expected text;
begin
 if (select count(*) from toolbox_private.approval_mail_queue where unit_id=u)<>5 then raise exception 'FAIL: one outbox item per successful approval';end if;
 loop
  v:=toolbox_private.claim_approval_mail();exit when v is null;
  n:=n+1;if n>5 then raise exception 'FAIL: duplicate claim';end if;
  rid:=(v->>'request_id')::uuid;lease:=(v->>'lease_id')::uuid;
  select au.email into strict expected from public.access_requests ar join auth.users au on au.id=ar.profile_id where ar.id=rid;
  if v->>'recipient' is distinct from expected or rid=current_setting('uid.test.request_scout')::uuid then raise exception 'FAIL: recipient or withdrawn consent';end if;
  if toolbox_private.finish_approval_mail(rid,gen_random_uuid(),'accepted') then raise exception 'FAIL: wrong lease';end if;
  if not toolbox_private.finish_approval_mail(rid,lease,'accepted') then raise exception 'FAIL: receipt';end if;
  if toolbox_private.finish_approval_mail(rid,lease,'accepted') then raise exception 'FAIL: repeated receipt';end if;
 end loop;
 if n<>4 or (select state from toolbox_private.approval_mail_queue where request_id=current_setting('uid.test.request_scout')::uuid)<>'skipped' then raise exception 'FAIL: revoked access skip';end if;
end;$$;
rollback;
