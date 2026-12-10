begin;
do $$
declare u uuid; guardian uuid; actor uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional PLC Guardian','adult') returning id into guardian;
 foreach mode in array array['admin','scribe','spl'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional Archive '||mode);
  insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Archive '||mode,case when mode='admin' then 'adult' else 'youth' end) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  if exists(select 1 from public.members where unit_id=u and id=m and active and member_type='youth') then
   insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,guardian,m,'guardian');
   insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version) values(u,guardian,m,'confirmed','scout-account-pilot-v1');
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='admin' then 'admin' else 'scout' end);
  if mode<>'admin' then insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes) values(u,m,case when mode='spl' then 'senior-patrol-leader' else 'scribe' end,case when mode='scribe' then array['historian'] else array[]::text[] end);end if;
  perform set_config('plc.archive.'||mode,actor::text,true);
 end loop;
 perform set_config('plc.archive.unit',u::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.archive.unit')::uuid; d jsonb; mid uuid; keep_id uuid; rows jsonb; denied boolean; t text;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 t:=public.save_plc_drive_settings(u,0,'folder123456789',true,true)->>'connection_key';
 perform set_config('plc.archive.token',t,true);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.scribe'),true);
 d:=public.save_structured_plc_minutes(u,null,'testAgenda123456',date '2026-11-01','{}',0);mid:=(d->>'id')::uuid;
 perform set_config('plc.cleanup.id',mid::text,true);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-11-02','{}',0);keep_id:=(d->>'id')::uuid;
 perform set_config('plc.cleanup.keep',keep_id::text,true);
 perform public.save_structured_plc_report(u,mid,'scribe',null,'[{"text":"Test","nothingToReport":false},{"text":"","nothingToReport":false},{"text":"","nothingToReport":false}]',0,true);
 denied:=false;begin perform public.list_admin_plc_minutes(u,0);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: Scout could list admin minutes';end if;
 denied:=false;begin perform public.delete_admin_plc_minutes(u,mid,1,'DELETE 2026-11-01',true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: Scout could delete';end if;
 perform public.transition_structured_plc_minutes(u,mid,1,'submit',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.spl'),true);
 perform public.transition_structured_plc_minutes(u,mid,2,'approve',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 rows:=public.list_admin_plc_minutes(u,0);
 if not exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=mid::text and x->>'status'='approved' and (x->>'report_count')::integer=1 and (x->>'archive_count')::integer=2) then raise exception 'FAIL: cleanup metadata';end if;
 denied:=false;begin perform public.delete_admin_plc_minutes(u,mid,2,'DELETE 2026-11-01',true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;begin perform public.delete_admin_plc_minutes(u,mid,3,'DELETE wrong',true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: wrong confirmation';end if;
 denied:=false;begin perform public.delete_admin_plc_minutes(gen_random_uuid(),mid,3,'DELETE 2026-11-01',true);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: cross-unit deletion';end if;
 denied:=false;begin perform public.delete_admin_plc_minutes(u,mid,3,'DELETE 2026-11-01',false);exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: archive acknowledgment';end if;
end;$$;
reset role;
set local role anon;
do $$
declare j jsonb;
begin
 j:=public.claim_plc_drive_job(current_setting('plc.archive.token'));
 if j is null then raise exception 'FAIL: no archive job';end if;
 perform set_config('plc.cleanup.job',j::text,true);
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.archive.unit')::uuid; mid uuid:=current_setting('plc.cleanup.id')::uuid; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 begin perform public.delete_admin_plc_minutes(u,mid,3,'DELETE 2026-11-01',true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: claimed archive job deleted';end if;
end;$$;
reset role;
set local role anon;
do $$
declare j jsonb:=current_setting('plc.cleanup.job')::jsonb;
begin
 if not public.finish_plc_drive_job(current_setting('plc.archive.token'),(j->>'id')::uuid,(j->>'lease_id')::uuid,'testFile123456789',true) then raise exception 'FAIL: archive acknowledgment';end if;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('plc.archive.unit')::uuid; mid uuid:=current_setting('plc.cleanup.id')::uuid; keep_id uuid:=current_setting('plc.cleanup.keep')::uuid; rows jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 rows:=public.list_admin_plc_minutes(u,0);
 if not exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=mid::text and x->'archive_files' @> '["testFile123456789"]'::jsonb) then raise exception 'FAIL: missing archive link';end if;
 if not public.delete_admin_plc_minutes(u,mid,3,'DELETE 2026-11-01',true) then raise exception 'FAIL: deletion';end if;
 rows:=public.list_admin_plc_minutes(u,0);
 if exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=mid::text) or not exists(select 1 from jsonb_array_elements(rows) x where x->>'id'=keep_id::text) then raise exception 'FAIL: list scoping';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.scribe'),true);
 if jsonb_array_length(public.get_structured_plc_minutes(u,mid))<>0 then raise exception 'FAIL: removed minutes still visible';end if;
end;$$;
reset role;
do $$
declare mid uuid:=current_setting('plc.cleanup.id')::uuid; keep_id uuid:=current_setting('plc.cleanup.keep')::uuid;
begin
 if exists(select 1 from toolbox_private.plc_minutes_documents where id=mid) or exists(select 1 from toolbox_private.plc_minutes_revisions where minutes_id=mid) or exists(select 1 from toolbox_private.plc_reports where minutes_id=mid) or exists(select 1 from toolbox_private.plc_report_snapshots where minutes_id=mid) or exists(select 1 from toolbox_private.plc_drive_jobs where minutes_id=mid) or exists(select 1 from toolbox_private.plc_report_meeting_config where minutes_id=mid) then raise exception 'FAIL: dependent records remain';end if;
 if not exists(select 1 from toolbox_private.plc_minutes_documents where id=keep_id) or not exists(select 1 from public.audit_logs where entity_id=mid and action='plc_minutes.admin_delete') then raise exception 'FAIL: separate meeting or audit event';end if;
 if has_function_privilege('anon','public.delete_admin_plc_minutes(uuid,uuid,integer,text,boolean)','execute') or has_function_privilege('anon','public.list_admin_plc_minutes(uuid,integer)','execute') then raise exception 'FAIL: anonymous permission';end if;
end;$$;
rollback;
