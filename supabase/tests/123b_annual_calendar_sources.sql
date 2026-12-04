-- 123B: source registry, secret isolation, ownership and visibility.
begin;
do $$
declare u uuid; a uuid; m uuid; who text; role_code_value text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('sources_test.unit',u::text,true);
 foreach who in array array['admin','admin2','leader','parent','scout','outsider'] loop
  role_code_value:=case when who='admin2' then 'admin' else who end;a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Source '||who);
  perform set_config('sources_test.'||who,a::text,true);
  if who='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Source '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('sources_test.unit')::uuid;r jsonb;secret text:='https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics';denied boolean:=false;
begin
 if has_table_privilege('authenticated','toolbox_private.supplemental_calendar_sources','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.list_toolbox_calendar_sources(uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_calendar_source(uuid,uuid,text,text,text,text,boolean)','EXECUTE') then raise exception 'FAIL: registry grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sources_test.admin'),true);
 r:=public.save_toolbox_calendar_source(u,null,'Fictional public source',secret,'everyone','school',true);
 if r->>'visibility' is distinct from 'everyone' or r::text like '%abcdefghijklmnop%' or r?'feed_url' then raise exception 'FAIL: save exposes secret';end if;
 perform set_config('sources_test.public',r->>'id',true);
 r:=public.save_toolbox_calendar_source(u,null,'Fictional leader source',secret,'adult_leaders','leadership',true);
 perform set_config('sources_test.leaders',r->>'id',true);
 r:=public.save_toolbox_calendar_source(u,null,'Fictional private source',secret,'only_me','other',true);
 perform set_config('sources_test.private',r->>'id',true);
 r:=public.save_toolbox_calendar_source(u,null,'Fictional disabled source',secret,'everyone','holiday',false);
 perform set_config('sources_test.disabled',r->>'id',true);
 r:=public.list_toolbox_calendar_sources_admin(u);
 if jsonb_array_length(r)<>4 or r::text like '%abcdefghijklmnop%' or r::text like '%feed_url%' then raise exception 'FAIL: owner admin list';end if;
 r:=public.list_toolbox_calendar_sources(u);
 if jsonb_array_length(r)<>3 then raise exception 'FAIL: disabled source visible';end if;
 begin perform public.save_toolbox_calendar_source(u,null,'Invalid host','https://127.0.0.1/basic.ics','everyone','other',true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: arbitrary URL accepted';end if;
 denied:=false;
 begin perform public.save_toolbox_calendar_source(u,null,'Invalid credentials','https://calendar.google.com@127.0.0.1/calendar/ical/x/public/basic.ics','everyone','other',true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: deceptive host accepted';end if;
end;$$;
do $$
declare u uuid:=current_setting('sources_test.unit')::uuid;r jsonb; who text; n int; denied boolean; priv uuid:=current_setting('sources_test.private')::uuid;
begin
 foreach who in array array['admin2','leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('sources_test.'||who),true);
  if who='outsider' then
   denied:=false;begin perform public.list_toolbox_calendar_sources(u);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: outsider list';end if;
  else
   r:=public.list_toolbox_calendar_sources(u);n:=case when who in ('admin2','leader') then 2 else 1 end;
   if jsonb_array_length(r)<>n or r::text like '%Fictional private source%' or r::text like '%abcdefghijklmnop%' then raise exception 'FAIL: member visibility %',who;end if;
  end if;
  if who='admin2' then
   r:=public.list_toolbox_calendar_sources_admin(u);
   if jsonb_array_length(r)<>3 or r::text like '%Fictional private source%' or exists(select 1 from jsonb_array_elements(r) e where (e->>'can_manage')::boolean) then raise exception 'FAIL: other admin visibility';end if;
  else
   denied:=false;begin perform public.list_toolbox_calendar_sources_admin(u);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: nonadmin management list %',who;end if;
  end if;
  denied:=false;
  begin perform public.save_toolbox_calendar_source(u,priv,'Attempted disclosure',null,'everyone','other',true);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized sharing edit %',who;end if;
  if who='admin2' and public.remove_toolbox_calendar_source(u,priv) then raise exception 'FAIL: unauthorized deletion';end if;
 end loop;
end;$$;
do $$
declare u uuid:=current_setting('sources_test.unit')::uuid;r jsonb;priv uuid:=current_setting('sources_test.private')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('sources_test.admin'),true);
 r:=public.save_toolbox_calendar_source(u,priv,'Fictional renamed source',null,'adult_leaders','holiday',true);
 if r->>'name' is distinct from 'Fictional renamed source' or r->>'visibility' is distinct from 'adult_leaders' then raise exception 'FAIL: owner edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sources_test.leader'),true);
 r:=public.list_toolbox_calendar_sources(u);
 if jsonb_array_length(r)<>3 then raise exception 'FAIL: updated visibility';end if;
 perform set_config('request.jwt.claim.sub',current_setting('sources_test.admin'),true);
 if not public.remove_toolbox_calendar_source(u,priv) then raise exception 'FAIL: owner remove';end if;
 r:=public.list_toolbox_calendar_sources_admin(u);
 if jsonb_array_length(r)<>3 then raise exception 'FAIL: removed source listed';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('sources_test.unit')::uuid;
begin
 if exists(select 1 from toolbox_private.supplemental_calendar_sources where unit_id=u and id=current_setting('sources_test.private')::uuid) then raise exception 'FAIL: removed source stored';end if;
end;$$;
rollback;
