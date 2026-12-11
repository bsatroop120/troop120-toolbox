-- Fictional data only; rollback. Run only in disposable PostgreSQL.
begin;
do $$
declare
 u uuid; other_u uuid; a uuid; m uuid; k text;
begin
 insert into public.units(name,slug) values('Fictional Health Unit','fictional-health-unit') returning id into u;
 insert into public.units(name,slug) values('Fictional Health Other','fictional-health-other') returning id into other_u;
 perform set_config('health_test.unit',u::text,true);
 perform set_config('health_test.other',other_u::text,true);
 foreach k in array array['site','second_site','candidate','leader','parent','scout','inactive','unverified','other_site'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',
   case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional '||k);
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when k='other_site' then other_u else u end,'Fictional '||k,
    case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id)
   values(a,case when k='other_site' then other_u else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,case when k='other_site' then other_u else u end,
    case when k in ('site','second_site','other_site') then 'admin' when k='parent' then 'parent'
     when k='scout' then 'scout' else 'leader' end);
  perform set_config('health_test.'||k,a::text,true);
  perform set_config('health_test.member_'||k,m::text,true);
 end loop;
end;$$;
-- Synthetic, transaction-scoped capacity rows. No hosted measurements changed.
do $$ declare u uuid:=current_setting('health_test.unit')::uuid; d date:=(now() at time zone 'UTC')::date; s jsonb;
begin
 s:=toolbox_private.measure_system_health_capacity();
 if (s->>'database_bytes')::bigint<=0 or jsonb_typeof(s->'breakdown')<>'object' then raise exception 'FAIL: capacity measure';end if;
 perform toolbox_private.capture_system_health_capacity();perform toolbox_private.capture_system_health_capacity();
 if (select count(*) from toolbox_private.system_health_daily where day=d)<>1 then raise exception 'FAIL: daily idempotence';end if;
 if to_regclass('cron.job') is not null then
  if not exists(select 1 from cron.job where jobname='basecamp-system-health-capacity' and active and schedule='15 6 * * *') then raise exception 'FAIL: capacity schedule';end if;
 end if;
 insert into public.user_roles(profile_id,unit_id,role_code) values(current_setting('health_test.candidate')::uuid,u,'unit_admin');
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'members',false) on conflict(unit_id,permission_code) do update set enabled=false;
 delete from toolbox_private.system_health_daily;
 insert into toolbox_private.system_health_daily(day,measured_at,database_bytes,storage_bytes,breakdown)
 values(d,now(),400000000,500000000,'{"other_application":100000000,"system_other":300000000}'),
 (d-29,now()-interval '29 days',300000000,null,'{}'),(d-89,now()-interval '89 days',250000000,0,'{}'),(d-364,now()-interval '364 days',100000000,0,'{}'),(d-365,now()-interval '365 days',90000000,0,'{}');
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('health_test.unit')::uuid; k text; denied boolean; j jsonb;
begin
 if has_table_privilege('authenticated','toolbox_private.system_health_daily','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated','toolbox_private.system_health_capacity_settings','SELECT,UPDATE')
 or has_function_privilege('anon','public.get_toolbox_system_health(uuid,integer)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.capture_system_health_capacity()','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.measure_system_health_capacity()','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.install_system_health_capacity_cron()','EXECUTE') then raise exception 'FAIL: health privilege boundary';end if;
 foreach k in array array['leader','parent','scout','inactive','unverified','other_site'] loop
  perform set_config('request.jwt.claim.sub',current_setting('health_test.'||k),true);
  denied:=false;begin perform public.get_toolbox_system_health(u,30);exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized health read %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('health_test.candidate'),true);
 j:=public.get_toolbox_system_health(u,30);
 if j->>'can_edit'<>'false' or j->'settings'->>'warning_percent'<>'75' or j->'sample'->>'database_bytes'<>'400000000' or jsonb_array_length(j->'history')<>2 then raise exception 'FAIL: delegated health view';end if;
 if jsonb_array_length(public.get_toolbox_system_health(u,90)->'history')<>3 or jsonb_array_length(public.get_toolbox_system_health(u,365)->'history')<>4 or jsonb_array_length(public.get_toolbox_system_health(u,0)->'history')<>0 then raise exception 'FAIL: history range';end if;
 denied:=false;begin perform public.save_toolbox_system_health_thresholds(u,0,70,85);exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'FAIL: delegated threshold write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('health_test.site'),true);
 if public.get_toolbox_system_health(u,0)->>'can_edit'<>'true' then raise exception 'FAIL: site edit capability';end if;
 denied:=false;begin perform public.save_toolbox_system_health_thresholds(u,0,90,80);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid thresholds';end if;
 j:=public.save_toolbox_system_health_thresholds(u,0,70,85);
 if j->>'revision'<>'1' or j->>'warning_percent'<>'70' then raise exception 'FAIL: site threshold save';end if;
 denied:=false;begin perform public.save_toolbox_system_health_thresholds(u,0,71,86);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale revision';end if;
 perform set_config('request.jwt.claim.sub',current_setting('health_test.candidate'),true);
 if public.get_toolbox_system_health(u,0)->'settings'->>'critical_percent'<>'85' then raise exception 'FAIL: effective thresholds';end if;
end;$$;
reset role;
do $$ begin
 if not exists(select 1 from public.audit_logs where unit_id=current_setting('health_test.unit')::uuid and actor_profile_id=current_setting('health_test.site')::uuid and action='system_health.thresholds_updated' and details->'current'->>'revision'='1') then raise exception 'FAIL: threshold audit';end if;
end;$$;
rollback;
