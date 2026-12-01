-- 071B: Fictional fixtures only; authorization, CSV parsing, retention, and conflicts.
begin;
do $$
declare u uuid; other_u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional MB Report Test Unit','fictional-mb-report-test') returning id into other_u;
 perform set_config('mb_report_test.unit',u::text,true);
 perform set_config('mb_report_test.other',other_u::text,true);
 foreach mode in array array['admin','admin2','leader','parent','scout','inactive','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional MB Report Test '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional MB Report Test '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin2','inactive') then 'admin' else mode end);
  end if;
  perform set_config('mb_report_test.'||mode,actor::text,true);
 end loop;
 if toolbox_private.validate_scoutbook_mb_csv(E'Header A,Header B\r\n"Value, A","escaped ""quotes"""\r\n"line\nbreak",B\r\n')<>array[3,2] then raise exception 'FAIL: quoted CSV';end if;
 if toolbox_private.validate_scoutbook_mb_csv(chr(65279)||E'A,B\n\nC,D')<>array[2,2] then raise exception 'FAIL: BOM and blank lines';end if;
 if toolbox_private.validate_scoutbook_mb_csv('A,B')<>array[1,2] then raise exception 'FAIL: header only';end if;
 if toolbox_private.validate_scoutbook_mb_csv(E'Merit Badge In-Progress Report\nA,B,C\nD,E')<>array[3,3] then raise exception 'FAIL: sectioned CSV';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mb_report_test.unit')::uuid; rid uuid; new_id uuid; d jsonb; adv_before jsonb; mode text; bad text; denied boolean; sample text:=E'Scout,Rank\r\n"Fictional, Scout",Tenderfoot\r\n';
begin
 if has_table_privilege('authenticated','public.toolbox_scoutbook_mb_reports','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
  or has_table_privilege('anon','public.toolbox_scoutbook_mb_reports','SELECT')
  or has_function_privilege('anon','public.save_toolbox_scoutbook_mb_report(uuid,text,text,uuid)','EXECUTE')
  or has_function_privilege('authenticated','toolbox_private.validate_scoutbook_mb_csv(text)','EXECUTE')
 then raise exception 'FAIL: private privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mb_report_test.admin'),true);
 adv_before:=public.get_toolbox_scoutbook_report(u);
 if public.get_toolbox_scoutbook_mb_report(u) is not null then raise exception 'FAIL: empty report';end if;
 d:=public.save_toolbox_scoutbook_mb_report(u,'Advancement.CSV',sample,null);
 rid:=(d->>'id')::uuid;
 if rid is null or (d->>'row_count')::int<>2 or (d->>'column_count')::int<>2 or d?'csv' then raise exception 'FAIL: metadata';end if;
 if (public.download_toolbox_scoutbook_mb_report(u,rid)->>'csv') is distinct from sample then raise exception 'FAIL: preserve original bytes';end if;
 foreach mode in array array['leader','parent','scout','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('mb_report_test.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_scoutbook_mb_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized metadata %',mode;end if;
  denied:=false;
  begin perform public.download_toolbox_scoutbook_mb_report(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized download %',mode;end if;
  denied:=false;
  begin perform public.save_toolbox_scoutbook_mb_report(u,'test.csv','A,B',rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized upload %',mode;end if;
  denied:=false;
  begin perform public.remove_toolbox_scoutbook_mb_report(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized removal %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('mb_report_test.admin2'),true);
 if (public.get_toolbox_scoutbook_mb_report(u)->>'id')::uuid<>rid then raise exception 'FAIL: shared admin report';end if;
 foreach bad in array array['plain text',E'A,B\n"unclosed,D','A"bad,B',E'A,B\n"closed"x,D',E'A,B\nC,\x01',repeat('a',2097153)] loop
  denied:=false;
  begin perform public.save_toolbox_scoutbook_mb_report(u,'invalid.csv',bad,rid);exception when raise_exception then if sqlerrm not like 'CSV%' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: invalid CSV';end if;
 end loop;
 denied:=false;
 begin perform public.save_toolbox_scoutbook_mb_report(u,'test.xlsx','A,B',rid);exception when raise_exception then if sqlerrm<>'Select a CSV file' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: non-CSV filename';end if;
 denied:=false;
 begin perform public.get_toolbox_scoutbook_mb_report(current_setting('mb_report_test.other')::uuid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit read';end if;
 if (public.get_toolbox_scoutbook_mb_report(u)->>'id')::uuid<>rid then raise exception 'FAIL: invalid uploads changed current report';end if;
 denied:=false;
 begin perform public.save_toolbox_scoutbook_mb_report(u,'replacement.csv','A,B',null);exception when raise_exception then if sqlerrm<>'Current report changed; refresh before continuing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale replacement';end if;
 d:=public.save_toolbox_scoutbook_mb_report(u,'replacement.csv',E'A,B\nC,D',rid);
 new_id:=(d->>'id')::uuid;
 if new_id is null or new_id=rid then raise exception 'FAIL: replacement';end if;
 denied:=false;
 begin perform public.download_toolbox_scoutbook_mb_report(u,rid);exception when raise_exception then if sqlerrm<>'Current report changed; refresh before continuing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: old file retained';end if;
 perform public.remove_toolbox_scoutbook_mb_report(u,new_id);
 if public.get_toolbox_scoutbook_mb_report(u) is not null then raise exception 'FAIL: removal';end if;
 if public.get_toolbox_scoutbook_report(u) is distinct from adv_before then raise exception 'FAIL: advancement report changed';end if;
end;
$$;
reset role;
rollback;
