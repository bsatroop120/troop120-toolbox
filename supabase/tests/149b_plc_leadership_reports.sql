begin;
do $$
declare u uuid; guardian uuid; actor uuid; m uuid; mode text; category uuid; grp uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional PLC Guardian','adult') returning id into guardian;
 foreach mode in array array['scribe','spl','historian','other'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional Report '||mode);
  insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Report '||mode,'youth') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  if exists(select 1 from public.members where unit_id=u and id=m and active and member_type='youth') then
   insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,m,'guardian');
   insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,m,'confirmed','scout-account-pilot-v1');
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'scout');
  if mode<>'other' then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
    values(u,m,case mode when 'spl' then 'senior-patrol-leader' else mode end,case when mode='historian' then array['quartermaster','troop-guide'] else array[]::text[] end);
  end if;
  perform set_config('plc.report.'||mode,actor::text,true);
 end loop;
 select id into strict category from toolbox_private.qm_categories where unit_id=u and name='Tents';
 insert into toolbox_private.qm_groups(unit_id,category_id,name) values(u,category,'Fictional missing tent') returning id into grp;
 insert into toolbox_private.qm_assets(unit_id,group_id,asset_id,status,condition) values(u,grp,'PLC-FIXTURE-001','missing','good');
 perform set_config('plc.report.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.report.unit')::uuid; d jsonb; report jsonb; mid uuid; denied boolean;
 blank jsonb:='[{"text":"","nothingToReport":false},{"text":" ","nothingToReport":false},{"text":"","nothingToReport":false}]';
 valid jsonb:='[{"text":"","nothingToReport":false},{"text":"Fictional concern","nothingToReport":false},{"text":"","nothingToReport":false}]';
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.scribe'),true);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-11-01','{}',0);mid:=(d->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.historian'),true);
 if jsonb_array_length(public.list_plc_report_meetings(u))<>1 or (public.list_plc_report_meetings(u)->0 ? 'content') then raise exception 'FAIL: report meeting selection scope';end if;
 denied:=false;
 begin perform public.save_structured_plc_report(u,mid,'historian',null,blank,0,true); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: empty submission';end if;
 report:=public.save_structured_plc_report(u,mid,'historian',null,blank,0,false);
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.spl'),true);
 if jsonb_array_length(public.get_structured_plc_reports(u,mid))<>0 then raise exception 'FAIL: draft visible to SPL';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.historian'),true);
 report:=public.save_structured_plc_report(u,mid,'historian',null,valid,1,true);
 report:=public.save_structured_plc_report(u,mid,'quartermaster',null,valid,0,true);
 report:=public.save_structured_plc_report(u,mid,'troop-guide',null,blank,0,false);
 if jsonb_array_length(public.get_plc_equipment_data(u,mid)->'current_exceptions')<>1 then raise exception 'FAIL: inventory data';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.scribe'),true);
 d:=public.transition_structured_plc_minutes(u,mid,1,'submit',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.spl'),true);
 d:=public.transition_structured_plc_minutes(u,mid,2,'approve',null);
 if jsonb_array_length(public.get_structured_plc_report_snapshots(u,mid,3))<>2 then raise exception 'FAIL: approval snapshot';end if;
 if not exists(select 1 from jsonb_array_elements(public.get_structured_plc_report_snapshots(u,mid,3)) x where x->>'position_code'='quartermaster' and jsonb_array_length(x->'equipment_data'->'current_exceptions')=1) then raise exception 'FAIL: inventory snapshot';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.historian'),true);
 denied:=false;
 if jsonb_array_length(public.get_structured_plc_report_snapshots(u,mid,3))<>2 then raise exception 'FAIL: author snapshot visibility';end if;
 begin perform public.save_structured_plc_report(u,mid,'historian',null,valid,2,true); exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: approved report changed';end if;
 report:=public.save_structured_plc_report(u,mid,'troop-guide',null,valid,1,true);
 if (report->>'late')::boolean is distinct from true then raise exception 'FAIL: late report';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.spl'),true);
 if jsonb_array_length(public.get_structured_plc_report_snapshots(u,mid,3))<>2 then raise exception 'FAIL: late report changed approved snapshot';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.report.other'),true);
 if jsonb_array_length(public.get_structured_plc_reports(u,mid))<>0 then raise exception 'FAIL: unrelated Scout sees reports';end if;
 denied:=false;
 begin perform public.list_plc_report_meetings(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unassigned report meeting access';end if;
end;$$;
reset role;
rollback;
