-- Fictional fixtures only. Retiring the old spreadsheet calendar is
-- non-destructive and must leave the Annual Calendar available.
begin;
do $$
declare u uuid; a uuid; m uuid; who text;
begin
  select id into strict u from public.units where slug='troop-120';
  perform set_config('retire_calendar_test.unit',u::text,true);
  foreach who in array array['admin','parent','scout'] loop
    a:=gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
    insert into public.profiles(id,display_name) values(a,'Fictional Calendar Retirement '||who);
    insert into public.members(unit_id,display_name,member_type,active)
      values(u,'Fictional Calendar Retirement '||who,case when who='scout' then 'youth' else 'adult' end,true) returning id into m;
    insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
    insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,who);
    perform set_config('retire_calendar_test.'||who,a::text,true);
  end loop;
  insert into public.toolbox_troop_calendar(unit_id,source_url,title,calendar_data,source_modified_at)
  values(u,'https://docs.google.com/spreadsheets/d/fictional-retired-calendar/edit?gid=0',
    'Fictional retired spreadsheet calendar',
    jsonb_build_object('months',(select jsonb_agg('{}'::jsonb) from generate_series(1,12)),'notes','[]'::jsonb),now())
  on conflict(unit_id) do nothing;
  perform set_config('retire_calendar_test.snapshot',(select md5(row_to_json(c)::text) from public.toolbox_troop_calendar c where unit_id=u),true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('retire_calendar_test.unit')::uuid; who text; a uuid;
begin
  foreach who in array array['admin','parent','scout'] loop
    a:=current_setting('retire_calendar_test.'||who)::uuid;
    perform set_config('request.jwt.claim.sub',a::text,true);
    if public.can_refresh_toolbox_troop_calendar(u) is distinct from false then
      raise exception 'FAIL: retired refresh authorized for %',who;
    end if;
    if exists(select 1 from public.toolbox_troop_calendar where unit_id=u) then
      raise exception 'FAIL: retired snapshot visible for %',who;
    end if;
    if public.get_toolbox_annual_calendar_release_readiness(u,a) is distinct from true then
      raise exception 'FAIL: Annual Calendar unavailable for %',who;
    end if;
  end loop;
end;
$$;
reset role;
set local role service_role;
do $$
begin
  begin
    perform public.save_toolbox_troop_calendar_snapshot(
      current_setting('retire_calendar_test.unit')::uuid,
      current_setting('retire_calendar_test.admin')::uuid,
      'https://docs.google.com/spreadsheets/d/fictional-retired-calendar/edit?gid=0',
      'Attempted refresh','{}'::jsonb,now(),null);
    raise exception 'FAIL: retired write accepted';
  exception when others then
    if SQLERRM <> 'The legacy Troop Calendar has been retired' then raise; end if;
  end;
end;
$$;
reset role;
do $$
begin
  if (select md5(row_to_json(c)::text) from public.toolbox_troop_calendar c where unit_id=current_setting('retire_calendar_test.unit')::uuid)
     is distinct from current_setting('retire_calendar_test.snapshot') then
    raise exception 'FAIL: retired snapshot changed or deleted';
  end if;
end;
$$;
rollback;
