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
set local role authenticated;
do $$
declare u uuid:=current_setting('pref_test.unit')::uuid; a uuid:=current_setting('pref_test.scout')::uuid;
  other uuid:=current_setting('pref_test.parent')::uuid;
begin
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_toolbox_annual_filter_preference(u,a,'source','us-holidays',false);
  if public.get_toolbox_annual_filter_preferences_with_holidays(u,a)->'hidden_sources' is distinct from '["us-holidays"]'::jsonb
    or public.get_toolbox_annual_filter_preferences(u,a)->'hidden_sources' is distinct from '[]'::jsonb then
    raise exception 'FAIL: builtin preference or legacy compatibility';
  end if;
  perform set_config('request.jwt.claim.sub',other::text,true);
  if public.get_toolbox_annual_filter_preferences_with_holidays(u,other)->'hidden_sources' is distinct from '[]'::jsonb then
    raise exception 'FAIL: another account inherited a holiday preference';
  end if;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_toolbox_annual_filter_preference(u,a,'reset',null,null);
  if public.get_toolbox_annual_filter_preferences_with_holidays(u,a)->'hidden_sources' is distinct from '[]'::jsonb then
    raise exception 'FAIL: resetting holiday preference';
  end if;
end;
$$;
reset role;
rollback;
