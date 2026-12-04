-- 127B: personal filters are account-scoped, validated and never grant access.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('pref_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('pref_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
do $$
begin
 perform set_config('pref_test.year',toolbox_private.annual_scouting_year(now())::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('pref_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics'; v text;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sync','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean)','EXECUTE') then raise exception 'FAIL: sync grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pref_test.admin'),true);
 foreach v in array array['everyone','adult_leaders','only_me','disabled'] loop
  r:=public.save_toolbox_calendar_source(u,null,'Fictional '||v,secret,case when v='disabled' then 'everyone' else v end,'school',v<>'disabled');
  perform set_config('pref_test.'||v,r->>'id',true);
 end loop;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('pref_test.unit')::uuid; a uuid:=current_setting('pref_test.admin')::uuid; scout uuid:=current_setting('pref_test.scout')::uuid; s text:='supplemental:'||current_setting('pref_test.everyone'); priv text:='supplemental:'||current_setting('pref_test.only_me'); r jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_calendar_filter_preferences','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_annual_filter_preferences(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_annual_filter_preference(uuid,uuid,text,text,boolean)','EXECUTE') then raise exception 'FAIL: preference grants';end if;
 perform set_config('request.jwt.claim.sub',scout::text,true);
 r:=public.get_toolbox_annual_filter_preferences(u,scout);
 if r is distinct from '{"hidden_sources":[],"hidden_types":[]}'::jsonb then raise exception 'FAIL: default filters';end if;
 perform public.save_toolbox_annual_filter_preference(u,scout,'source','band',false);
 perform public.save_toolbox_annual_filter_preference(u,scout,'source',s,false);
 perform public.save_toolbox_annual_filter_preference(u,scout,'type','holiday',false);
 r:=public.get_toolbox_annual_filter_preferences(u,scout);
 if r->'hidden_sources' is distinct from jsonb_build_array('band',s) or r->'hidden_types' is distinct from '["holiday"]'::jsonb then raise exception 'FAIL: saved independent choices';end if;
 perform public.save_toolbox_annual_filter_preference(u,scout,'source','band',true);
 r:=public.get_toolbox_annual_filter_preferences(u,scout);
 if r->'hidden_sources' is distinct from jsonb_build_array(s) or r->'hidden_types' is distinct from '["holiday"]'::jsonb then raise exception 'FAIL: one-key update';end if;
 denied:=false;begin perform public.save_toolbox_annual_filter_preference(u,scout,'source',priv,false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized private key';end if;
 denied:=false;begin perform public.get_toolbox_annual_filter_preferences(u,a);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: impersonated read';end if;
 denied:=false;begin perform public.save_toolbox_annual_filter_preference(u,a,'reset',null,null);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: impersonated reset';end if;
 denied:=false;begin perform public.save_toolbox_annual_filter_preference(u,scout,'type','__proto__',false);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid filter';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.get_toolbox_annual_filter_preferences(u,a);
 if r is distinct from '{"hidden_sources":[],"hidden_types":[]}'::jsonb then raise exception 'FAIL: scout preference leaked';end if;
 perform public.save_toolbox_annual_filter_preference(u,a,'source',priv,false);
 perform public.save_toolbox_annual_filter_preference(u,a,'type','school',false);
 perform public.save_toolbox_calendar_source(u,current_setting('pref_test.everyone')::uuid,'Fictional restricted',null,'adult_leaders','school',true);
 perform set_config('request.jwt.claim.sub',scout::text,true);
 r:=public.get_toolbox_annual_filter_preferences(u,scout);
 if r->'hidden_sources' is distinct from '[]'::jsonb or r->'hidden_types' is distinct from '["holiday"]'::jsonb then raise exception 'FAIL: revoked source preference leaked';end if;
 perform public.save_toolbox_annual_filter_preference(u,scout,'reset',null,null);
 r:=public.get_toolbox_annual_filter_preferences(u,scout);
 if r is distinct from '{"hidden_sources":[],"hidden_types":[]}'::jsonb then raise exception 'FAIL: own reset';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.get_toolbox_annual_filter_preferences(u,a);
 if r->'hidden_sources' is distinct from jsonb_build_array(priv) or r->'hidden_types' is distinct from '["school"]'::jsonb then raise exception 'FAIL: another account reset preferences';end if;
 perform public.remove_toolbox_calendar_source(u,current_setting('pref_test.only_me')::uuid);
 r:=public.get_toolbox_annual_filter_preferences(u,a);
 if r->'hidden_sources' is distinct from '[]'::jsonb then raise exception 'FAIL: deleted source preference';end if;
 perform set_config('request.jwt.claim.sub',current_setting('pref_test.outsider'),true);
 denied:=false;begin perform public.get_toolbox_annual_filter_preferences(u,current_setting('pref_test.outsider')::uuid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
end;$$;
reset role;
do $$
begin
 if exists(select 1 from toolbox_private.annual_calendar_filter_preferences where filter_key='supplemental:'||current_setting('pref_test.only_me')) then raise exception 'FAIL: orphaned source preference';end if;
end;$$;
rollback;
