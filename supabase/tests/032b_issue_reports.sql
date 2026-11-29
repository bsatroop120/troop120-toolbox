-- 032B: disposable reference database only; all fictional fixtures roll back.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','admin2','parent','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Issue Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Issue Member','adult',mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='parent' then 'parent' else 'admin' end);
   end if;
   perform set_config('issue.'||mode,actor::text,true);
 end loop;
 perform set_config('issue.unit',u::text,true);
 perform set_config('issue.id',gen_random_uuid()::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('issue.unit')::uuid; rid uuid:=current_setting('issue.id')::uuid;
 denied boolean; result jsonb; mode text;
begin
 if has_table_privilege('authenticated','public.toolbox_issue_reports','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','public.toolbox_issue_reports','SELECT,INSERT')
 or has_function_privilege('anon','public.submit_toolbox_issue(uuid,uuid,text,text)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_issue_admin(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_toolbox_issue_mail(text,integer)','EXECUTE')
 then raise exception 'FAIL: issue privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('issue.parent'),true);
 if public.submit_toolbox_issue(u,rid,'Fictional subject','Fictional description') is distinct from rid then raise exception 'FAIL: submit';end if;
 if public.submit_toolbox_issue(u,rid,'Fictional subject','Fictional description') is distinct from rid then raise exception 'FAIL: idempotency';end if;
 denied:=false;
 begin perform public.get_toolbox_issue_admin(u);
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: parent report read';end if;
 denied:=false;
 begin perform public.set_toolbox_issue_mailer(u,repeat('a',64));
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: parent mailer config';end if;
 foreach mode in array array['outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('issue.'||mode),true);
   denied:=false;
   begin perform public.submit_toolbox_issue(u,gen_random_uuid(),'Unauthorized','No');
   exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: outsider submit';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('issue.admin'),true);
 result:=public.get_toolbox_issue_admin(u);
 if jsonb_array_length(result->'reports')<>1 or (result->'reports'->0->>'recipients')::int<>2 then raise exception 'FAIL: queue count';end if;
 perform public.set_toolbox_issue_mailer(u,repeat('a',64));
end;
$$;
reset role;
-- Remove second administrator before delivery; only the still-active admin gets mail.
update public.members m set active=false from public.member_accounts ma
 where ma.member_id=m.id and ma.profile_id=current_setting('issue.admin2')::uuid;
set local role anon;
do $$
declare jobs jsonb; item jsonb; denied boolean;
begin
 denied:=false;
 begin perform public.claim_toolbox_issue_mail(repeat('b',64),10);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid worker token';end if;
 jobs:=public.claim_toolbox_issue_mail(repeat('a',64),10);
 if jsonb_array_length(jobs)<>1 then raise exception 'FAIL: admin recipient scope';end if;
 item:=jobs->0;
 if (item-array['delivery_id','report_id','lease_id','recipient'])<>'{}'::jsonb
 or item->>'report_id' is distinct from current_setting('issue.id')
 then raise exception 'FAIL: minimal notification payload';end if;
 if jsonb_array_length(public.claim_toolbox_issue_mail(repeat('a',64),10))<>0 then raise exception 'FAIL: duplicate lease';end if;
 if not public.finish_toolbox_issue_mail(repeat('a',64),(item->>'delivery_id')::uuid,(item->>'lease_id')::uuid,true)
 then raise exception 'FAIL: acknowledge';end if;
 if public.finish_toolbox_issue_mail(repeat('a',64),(item->>'delivery_id')::uuid,(item->>'lease_id')::uuid,true)
 then raise exception 'FAIL: repeated acknowledgment';end if;
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('issue.admin'),true);
do $$
declare result jsonb;
begin
 result:=public.get_toolbox_issue_admin(current_setting('issue.unit')::uuid);
 if (result->'reports'->0->>'sent')::int<>1 or (result->'reports'->0->>'skipped')::int<>1
 or not (result->>'mailer_configured')::boolean or result->>'last_poll_at' is null then raise exception 'FAIL: delivery status';end if;
 perform public.set_toolbox_issue_mailer(current_setting('issue.unit')::uuid,null);
end;
$$;
reset role;
set local role anon;
do $$
declare denied boolean:=false;
begin
 begin perform public.claim_toolbox_issue_mail(repeat('a',64),10);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: revoke token';end if;
end;
$$;
reset role;
rollback;
