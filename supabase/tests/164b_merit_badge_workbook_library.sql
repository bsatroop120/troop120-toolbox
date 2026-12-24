-- Fictional, isolated regression: preserve every old note ID and value.
begin;
do $$
declare u uuid; s uuid; a uuid; m uuid; parent uuid; other uuid; outsider uuid; staff uuid; w uuid; w2 uuid; r uuid; e public.toolbox_merit_badge_library_editions%rowtype; label text;
begin
 select id into strict u from public.units where slug='troop-120';
 select * into strict e from public.toolbox_merit_badge_library_editions where unit_id=u and badge_key='first-aid' and effective_from like '2022%' ;
 select id into s from public.members where false;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional library Scout','youth',true) returning id into s;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional library other Scout','youth',true) returning id into other;
 foreach a in array array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()] loop
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional test user');
  if parent is null then
   parent:=a;
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional library parent','adult',true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'parent');
   insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,m,s,'parent');
  elsif staff is null then
   staff:=a;
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional library leader','adult',true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'leader');
  else outsider:=a;end if;
 end loop;
 -- A prior report-only workbook used storage ID 1 for a different requirement.
 label:=e.requirements->1->>'number';
 if label='1' then raise exception 'FAIL: fixture must exercise storage ID collision';end if;
 insert into public.toolbox_scoutbook_mb_reports(unit_id,filename,csv_text,row_count,column_count)
 values(u,'fictional.csv','fictional,data',1,2) returning id into r;
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 values(u,s,'123456789',gen_random_uuid(),now(),jsonb_build_object('mb_report_id',r,'mb_progress',jsonb_build_array(jsonb_build_object('badge_name','First Aid','edition_year',2022,'remaining',label))));
 insert into public.toolbox_merit_badge_workbooks(unit_id,scout_id,badge_key,title,edition,effective_from,source_url,requirements)
 values(u,s,'first-aid','First Aid','first-aid-report-codes-2022','2022',e.source_url,
 jsonb_build_array(jsonb_build_object('id','1','number',label,'depth',0,'hint','Saved report-only requirement'))) returning id into w;
 insert into public.toolbox_merit_badge_answers(workbook_id,unit_id,scout_id,requirement_id,answer,version)
 values(w,u,s,'1','Fictional original note',7);
 -- Simulate an existing workbook whose once-valid report is no longer available.
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 values(u,other,'123456788',gen_random_uuid(),now(),jsonb_build_object('mb_report_id',r,'mb_progress',jsonb_build_array(jsonb_build_object('badge_name','First Aid','edition_year',2022,'remaining','999x'))));
 insert into public.toolbox_merit_badge_workbooks(unit_id,scout_id,badge_key,title,edition,effective_from,source_url,requirements)
 values(u,other,'first-aid','First Aid','first-aid-report-codes-2022','2022',e.source_url,
 jsonb_build_array(jsonb_build_object('id','1','number','999x','depth',0,'hint','Unmatched requirement'))) returning id into w2;
 delete from public.toolbox_scoutbook_advancement where unit_id=u and scout_id=other;
 perform set_config('mbr.u',u::text,true);perform set_config('mbr.s',s::text,true);perform set_config('mbr.other',other::text,true);perform set_config('mbr.w',w::text,true);perform set_config('mbr.w2',w2::text,true);
 perform set_config('mbr.parent',parent::text,true);perform set_config('mbr.staff',staff::text,true);perform set_config('mbr.outsider',outsider::text,true);perform set_config('mbr.label',label,true);perform set_config('mbr.count',jsonb_array_length(e.requirements)::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('mbr.u')::uuid; s uuid:=current_setting('mbr.s')::uuid; w uuid:=current_setting('mbr.w')::uuid;
 other uuid:=current_setting('mbr.other')::uuid; w2 uuid:=current_setting('mbr.w2')::uuid; d jsonb; again jsonb; denied boolean; v integer; new_id text;
begin
 if has_function_privilege('anon','public.get_toolbox_merit_badge_workbook_library(uuid,uuid,uuid,boolean)','EXECUTE') or
 has_function_privilege('authenticated','toolbox_private.mb_workbook_library_plan(public.toolbox_merit_badge_workbooks)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbr.outsider'),true);
 denied:=false;begin perform public.get_toolbox_merit_badge_workbook_library(u,s,w,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbr.staff'),true);
 d:=public.get_toolbox_merit_badge_workbook_library(u,s,w,false);
 if d->>'state'<>'ready' or jsonb_array_length(d->'requirements')<>current_setting('mbr.count')::int then raise exception 'FAIL: staff full edition read';end if;
 if not exists(select 1 from public.toolbox_merit_badge_workbooks where id=w and edition='first-aid-report-codes-2022') then raise exception 'FAIL: staff read mutated workbook';end if;
 denied:=false;begin perform public.get_toolbox_merit_badge_workbook_library(u,s,w,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: staff repair';end if;
 d:=public.get_toolbox_merit_badge_workbook_library(u,other,w2,false);
 if d->>'state'<>'review' then raise exception 'FAIL: missing report was guessed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('mbr.parent'),true);
 denied:=false;begin perform public.get_toolbox_merit_badge_workbook_library(u,other,w2,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-family read';end if;
 d:=public.get_toolbox_merit_badge_workbook_library(u,s,w,true);
 if d->>'state'<>'ready' or d->>'edition' not like 'first-aid-2022%' or jsonb_array_length(d->'requirements')<>current_setting('mbr.count')::int then raise exception 'FAIL: repair exact older edition';end if;
 if not exists(select 1 from jsonb_array_elements(d->'requirements') q where q->>'number'=current_setting('mbr.label') and q->>'note_id'='1') then raise exception 'FAIL: note identity changed';end if;
 if not exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w and requirement_id='1' and answer='Fictional original note' and version=7) then raise exception 'FAIL: original note lost';end if;
 select q->>'note_id' into strict new_id from jsonb_array_elements(d->'requirements') q where q->>'id'='1';
 if new_id='1' or new_id is null then raise exception 'FAIL: old storage ID reused';end if;
 perform public.save_toolbox_merit_badge_answer(u,s,w,new_id,'Fictional new requirement note',0);
 again:=public.get_toolbox_merit_badge_workbook_library(u,s,w,true);
 if again is distinct from d then raise exception 'FAIL: repair not idempotent';end if;
 if not exists(select 1 from public.toolbox_merit_badge_answers where workbook_id=w and requirement_id=new_id and answer='Fictional new requirement note') then raise exception 'FAIL: new requirement not editable';end if;
end;$$;
reset role;
rollback;
