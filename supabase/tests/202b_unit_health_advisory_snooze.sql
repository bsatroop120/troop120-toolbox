-- Rollback-only fictional units, administrators and collector samples.
begin;
do $$
declare u uuid; other_u uuid; a uuid; m uuid; k text; d date:=(now() at time zone 'UTC')::date;
 revision text:=to_char((now()-interval '1 hour') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
 insert into public.units(name,slug) values('Fictional Snooze Unit','fictional-snooze') returning id into u;
 insert into public.units(name,slug) values('Fictional Other Snooze Unit','fictional-other-snooze') returning id into other_u;
 perform set_config('snooze_test.unit',u::text,true);
 perform set_config('snooze_test.other_unit',other_u::text,true);
 perform set_config('snooze_test.episode','incident0001:'||revision,true);
 foreach k in array array['site','delegate','leader','parent','scout','inactive','unverified','other_site'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional '||k);
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when k='other_site' then other_u else u end,'Fictional '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,case when k='other_site' then other_u else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,case when k='other_site' then other_u else u end,
   case when k in ('site','other_site','inactive','unverified') then 'admin' when k='delegate' then 'unit_admin' when k='parent' then 'parent' when k='scout' then 'scout' else 'leader' end);
  perform set_config('snooze_test.'||k,a::text,true);
 end loop;
 insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics) values('cloudflare',d,now(),
  jsonb_build_object('day',d,'measured_at',now(),'http_status',200,'dns_ok',true,'tls_ok',true,'domain_configured',true,
   'deploy_status','success','deploy_sync','in_sync','pages_status','operational','cdn_status','operational','service_status','minor',
   'advisories',jsonb_build_array(jsonb_build_object('incident_id','incident0001','episode_id','incident0001:'||revision,
     'updated_at',revision,'title','Fictional Workers advisory','impact','minor','affects_monitored_service',false))));
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid; other_u uuid:=current_setting('snooze_test.other_unit')::uuid;
 e text:=current_setting('snooze_test.episode'); k text; j jsonb; denied boolean; v_start timestamptz; minutes integer;
begin
 if has_table_privilege('authenticated','toolbox_private.health_advisory_snoozes','SELECT,INSERT,UPDATE,DELETE')
  or has_table_privilege('anon','toolbox_private.health_advisory_snoozes','SELECT')
  or has_table_privilege('service_role','toolbox_private.health_advisory_snoozes','SELECT,INSERT,UPDATE,DELETE')
  or has_function_privilege('anon','public.get_toolbox_health_advisory_snoozes(uuid)','EXECUTE')
  or has_function_privilege('service_role','public.save_toolbox_health_advisory_snooze(uuid,text,text,text,text,integer,timestamptz,timestamptz)','EXECUTE')
 then raise exception 'FAIL: snooze privileges'; end if;
 foreach k in array array['leader','parent','scout','inactive','unverified','other_site'] loop
  perform set_config('request.jwt.claim.sub',current_setting('snooze_test.'||k),true);
  denied:=false;begin perform public.get_toolbox_health_advisory_snoozes(u);exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized read %',k;end if;
  denied:=false;begin perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',60,null,null);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized write %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.site'),true);
 foreach minutes in array array[0,59,43201] loop
  denied:=false;begin perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',minutes,null,null);
  exception when invalid_parameter_value then denied:=true;end;
  if not denied then raise exception 'FAIL: invalid duration';end if;
 end loop;
 denied:=false;begin perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',null,now()+interval '31 days',null);
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: overlong custom duration';end if;
 denied:=false;begin perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001','forged-episode','snooze',60,null,null);
 exception when invalid_parameter_value then denied:=true;end;
 if not denied then raise exception 'FAIL: fabricated advisory';end if;
 perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',60,null,null);
 j:=public.get_toolbox_health_advisory_snoozes(u);
 if jsonb_array_length(j->'history')<>1 or j->'history'->0->>'actor_label'<>'Fictional site' or jsonb_array_length(j->'records')<>1 then raise exception 'FAIL: active snooze and audit actor';end if;
 perform set_config('snooze_test.start',j->'records'->0->>'snoozed_at',true);
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.other_site'),true);
 j:=public.get_toolbox_health_advisory_snoozes(other_u);
 if jsonb_array_length(j->'records')<>0 or jsonb_array_length(j->'history')<>0 then raise exception 'FAIL: unit isolation';end if;
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.delegate'),true);
 denied:=false;begin perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',1440,null,null);
 exception when serialization_failure then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate concurrent snooze';end if;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid; e text:=current_setting('snooze_test.episode'); j jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.delegate'),true);
 j:=public.get_toolbox_health_advisory_snoozes(u);
 if jsonb_array_length(j->'records')<>1 or j->'records'->0->>'snoozed_by_label'<>'Fictional site' then raise exception 'FAIL: shared snooze';end if;
 perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'unsnooze',null,null,current_setting('snooze_test.start')::timestamptz);
 j:=public.get_toolbox_health_advisory_snoozes(u);
 if jsonb_array_length(j->'records')<>0 or jsonb_array_length(j->'history')<>2 or j->'history'->0->>'action'<>'system_health.advisory_unsnoozed'
 then raise exception 'FAIL: delegated unsnooze/history';end if;
 perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',null,now()+interval '2 days',null);
