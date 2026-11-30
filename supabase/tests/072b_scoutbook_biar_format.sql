-- 072B: Retain all original CSV/authorization tests and cover native BIAR sections.
begin;
do $$
declare u uuid; other_u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Scoutbook Test Unit','fictional-scoutbook-test') returning id into other_u;
 perform set_config('sb_test.unit',u::text,true);
 perform set_config('sb_test.other',other_u::text,true);
 foreach mode in array array['admin','admin2','leader','parent','scout','inactive','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional CSV Test '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional CSV Test '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin2','inactive') then 'admin' else mode end);
  end if;
  perform set_config('sb_test.'||mode,actor::text,true);
 end loop;
 if toolbox_private.validate_scoutbook_csv(E'Header A,Header B\r\n"Value, A","escaped ""quotes"""\r\n"line\nbreak",B\r\n')<>array[2,2] then raise exception 'FAIL: quoted CSV';end if;
 if toolbox_private.validate_scoutbook_csv(chr(65279)||E'A,B\n\nC,D')<>array[1,2] then raise exception 'FAIL: BOM and blank lines';end if;
 if toolbox_private.validate_scoutbook_csv('A,B')<>array[0,2] then raise exception 'FAIL: header only';end if;
 if toolbox_private.validate_scoutbook_csv(E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________')<>array[5,3] then raise exception 'FAIL: BIAR sections';end if;
 if toolbox_private.validate_scoutbook_csv(chr(65279)||E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________'||E'\r\n')<>array[5,3] then raise exception 'FAIL: BIAR BOM and terminal newline';end if;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sb_test.unit')::uuid; rid uuid; new_id uuid; d jsonb; mode text; bad text; denied boolean; sample text:=E'Scout,Rank\r\n"Fictional, Scout",Tenderfoot\r\n';
begin
 if has_table_privilege('authenticated','public.toolbox_scoutbook_reports','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
  or has_table_privilege('anon','public.toolbox_scoutbook_reports','SELECT')
  or has_function_privilege('anon','public.save_toolbox_scoutbook_report(uuid,text,text,uuid)','EXECUTE')
  or has_function_privilege('authenticated','toolbox_private.validate_scoutbook_csv(text)','EXECUTE')
 then raise exception 'FAIL: private privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_test.admin'),true);
 if public.get_toolbox_scoutbook_report(u) is not null then raise exception 'FAIL: empty report';end if;
 d:=public.save_toolbox_scoutbook_report(u,'Advancement.CSV',sample,null);
 rid:=(d->>'id')::uuid;
 if rid is null or (d->>'row_count')::int<>1 or (d->>'column_count')::int<>2 or d?'csv' then raise exception 'FAIL: metadata';end if;
 if (public.download_toolbox_scoutbook_report(u,rid)->>'csv') is distinct from sample then raise exception 'FAIL: preserve original bytes';end if;
 foreach mode in array array['leader','parent','scout','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sb_test.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_scoutbook_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized metadata %',mode;end if;
  denied:=false;
  begin perform public.download_toolbox_scoutbook_report(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized download %',mode;end if;
  denied:=false;
  begin perform public.save_toolbox_scoutbook_report(u,'test.csv','A,B',rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized upload %',mode;end if;
  denied:=false;
  begin perform public.remove_toolbox_scoutbook_report(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized removal %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('sb_test.admin2'),true);
 if (public.get_toolbox_scoutbook_report(u)->>'id')::uuid<>rid then raise exception 'FAIL: shared admin report';end if;
 foreach bad in array array['plain text',E'A,B\nC,D,E',E'A,B\n"unclosed,D','A"bad,B',E'A,B\n"closed"x,D',E'A,B\nC,\x01',repeat('a',2097153)] loop
  denied:=false;
  begin perform public.save_toolbox_scoutbook_report(u,'invalid.csv',bad,rid);exception when raise_exception then if sqlerrm not like 'CSV%' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: invalid CSV';end if;
 end loop;
 denied:=false;
 begin perform public.save_toolbox_scoutbook_report(u,'test.xlsx','A,B',rid);exception when raise_exception then if sqlerrm<>'Select a CSV file' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: non-CSV filename';end if;
 denied:=false;
 begin perform public.get_toolbox_scoutbook_report(current_setting('sb_test.other')::uuid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit read';end if;
 if (public.get_toolbox_scoutbook_report(u)->>'id')::uuid<>rid then raise exception 'FAIL: invalid uploads changed current report';end if;
 denied:=false;
 begin perform public.save_toolbox_scoutbook_report(u,'replacement.csv','A,B',null);exception when raise_exception then if sqlerrm<>'Current report changed; refresh before continuing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale replacement';end if;
 d:=public.save_toolbox_scoutbook_report(u,'individual-advancement.csv',E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________',rid);
 new_id:=(d->>'id')::uuid;
 if new_id is null or new_id=rid then raise exception 'FAIL: replacement';end if;
 if (d->>'row_count')::int<>5 or (d->>'column_count')::int<>3 then raise exception 'FAIL: BIAR metadata';end if;
 if (public.download_toolbox_scoutbook_report(u,new_id)->>'csv') is distinct from E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________' then raise exception 'FAIL: BIAR bytes preserved';end if;
 foreach bad in array array[ E'Generated: today\nwrong report\nA,B,C', E'Generated: today\nScouts BSA Individual Advancement Record', replace(E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________','BSA ID:','Wrong label:'), E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________'||E'\nA,B', E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional, Scout A"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,Patrol Leader,\r\n\r\nScout,,01/01/2025\r\n1a,"Scout Oath, Law",01/01/2025\r\n1b,"quoted ""text""",__________\r\n\r\nFictional Scout B\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Tenderfoot,\r\nBSA ID:,987654321,Current leadership position,,\r\nTenderfoot,,01/01/2025\r\n1a,"line\nbreak",__________'||E'\nFictional incomplete section'] loop
  denied:=false;
  begin perform public.save_toolbox_scoutbook_report(u,'invalid.csv',bad,new_id);exception when raise_exception then if sqlerrm<>'Invalid Scoutbook individual advancement report structure' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: malformed BIAR';end if;
 end loop;
 denied:=false;
 begin perform public.download_toolbox_scoutbook_report(u,rid);exception when raise_exception then if sqlerrm<>'Current report changed; refresh before continuing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: old file retained';end if;
 perform public.remove_toolbox_scoutbook_report(u,new_id);
 if public.get_toolbox_scoutbook_report(u) is not null then raise exception 'FAIL: removal';end if;
end;
$$;
reset role;
rollback;
