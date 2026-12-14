-- Fictional provider aggregates and access tests in a disposable database.
begin;
do $$
declare u uuid; other_u uuid; a uuid; m uuid; k text; d date:=(now() at time zone 'UTC')::date;
begin
 insert into public.units(name,slug) values('Fictional Providers','fictional-providers') returning id into u;
 insert into public.units(name,slug) values('Fictional Other Providers','fictional-other-providers') returning id into other_u;
 perform set_config('provider_test.unit',u::text,true);
 foreach k in array array['site','delegate','leader','parent','scout','inactive','unverified','other_site'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional '||k);
  insert into public.members(unit_id,display_name,member_type,active)
   values(case when k='other_site' then other_u else u end,'Fictional '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,case when k='other_site' then other_u else u end,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,case when k='other_site' then other_u else u end,
   case when k in ('site','other_site') then 'admin' when k='delegate' then 'unit_admin' when k='parent' then 'parent' when k='scout' then 'scout' else 'leader' end);
  perform set_config('provider_test.'||k,a::text,true);
 end loop;
 insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
 values('github',d,now(),jsonb_build_object('day',d,'measured_at',now(),'repository_kb',100)),
 ('github',d-1,now()-interval '1 day',jsonb_build_object('day',d-1,'measured_at',now()-interval '1 day','repository_kb',90)),
 ('brevo',d,now(),jsonb_build_object('day',d,'measured_at',now(),'remaining',42)),
 ('cloudflare',d,now(),jsonb_build_object('day',d,'measured_at',now(),'http_status',200));
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('provider_test.unit')::uuid; k text; denied boolean; j jsonb;
begin
 if has_table_privilege('authenticated','toolbox_private.provider_health_daily','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','toolbox_private.provider_health_daily','SELECT')
 or has_table_privilege('service_role','toolbox_private.provider_health_daily','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_provider_health(uuid)','EXECUTE')
 or has_function_privilege('service_role','public.get_toolbox_provider_health(uuid)','EXECUTE')
 then raise exception 'FAIL: provider aggregate privilege boundary';end if;
 foreach k in array array['leader','parent','scout','inactive','unverified','other_site'] loop
  perform set_config('request.jwt.claim.sub',current_setting('provider_test.'||k),true);
  denied:=false;begin perform public.get_toolbox_provider_health(u);exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized provider read %',k;end if;
 end loop;
 foreach k in array array['site','delegate'] loop
  perform set_config('request.jwt.claim.sub',current_setting('provider_test.'||k),true);
  j:=public.get_toolbox_provider_health(u);
  if jsonb_array_length(j->'github'->'history')<>2 or j->'brevo'->>'remaining'<>'42'
     or j->'cloudflare'->>'http_status'<>'200' or j->'supabase'<>'null'::jsonb
  then raise exception 'FAIL: provider aggregate result %',k;end if;
 end loop;
end;$$;
reset role;
rollback;