end;$$;
reset role;
-- The collector upserts only the newest same-day measurement. Healthy updates
-- preserve a multi-day snooze, while a collection gap revokes it.
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid;
 latest toolbox_private.provider_health_daily%rowtype;
 midnight timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
 previous timestamptz:=midnight-interval '1 second'; sample_time timestamptz;
begin
 select * into strict latest from toolbox_private.provider_health_daily where provider='cloudflare';
 sample_time:=greatest(midnight,latest.measured_at-interval '1 minute');
 update toolbox_private.provider_health_daily set measured_at=sample_time,
  metrics=jsonb_set(latest.metrics,'{measured_at}',to_jsonb(sample_time)) where provider='cloudflare';
 insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
 values(latest.provider,latest.day,latest.measured_at,latest.metrics)
 on conflict(provider,day) do update set measured_at=excluded.measured_at,metrics=excluded.metrics
 where excluded.measured_at>=provider_health_daily.measured_at;
 if not exists(select 1 from toolbox_private.health_advisory_snoozes where unit_id=u and revoked_at is null)
  then raise exception 'FAIL: same-day update invalidated snooze';end if;

 -- Backfill while today's reading exists, then replay today's first sample.
 -- A real UTC rollover preserves the record if its interval is within 12 hours.
 insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
 values('cloudflare',latest.day-1,previous,latest.metrics||jsonb_build_object('day',latest.day-1,'measured_at',previous));
 delete from toolbox_private.provider_health_daily where provider='cloudflare' and day=latest.day;
 insert into toolbox_private.provider_health_daily select latest.*;
 if exists(select 1 from toolbox_private.health_advisory_snoozes where unit_id=u and revoked_at is null)
    is distinct from (latest.measured_at<=previous+interval '12 hours')
  then raise exception 'FAIL: UTC rollover snooze continuity';end if;
 delete from toolbox_private.provider_health_daily where provider='cloudflare' and day<latest.day;
end;$$;
-- Collector changes cannot revive a snooze, even if a provider reuses a revision.
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid; j jsonb;
begin
 select metrics into j from toolbox_private.provider_health_daily where provider='cloudflare';
 update toolbox_private.provider_health_daily set metrics=jsonb_set(metrics,'{advisories,0,impact}','"critical"') where provider='cloudflare';
 if exists(select 1 from toolbox_private.health_advisory_snoozes where unit_id=u and revoked_at is null) then raise exception 'FAIL: escalation invalidation';end if;
 update toolbox_private.provider_health_daily set metrics=j where provider='cloudflare';
 if not exists(select 1 from public.audit_logs where unit_id=u and action='system_health.advisory_invalidated') then raise exception 'FAIL: automatic audit event';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid; e text:=current_setting('snooze_test.episode'); j jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.site'),true);
 j:=public.get_toolbox_health_advisory_snoozes(u);
 if jsonb_array_length(j->'records')<>0 then raise exception 'FAIL: snooze resurrected';end if;
 perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',e,'snooze',10080,null,null);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid; j jsonb;
 latest toolbox_private.provider_health_daily%rowtype;
begin
 select * into strict latest from toolbox_private.provider_health_daily where provider='cloudflare';
 insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
 values('cloudflare',latest.day-2,latest.measured_at-interval '48 hours',
  latest.metrics||jsonb_build_object('day',latest.day-2,'measured_at',latest.measured_at-interval '48 hours'));
 delete from toolbox_private.provider_health_daily where provider='cloudflare' and day=latest.day;
 insert into toolbox_private.provider_health_daily select latest.*;
 if exists(select 1 from toolbox_private.health_advisory_snoozes where unit_id=u and revoked_at is null) then
  raise exception 'FAIL: collection gap did not revoke active snooze';
 end if;
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.site'),true);
 perform public.save_toolbox_health_advisory_snooze(u,'cloudflare','incident0001',current_setting('snooze_test.episode'),'snooze',10080,null,null);
 update toolbox_private.health_advisory_snoozes set snoozed_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where unit_id=u;
 select metrics into j from toolbox_private.provider_health_daily where provider='cloudflare' order by day desc limit 1;
 if exists(select 1 from toolbox_private.snoozable_cloudflare_advisories(j,now()-interval '13 hours',now())) then raise exception 'FAIL: stale reading eligible';end if;
 if exists(select 1 from toolbox_private.snoozable_cloudflare_advisories(jsonb_set(j,'{dns_ok}','false'),now(),now())) then raise exception 'FAIL: failed DNS eligible';end if;
 if exists(select 1 from toolbox_private.snoozable_cloudflare_advisories(jsonb_set(j,'{advisories,0,affects_monitored_service}','null'),now(),now())) then raise exception 'FAIL: unknown scope eligible';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('snooze_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('snooze_test.delegate'),true);
 if jsonb_array_length(public.get_toolbox_health_advisory_snoozes(u)->'records')<>0 then raise exception 'FAIL: expired snooze visible';end if;
end;$$;
reset role;
rollback;
