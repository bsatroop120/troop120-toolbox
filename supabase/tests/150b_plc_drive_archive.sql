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
declare u uuid:=current_setting('plc.archive.unit')::uuid; d jsonb; s jsonb; mid uuid; cfg jsonb; rep jsonb; denied boolean:=false; future_id uuid; future_date date:=(now() at time zone 'America/New_York')::date+7;
begin
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 cfg:=public.get_plc_report_settings(u);
 if (cfg->'config'->>'deadline_days')::integer<>1 then raise exception 'FAIL: default deadline';end if;
 cfg:=public.save_plc_report_settings(u,(cfg->>'version')::integer,jsonb_set(cfg->'config','{templates,general,0}','"Fictional custom question"'));
 s:=public.save_plc_drive_settings(u,0,'folder123456789',true,true);
 perform set_config('plc.archive.token',s->>'connection_key',true);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.scribe'),true);
 d:=public.save_structured_plc_minutes(u,null,null,date '2026-11-01','{"note":"Fictional"}',0);mid:=(d->>'id')::uuid;
 begin perform public.get_plc_report_settings(u);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: non-admin settings access';end if;
 if public.list_plc_report_meetings(u)->0->>'due_on'<>'2026-10-31' then raise exception 'FAIL: report deadline';end if;
 rep:=public.save_structured_plc_report(u,mid,'scribe',null,'[{"text":"Fictional","nothingToReport":false},{"text":"","nothingToReport":false},{"text":"","nothingToReport":false}]',0,true);
 if rep->'questions'->>0<>'Fictional custom question' then raise exception 'FAIL: custom question snapshot';end if;
 if (rep->>'first_submitted_at') is null then raise exception 'FAIL: first submission timestamp';end if;
 d:=public.transition_structured_plc_minutes(u,mid,1,'submit',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.spl'),true);
 d:=public.transition_structured_plc_minutes(u,mid,2,'approve',null);
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.scribe'),true);
 perform public.save_structured_plc_report(u,mid,'historian',null,'[{"text":"Late","nothingToReport":false},{"text":"","nothingToReport":false},{"text":"","nothingToReport":false}]',0,true);
 d:=public.save_structured_plc_minutes(u,null,null,future_date,'{}',0);future_id:=(d->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.admin'),true);
 cfg:=public.get_plc_report_settings(u);
 cfg:=public.save_plc_report_deadline(u,future_id,(cfg->'meetings'->0->>'version')::integer,future_date-3);
 if cfg->'meetings'->0->>'due_on'<>(future_date-3)::text then raise exception 'FAIL: deadline override';end if;
 cfg:=public.save_plc_report_settings(u,(cfg->>'version')::integer,jsonb_set(cfg->'config','{templates,general,0}','"New future question"'));
 perform set_config('request.jwt.claim.sub',current_setting('plc.archive.scribe'),true);
 rep:=public.save_structured_plc_report(u,future_id,'scribe',null,'[{"text":"Fictional","nothingToReport":false},{"text":"","nothingToReport":false},{"text":"","nothingToReport":false}]',0,false);
 if rep->'questions'->>0<>'Fictional custom question' then raise exception 'FAIL: meeting template changed after creation';end if;
end;$$;
reset role;
set local role anon;
do $$
declare j jsonb; denied boolean:=false; count_jobs integer:=0; late_jobs integer:=0; minute_jobs integer:=0;
begin
 begin perform public.claim_plc_drive_job(repeat('0',64));exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid pairing key';end if;
 j:=public.claim_plc_drive_job(current_setting('plc.archive.token'));
 if j->>'folder_id'<>'folder123456789' then raise exception 'FAIL: archive folder';end if;
 if public.finish_plc_drive_job(current_setting('plc.archive.token'),(j->>'id')::uuid,gen_random_uuid(),'file123456789',true) then raise exception 'FAIL: forged lease';end if;
 loop
  exit when j is null;
  if j->>'kind'='minutes' then minute_jobs:=minute_jobs+1;elsif j->>'kind'='report' then count_jobs:=count_jobs+1;else raise exception 'FAIL: unknown job kind';end if;
  if coalesce((j->'payload'->>'late')::boolean,false) then late_jobs:=late_jobs+1;end if;
  if not public.finish_plc_drive_job(current_setting('plc.archive.token'),(j->>'id')::uuid,(j->>'lease_id')::uuid,'file123456789',true) then raise exception 'FAIL: report acknowledgment';end if;
  j:=public.claim_plc_drive_job(current_setting('plc.archive.token'));
 end loop;
 if minute_jobs<>1 or count_jobs<>2 or late_jobs<>1 then raise exception 'FAIL: reports or late archive';end if;
 if public.claim_plc_drive_job(current_setting('plc.archive.token')) is not null then raise exception 'FAIL: completed job retried';end if;
end;$$;
reset role;
rollback;
