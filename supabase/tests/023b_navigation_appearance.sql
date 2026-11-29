-- 023B: Rollback-only navigation appearance security and validation checks.
begin;
do $$
declare
  u uuid; other_u uuid; admin_id uuid; member_id uuid;
  parent_id uuid:=gen_random_uuid(); pending_id uuid:=gen_random_uuid(); test_id uuid;
begin
  select id into strict u from public.units where slug='troop-120';
  select ur.profile_id into admin_id from public.user_roles ur
    join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
    join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
    where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
  if admin_id is null then raise exception 'An active test administrator is required'; end if;
  insert into public.units(name,slug) values('Appearance test other unit','test-'||gen_random_uuid()::text) returning id into other_u;
  insert into public.toolbox_navigation_order(unit_id,item_order) values(other_u,array['overview-panel']);
  foreach test_id in array array[parent_id,pending_id] loop
    insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
      values(test_id,'authenticated','authenticated',test_id::text||'@example.invalid',now(),now(),now(),'{}','{}');
    insert into public.profiles(id,display_name) values(test_id,'Appearance Test Account') on conflict(id) do nothing;
    if test_id=parent_id then
      insert into public.members(unit_id,display_name,member_type) values(u,'Appearance Test Adult','adult') returning id into member_id;
      insert into public.member_accounts(unit_id,profile_id,member_id) values(u,test_id,member_id);
      insert into public.user_roles(unit_id,profile_id,role_code) values(u,test_id,'parent');
    end if;
  end loop;
  perform set_config('toolbox.test_unit',u::text,true);
  perform set_config('toolbox.test_other',other_u::text,true);
  perform set_config('toolbox.test_admin',admin_id::text,true);
  perform set_config('toolbox.test_parent',parent_id::text,true);
  perform set_config('toolbox.test_pending',pending_id::text,true);
end $$;
set local role authenticated;
do $$
declare
  u uuid:=current_setting('toolbox.test_unit')::uuid;
  other_u uuid:=current_setting('toolbox.test_other')::uuid;
  admin_id uuid:=current_setting('toolbox.test_admin')::uuid;
  parent_id uuid:=current_setting('toolbox.test_parent')::uuid;
  pending_id uuid:=current_setting('toolbox.test_pending')::uuid;
  test_id uuid; denied boolean; invalid_order text[];
  expected text[]:=array['pictures','overview-panel','leadership-reports'];
begin
  if has_table_privilege('anon','public.toolbox_navigation_order','SELECT')
    or has_table_privilege('authenticated','public.toolbox_navigation_order','INSERT,UPDATE,DELETE,TRUNCATE')
    or has_function_privilege('anon','public.save_toolbox_navigation_order(uuid,text[])','EXECUTE')
  then raise exception 'FAIL: direct write or anonymous privilege'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  perform public.save_toolbox_navigation_order(u,expected);
  if (select item_order from public.toolbox_navigation_order where unit_id=u) is distinct from expected
  then raise exception 'FAIL: saved order'; end if;
  if not exists(select 1 from public.audit_logs where unit_id=u and actor_profile_id=admin_id and action='appearance.navigation_saved')
  then raise exception 'FAIL: audit'; end if;
  if exists(select 1 from public.toolbox_navigation_order where unit_id=other_u)
  then raise exception 'FAIL: cross-unit read'; end if;
  denied:=false;
  begin perform public.save_toolbox_navigation_order(other_u,expected);
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise; end if; denied:=true; end;
  if not denied then raise exception 'FAIL: cross-unit write'; end if;

  for invalid_order in select v from (values (null::text[]),(array[]::text[]),(array['pictures','pictures']),(array['bad key']),(array[null::text])) as invalid(v) loop
    denied:=false;
    begin perform public.save_toolbox_navigation_order(u,invalid_order);
    exception when raise_exception then if sqlerrm<>'Invalid navigation order' then raise; end if; denied:=true; end;
    if not denied then raise exception 'FAIL: accepted invalid order'; end if;
  end loop;

  foreach test_id in array array[parent_id,pending_id] loop
    perform set_config('request.jwt.claim.sub',test_id::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',test_id,'role','authenticated')::text,true);
    if (exists(select 1 from public.toolbox_navigation_order where unit_id=u))<>(test_id=parent_id)
    then raise exception 'FAIL: read membership'; end if;
    if exists(select 1 from public.toolbox_navigation_order where unit_id=other_u)
    then raise exception 'FAIL: foreign read'; end if;
    denied:=false;
    begin perform public.save_toolbox_navigation_order(u,array['overview-panel']);
    exception when raise_exception then if sqlerrm<>'Administrator access required' then raise; end if; denied:=true; end;
    if not denied then raise exception 'FAIL: non-admin save'; end if;
  end loop;
end $$;
reset role;
rollback;
select 'PASS: appearance order persistence, validation, audit, member reads, admin writes, unit isolation' as result;
