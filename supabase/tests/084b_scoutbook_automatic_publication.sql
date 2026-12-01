-- 084B: Fictional records only. Automatic publication, persistent identity, partial exports, permissions.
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
 rid uuid; mbid uuid; d jsonb; snapshot jsonb; matches jsonb; one_match jsonb; denied boolean;
 sample text:=E'Generated: 01/01/2026 12:00:00\r\nScouts BSA Individual Advancement Record\r\n\r\n"Fictional Advancement scout"\r\nBirthdate:,01/01/2010,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,123456789,Current leadership position,,\r\nScout,,01/01/2025\r\n1a,"Oath, Law",01/01/2025\r\n6b,Personal Safety Awareness,__________\r\nStar,,\r\n3,Six Merit Badges,__________\r\n,Camping #,36%\r\n,First Aid #,01/01/2025\r\nEagle,,\r\n,First Aid #,01/01/2025\r\n\r\nFictional Advancement other\r\nBirthdate:,01/01/2011,Date Joined Scouts BSA:,01/01/2024,Current rank (highest rank earned):,Scout,\r\nBSA ID:,987654321,Current leadership position,,\r\nScout,,\r\n1a,Oath,__________';
 mb_sample text:=E'Generated: 01/01/2026 12:00:00\nMerit Badge In-Progress Report\nFictional Unit,\n\nMember ID,Scout First,Scout Last,MBC,Rank,Location,Merit Badge,Requirements,\n123456789,Fictional,Scout,Private Counselor,Scout,Unit,Camping (2024),"4, 4b, (1 of 9a, 9b), ",\n987654321,Fictional,Other,,Scout,Unit,Cooking (2025),"2, 2c, ",\n999999999,Unmatched,Scout,,Scout,Unit,Archery (2025),"1, 2, ",';
begin
 if has_table_privilege('authenticated','toolbox_private.scoutbook_verified_matches','SELECT,INSERT,UPDATE,DELETE')
  or has_function_privilege('authenticated','toolbox_private.sync_verified_scoutbook_reports(uuid)','EXECUTE')
  or has_function_privilege('anon','public.upload_toolbox_scoutbook_report(uuid,text,text,uuid)','EXECUTE')
  or has_function_privilege('anon','public.upload_toolbox_scoutbook_mb_report(uuid,text,text,uuid)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.admin'),true);
 d:=public.upload_toolbox_scoutbook_report(u,'fixture.csv',sample,null);rid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>0 or (d->'automation'->>'unmatched_scout_count')::int<>2 then raise exception 'FAIL: never guess a new identity';end if;
 d:=public.upload_toolbox_scoutbook_mb_report(u,'fixture-mb.csv',mb_sample,null);mbid:=(d->>'id')::uuid;
 if (d->'automation'->>'mb_count')::int<>0 or (d->'automation'->>'mb_unmatched_count')::int<>3 then raise exception 'FAIL: unmatched MB';end if;
 one_match:=jsonb_build_array(jsonb_build_object('bsa_id','123456789','scout_id',scout));
 matches:=one_match||jsonb_build_array(jsonb_build_object('bsa_id','987654321','scout_id',other_scout));
 d:=public.publish_toolbox_scoutbook_reports(u,rid,mbid,one_match);
 if (d->>'scout_count')::int<>1 or (d->>'mb_count')::int<>1 or (d->>'mb_unmatched_count')::int<>2 then raise exception 'FAIL: first verification';end if;
 d:=public.upload_toolbox_scoutbook_report(u,'fixture.csv',replace(sample,'01/01/2025','02/01/2025'),rid);rid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>1 or (d->'automation'->>'unmatched_scout_count')::int<>1 then raise exception 'FAIL: remembered match';end if;
 if public.get_toolbox_scoutbook_advancement(u,other_scout) is not null then raise exception 'FAIL: unmatched Scout published';end if;
 d:=public.upload_toolbox_scoutbook_mb_report(u,'fixture-mb.csv',replace(mb_sample,'4, 4b, (1 of 9a, 9b), ','4b, '),mbid);mbid:=(d->>'id')::uuid;
 snapshot:=public.get_toolbox_scoutbook_advancement(u,scout);
 if (d->'automation'->>'mb_count')::int<>1 or snapshot->'mb_progress'->0->>'remaining'<>'4b,' then raise exception 'FAIL: automatic MB update';end if;
 d:=public.preview_toolbox_scoutbook_reports(u,rid);
 if not exists(select 1 from jsonb_array_elements(d->'scouts') x where x->>'bsa_id'='123456789' and x->>'prior_scout_id'=scout::text and (x->>'verified')::boolean) then raise exception 'FAIL: durable preview';end if;
 d:=public.publish_toolbox_scoutbook_reports(u,rid,mbid,matches);
 if (d->>'scout_count')::int<>2 then raise exception 'FAIL: second verification';end if;
 d:=public.upload_toolbox_scoutbook_report(u,'partial.csv',split_part(sample,E'\r\n\r\nFictional Advancement other',1),rid);rid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>1 or public.get_toolbox_scoutbook_advancement(u,other_scout) is null then raise exception 'FAIL: partial report must not erase other Scout';end if;
 d:=public.upload_toolbox_scoutbook_report(u,'full.csv',sample,rid);rid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>2 then raise exception 'FAIL: retain omitted verified link';end if;
 denied:=false;
 begin perform public.upload_toolbox_scoutbook_report(u,'bad.csv','A,B',rid);exception when raise_exception then if sqlerrm<>'Upload a Scoutbook Individual Advancement Record (BIAR) CSV' then raise;end if;denied:=true;end;
 if not denied or (public.get_toolbox_scoutbook_report(u)->>'id')::uuid<>rid then raise exception 'FAIL: invalid upload rollback';end if;
 perform public.clear_toolbox_scoutbook_advancement(u);
 if public.get_toolbox_scoutbook_advancement(u,scout) is not null then raise exception 'FAIL: clear data';end if;
 d:=public.upload_toolbox_scoutbook_mb_report(u,'fixture-mb.csv',mb_sample,mbid);mbid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>2 then raise exception 'FAIL: verified matches survive clear';end if;
 d:=public.publish_toolbox_scoutbook_reports(u,rid,mbid,one_match);
 d:=public.upload_toolbox_scoutbook_report(u,'full.csv',sample,rid);rid:=(d->>'id')::uuid;
 if (d->'automation'->>'scout_count')::int<>1 or public.get_toolbox_scoutbook_advancement(u,other_scout) is not null then raise exception 'FAIL: explicit unmatch stays unpublished';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.parent'),true);
 denied:=false;
 begin perform public.upload_toolbox_scoutbook_report(u,'bad.csv',sample,rid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized automatic upload';end if;
 denied:=false;
 begin perform public.upload_toolbox_scoutbook_mb_report(u,'bad.csv',mb_sample,mbid);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized automatic MB upload';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sb_adv.scout'),true);
 if (select answer from public.toolbox_advancement_answers where unit_id=u and scout_id=scout and rank_name='Scout' and requirement_id='1a')<>'Keep my personal notes' then raise exception 'FAIL: notes overwritten';end if;
end;
$$;
reset role;
rollback;
