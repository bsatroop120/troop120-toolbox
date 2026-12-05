-- 092B: disposable unit, role, field separation, version and private worker tests.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('trip.test.unit',u::text,true);
 foreach mode in array array['admin','leader','spl','aspl','scout','parent','inactive','outsider'] loop
  a:=gen_random_uuid();insert into auth.users(id,email) values(a,a::text||'@example.invalid');insert into public.profiles(id,display_name) values(a,'Fictional Trip '||mode);
  perform set_config('trip.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Trip '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('spl','aspl','scout') then insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'scribe' end);end if;
 end loop;
end;
$$;
do $$
declare u uuid:=current_setting('trip.test.unit')::uuid; k text:='google:'||repeat('a',64);
  old_key text:='google:'||repeat('c',64); y integer:=toolbox_private.annual_scouting_year(now())-1;
  old_day date:=make_date(y,9,2); latest timestamptz:=now();
begin
  insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at)
  values(u,true,jsonb_build_array(jsonb_build_object('event_key',k,'title','Moved event',
    'starts_at',now()+interval '5 days','ends_at',now()+interval '6 days')),latest);
  insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
  values(u,'google',make_date(y,8,1),make_date(y+3,8,1),jsonb_build_array(jsonb_build_object(
    'source','google','event_key',old_key,'title','Earlier event','all_day',true,
    'starts_at',old_day::timestamp at time zone 'America/New_York',
    'ends_at',(old_day+1)::timestamp at time zone 'America/New_York')),latest);
  perform set_config('trip.test.annual_year',y::text,true);
  insert into toolbox_private.trip_plans(unit_id,title,start_date,end_date,status,general,adult_details)
  values(u,'Trip outside its original dates',current_date+1,current_date+2,'planning',
    jsonb_build_object('band_event',k),'{"trip_leader_phone":"private"}'),
    (u,'Earlier trip',old_day,old_day+1,'completed',jsonb_build_object('band_event',old_key),'{}');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('trip.test.unit')::uuid; k text:='google:'||repeat('a',64);
  who text; plan jsonb;
begin
  foreach who in array array['admin','leader','spl','aspl','scout','parent','inactive','outsider'] loop
    perform set_config('request.jwt.claim.sub',current_setting('trip.test.'||who),true);
    plan:=public.get_toolbox_event_trip_plan(u,k,true);
    if (plan is not null) is distinct from (who in ('admin','leader','spl','aspl')) then
      raise exception 'FAIL: trip link access for %',who;
    end if;
    if coalesce(plan->'adult_details'<>'null'::jsonb,false) is distinct from (who in ('admin','leader')) then
      raise exception 'FAIL: adult field scope for %',who;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub',current_setting('trip.test.admin'),true);
  if public.get_toolbox_event_trip_plan(u,k) is distinct from '{"linked":true}'::jsonb
    or public.get_toolbox_event_trip_plan(u,'google:'||repeat('b',64),true) is not null then
    raise exception 'FAIL: stable matching or unlinked event';
  end if;
  if public.get_toolbox_event_trip_plan(u,'google:'||repeat('c',64),true,current_setting('trip.test.annual_year')::integer)->>'title'
    is distinct from 'Earlier trip' or public.get_toolbox_event_trip_plan(u,'google:'||repeat('c',64),true) is not null
  then raise exception 'FAIL: retained annual event authorization'; end if;
end;
$$;
reset role;
update public.toolbox_google_calendar_events set enabled=false where unit_id=current_setting('trip.test.unit')::uuid;
set local role authenticated;
do $$
begin
  if public.get_toolbox_event_trip_plan(current_setting('trip.test.unit')::uuid,'google:'||repeat('a',64),true) is not null then
    raise exception 'FAIL: hidden calendar remains linked';
  end if;
end;
$$;
reset role;
rollback;
