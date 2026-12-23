-- Rollback-only unit theme security and validation checks.
begin;
do $$
declare
  u uuid; other_u uuid; admin_id uuid:=gen_random_uuid(); member_id uuid;
  parent_id uuid:=gen_random_uuid(); pending_id uuid:=gen_random_uuid(); test_id uuid;
begin
  select id into strict u from public.units where slug='troop-120';
  insert into public.units(name,slug) values('Appearance test other unit','test-'||gen_random_uuid()::text) returning id into other_u;
  insert into public.toolbox_unit_theme(unit_id,theme) values(other_u,'cedar');
  foreach test_id in array array[admin_id,parent_id,pending_id] loop
    insert into auth.users(id,email) values(test_id,test_id::text||'@example.invalid');
    insert into public.profiles(id,display_name) values(test_id,'Appearance Test Account') on conflict(id) do nothing;
    if test_id in (parent_id,admin_id) then
      insert into public.members(unit_id,display_name,member_type) values(u,'Appearance Test Adult','adult') returning id into member_id;
      insert into public.member_accounts(unit_id,profile_id,member_id) values(u,test_id,member_id);
      insert into public.user_roles(unit_id,profile_id,role_code) values(u,test_id,case when test_id=admin_id then 'admin' else 'parent' end);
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
  test_id uuid; denied boolean; invalid_theme text;
begin
  if has_table_privilege('anon','public.toolbox_unit_theme','SELECT')
    or has_table_privilege('authenticated','public.toolbox_unit_theme','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_function_privilege('anon','public.save_toolbox_unit_theme(uuid,text)','EXECUTE')
    or has_function_privilege('anon','toolbox_private.save_unit_theme(uuid,text)','EXECUTE')
  then raise exception 'FAIL: direct write or anonymous privilege'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'role','authenticated')::text,true);
  perform public.save_toolbox_unit_theme(u,'blue-ridge');
  if (select theme from public.toolbox_unit_theme where unit_id=u) is distinct from 'blue-ridge' then raise exception 'FAIL: theme save'; end if;
  perform public.save_toolbox_unit_theme(u,'heather');
  if (select theme from public.toolbox_unit_theme where unit_id=u) is distinct from 'heather' then raise exception 'FAIL: theme update'; end if;
  if exists(select 1 from public.toolbox_unit_theme where unit_id=other_u) then raise exception 'FAIL: foreign read'; end if;
  denied:=false;
  begin perform public.save_toolbox_unit_theme(other_u,'forest');
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise; end if; denied:=true; end;
  if not denied then raise exception 'FAIL: foreign save'; end if;
  foreach invalid_theme in array array[null::text,'campfire','custom-css'] loop
    denied:=false;
    begin perform public.save_toolbox_unit_theme(u,invalid_theme);
    exception when raise_exception then if sqlerrm<>'Invalid color scheme' then raise; end if; denied:=true; end;
    if not denied then raise exception 'FAIL: invalid theme'; end if;
  end loop;
  foreach test_id in array array[parent_id,pending_id] loop
    perform set_config('request.jwt.claim.sub',test_id::text,true);
    perform set_config('request.jwt.claims',jsonb_build_object('sub',test_id,'role','authenticated')::text,true);
    if (exists(select 1 from public.toolbox_unit_theme where unit_id=u and theme='heather'))<>(test_id=parent_id) then raise exception 'FAIL: member read'; end if;
    if exists(select 1 from public.toolbox_unit_theme where unit_id=other_u) then raise exception 'FAIL: non-admin foreign read'; end if;
    denied:=false;
    begin perform public.save_toolbox_unit_theme(u,'forest');
    exception when raise_exception then if sqlerrm<>'Administrator access required' then raise; end if; denied:=true; end;
    if not denied then raise exception 'FAIL: non-admin save'; end if;
  end loop;
end $$;
reset role;
do $$ begin
  if to_regclass('public.toolbox_personal_navigation') is not null or to_regclass('public.toolbox_personal_theme') is not null or to_regclass('public.toolbox_personal_button_colors') is not null then raise exception 'FAIL: retired tables'; end if;
  if to_regprocedure('public.save_toolbox_personal_navigation(uuid,text[])') is not null or to_regprocedure('public.save_toolbox_personal_theme(uuid,text)') is not null or to_regprocedure('public.save_toolbox_personal_button_colors(uuid,text)') is not null then raise exception 'FAIL: retired RPCs'; end if;
  if to_regclass('public.toolbox_personal_appearance') is null or to_regclass('public.toolbox_navigation_order') is null then raise exception 'FAIL: preserved settings'; end if;
end $$;
rollback;
select 'PASS: unit theme CRUD permissions, cross-unit denial, member visibility, invalid values, retired objects and preserved settings' as result;
