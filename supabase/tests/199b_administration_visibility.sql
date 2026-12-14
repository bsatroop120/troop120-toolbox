begin;
do $$
declare unit_a uuid; unit_b uuid; actor uuid; member_id uuid; kind text; unit_id uuid;
begin
  insert into public.units(name,slug) values('Navigation fixture A','fictional-nav-a') returning id into unit_a;
  insert into public.units(name,slug) values('Navigation fixture B','fictional-nav-b') returning id into unit_b;
  perform set_config('nav.a',unit_a::text,true);
  perform set_config('nav.b',unit_b::text,true);
  foreach kind in array array['admin_a','admin_b','parent_a'] loop
    unit_id:=case when kind='admin_b' then unit_b else unit_a end;
    actor:=gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
    insert into public.profiles(id,display_name) values(actor,'Navigation fixture');
    insert into public.members(unit_id,display_name,member_type,active)
      values(unit_id,'Navigation fixture','adult',true) returning id into member_id;
    insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,unit_id,member_id);
    insert into public.user_roles(profile_id,unit_id,role_code)
      values(actor,unit_id,case when kind='parent_a' then 'parent' else 'admin' end);
    perform set_config('nav.'||kind,actor::text,true);
  end loop;
end;
$$;

set local role authenticated;
do $$
declare unit_a uuid:=current_setting('nav.a')::uuid;
        unit_b uuid:=current_setting('nav.b')::uuid;
        result jsonb;
begin
  if has_table_privilege('authenticated','toolbox_private.admin_navigation_visibility','SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('anon','public.get_toolbox_admin_navigation_visibility(uuid)','EXECUTE')
     or has_function_privilege('anon','public.save_toolbox_admin_navigation_visibility(uuid,integer,text[])','EXECUTE')
  then raise exception 'Unexpected direct access'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('nav.admin_a'),true);
  if public.get_toolbox_admin_navigation_visibility(unit_a)<>'{"revision":0,"hidden":[]}'::jsonb
  then raise exception 'Expected fresh default visibility'; end if;
  result:=public.save_toolbox_admin_navigation_visibility(unit_a,0,array['reports','pictures']);
  if result<>'{"revision":1,"hidden":["pictures","reports"]}'::jsonb
  then raise exception 'Expected saved visibility'; end if;
  begin
    perform public.save_toolbox_admin_navigation_visibility(unit_a,0,array['attendance']);
    raise exception 'Accepted stale revision';
  exception when serialization_failure then null; end;
  begin
    perform public.save_toolbox_admin_navigation_visibility(unit_a,1,array['dashboard']);
    raise exception 'Accepted protected Nav Item';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.save_toolbox_admin_navigation_visibility(unit_a,1,array['reports','reports']);
    raise exception 'Accepted duplicate Button';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.get_toolbox_admin_navigation_visibility(unit_b);
    raise exception 'Allowed cross-unit read';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('nav.parent_a'),true);
  if public.get_toolbox_admin_navigation_visibility(unit_a)<>result
  then raise exception 'Expected member to see unit visibility'; end if;
  begin
    perform public.save_toolbox_admin_navigation_visibility(unit_a,1,'{}');
    raise assert_failure using message='Allowed member to write';
  exception when raise_exception or insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('nav.admin_b'),true);
  if public.get_toolbox_admin_navigation_visibility(unit_b)<>'{"revision":0,"hidden":[]}'::jsonb
  then raise exception 'Unit A configuration leaked into Unit B'; end if;
  begin
    perform public.save_toolbox_admin_navigation_visibility(unit_a,1,'{}');
    raise assert_failure using message='Allowed cross-unit write';
  exception when raise_exception or insufficient_privilege then null; end;
end;
$$;
rollback;
