-- 073B: Synthetic fixtures only. Verify matching, isolation and note preservation.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('sb_adv.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','other','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Advancement '||mode);
  perform set_config('sb_adv.'||mode,actor::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Advancement '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,true) returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='other' then 'scout' else mode end);
  perform set_config('sb_adv.member_'||mode,member::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('sb_adv.member_parent')::uuid,current_setting('sb_adv.member_scout')::uuid,'parent');
 insert into public.toolbox_advancement_answers(unit_id,scout_id,rank_name,requirement_id,answer)
 values(u,current_setting('sb_adv.member_scout')::uuid,'Scout','1a','Keep my personal notes');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sb_adv.unit')::uuid; scout uuid:=current_setting('sb_adv.member_scout')::uuid; other_scout uuid:=current_setting('sb_adv.member_other')::uuid;
 rid uuid; d jsonb; mode text; denied boolean; matches jsonb;
 sample text:=E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional Advancement scout"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,,\r\nScout,,01/01/2025\r\n1a,"Oath, Law",01/01/2025\r\n6b,Personal Safety Awareness,__________\r\nStar,,\r\n3,Six Merit Badges,__________\r\n,Camping #,36%\r\n,First Aid #,01/01/2025\r\nEagle,,\r\n,First Aid #,01/01/2025\r\n\r\nFictional Advancement other\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,987654321,Current leadership position,,\r\nScout,,\r\n1a,Oath,__________';
begin
 if has_table_privilege('authenticated','public.toolbox_scoutbook_advancement','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','toolbox_private.parse_scoutbook_advancement(text)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_scoutbook_advancement(uuid,uuid)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.admin'),true);
 d:=public.save_toolbox_scoutbook_report(u,'fixture.csv',sample,null);rid:=(d->>'id')::uuid;
 d:=public.preview_toolbox_scoutbook_advancement(u,rid);
 if jsonb_array_length(d->'scouts')<>2 then raise exception 'FAIL: preview';end if;
 matches:=jsonb_build_array(jsonb_build_object('bsa_id','123456789','scout_id',scout));
 if public.publish_toolbox_scoutbook_advancement(u,rid,matches)<>1 then raise exception 'FAIL: publish';end if;
 d:=public.get_toolbox_scoutbook_advancement(u,scout);
 if jsonb_array_length(d->'rank_rows')<>6 or jsonb_array_length(d->'badge_rows')<>3 or d?'bsa_id' or d?'report_name' then raise exception 'FAIL: snapshot';end if;
 if public.get_toolbox_scoutbook_advancement(u,other_scout) is not null then raise exception 'FAIL: unmatched scout';end if;
 denied:=false;
 begin perform public.publish_toolbox_scoutbook_advancement(u,rid,matches||jsonb_build_array(jsonb_build_object('bsa_id','987654321','scout_id',scout)));exception when raise_exception then if sqlerrm<>'Invalid or duplicate Scout matches' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate mapping';end if;
 if public.get_toolbox_scoutbook_advancement(u,scout) is null then raise exception 'FAIL: rollback';end if;
 foreach mode in array array['parent','leader','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sb_adv.'||mode),true);
  if public.get_toolbox_scoutbook_advancement(u,scout) is null then raise exception 'FAIL: allowed view %',mode;end if;
  denied:=false;
  begin perform public.preview_toolbox_scoutbook_advancement(u,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized preview';end if;
  denied:=false;
  begin perform public.publish_toolbox_scoutbook_advancement(u,rid,matches);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized publish';end if;
 end loop;
 foreach mode in array array['other','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sb_adv.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_scoutbook_advancement(u,scout);exception when raise_exception then if sqlerrm<>'Workbook access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unrelated read';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.scout'),true);
 if (select answer from public.toolbox_advancement_answers where unit_id=u and scout_id=scout and rank_name='Scout' and requirement_id='1a')<>'Keep my personal notes' then raise exception 'FAIL: notes overwritten';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.admin'),true);
 if public.clear_toolbox_scoutbook_advancement(u)<>1 then raise exception 'FAIL: clear';end if;
 if public.get_toolbox_scoutbook_advancement(u,scout) is not null then raise exception 'FAIL: cleared snapshot';end if;
end;
$$;
reset role;
rollback;
