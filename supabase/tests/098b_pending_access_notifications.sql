-- 098B: Synthetic identities, no delivery. Verify routing, duplicate prevention, revocation and grants.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; r uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('pending_mail.unit',u::text,true);
 foreach mode in array array['admin','revoked','leader','inactive','unverified','applicant','reviewed'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional pending mail '||mode);
  perform set_config('pending_mail.'||mode,a::text,true);
  if mode in ('applicant','reviewed') then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional pending mail '||mode,'adult',mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='leader' then 'leader' else 'admin' end);
 end loop;
 insert into public.access_requests(unit_id,profile_id,requested_role,status)
 values(u,current_setting('pending_mail.applicant')::uuid,'leader','pending') returning id into r;
 perform set_config('pending_mail.request',r::text,true);
 insert into public.access_requests(unit_id,profile_id,requested_role,status)
 values(u,current_setting('pending_mail.reviewed')::uuid,'leader','pending') returning id into r;
 perform set_config('pending_mail.reviewed_request',r::text,true);
 update public.access_requests set status='denied',reviewed_by=current_setting('pending_mail.admin')::uuid,reviewed_at=clock_timestamp() where id=r;
 delete from public.user_roles where unit_id=u and profile_id=current_setting('pending_mail.revoked')::uuid and role_code='admin';
end;$$;
do $$
declare u uuid:=current_setting('pending_mail.unit')::uuid; r uuid:=current_setting('pending_mail.request')::uuid;
 admin uuid:=current_setting('pending_mail.admin')::uuid; revoked uuid:=current_setting('pending_mail.revoked')::uuid;
 job jsonb; jid uuid; lease uuid; found_admin boolean:=false; n integer:=0;
begin
 if has_function_privilege('anon','toolbox_private.claim_pending_access_mail()','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.finish_pending_access_mail(uuid,uuid,text)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.pending_access_mail_queue','SELECT,INSERT,UPDATE,DELETE')
 then raise exception 'FAIL: mail privileges';end if;
 if (select count(*) from toolbox_private.pending_access_mail_queue where request_id=r and admin_profile_id=admin)<>1
 or (select count(*) from toolbox_private.pending_access_mail_queue where request_id=r and admin_profile_id=revoked)<>1
 or exists(select 1 from toolbox_private.pending_access_mail_queue where request_id=r and admin_profile_id in
 (current_setting('pending_mail.leader')::uuid,current_setting('pending_mail.inactive')::uuid,current_setting('pending_mail.unverified')::uuid))
 then raise exception 'FAIL: recipient selection';end if;
 if toolbox_private.pending_access_mail_recipient(r,u,revoked) is not null
 or toolbox_private.pending_access_mail_recipient(current_setting('pending_mail.reviewed_request')::uuid,u,admin) is not null
 then raise exception 'FAIL: live recipient recheck';end if;
 loop
  job:=toolbox_private.claim_pending_access_mail();exit when job is null;
  n:=n+1;if n>100 then raise exception 'FAIL: repeating claim';end if;
  jid:=(job->>'job_id')::uuid;lease:=(job->>'lease_id')::uuid;
  if (job->>'request_id')::uuid<>r then raise exception 'FAIL: reviewed request sent';end if;
  if job->>'recipient'=admin::text||'@example.invalid' then found_admin:=true;end if;
  if toolbox_private.finish_pending_access_mail(jid,gen_random_uuid(),'accepted') then raise exception 'FAIL: wrong lease';end if;
  if not toolbox_private.finish_pending_access_mail(jid,lease,'accepted') then raise exception 'FAIL: receipt';end if;
  if toolbox_private.finish_pending_access_mail(jid,lease,'accepted') then raise exception 'FAIL: duplicate receipt';end if;
 end loop;
 if not found_admin or (select state from toolbox_private.pending_access_mail_queue where request_id=r and admin_profile_id=revoked)<>'skipped'
 then raise exception 'FAIL: delivered and revoked states';end if;
end;$$;
rollback;
