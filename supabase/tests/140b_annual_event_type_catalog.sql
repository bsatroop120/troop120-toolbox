-- 140B: versioned catalog, existing event preservation, per-role permissions.
begin;
do $$
declare u uuid; a uuid; m uuid; role_code_value text; y integer;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('type_test.unit',u::text,true);
 y:=toolbox_private.annual_scouting_year(now()+interval '2 days');
 perform set_config('type_test.year',y::text,true);
 perform set_config('type_test.moved_year',toolbox_private.annual_scouting_year(now()+interval '9 days')::text,true);
 foreach role_code_value in array array['admin','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional Type '||role_code_value);
  perform set_config('type_test.'||role_code_value,a::text,true);
  if role_code_value='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Type '||role_code_value,case when role_code_value='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,role_code_value);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('type_test.admin'),true);
 perform public.save_toolbox_scoutbook_calendar_settings(u,'https://api.scouting.org/advancements/events/calendar/9876543210123456789',true);
 perform public.save_toolbox_rsvp_source_setting(u,'scoutbook',true);
end;$$;
reset role;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid; lo date; ev jsonb;
begin
 lo:=make_date(toolbox_private.annual_scouting_year(now())-1,8,1);
 ev:=jsonb_build_object('title','Fictional outing','source','scoutbook','event_key','scoutbook:'||repeat('a',64),'starts_at',now()+interval '2 days','ends_at',now()+interval '2 days 1 hour','all_day',false,'categories',jsonb_build_array('Outing'));
 insert into toolbox_private.annual_calendar_snapshots(unit_id,source,window_start,window_end,events,refreshed_at)
 values(u,'scoutbook',lo,(lo+interval '3 years')::date,jsonb_build_array(ev),now());
 update public.toolbox_scoutbook_calendar_events set events=jsonb_build_array(ev),refreshed_at=now() where unit_id=u;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('type_test.unit')::uuid; a uuid:=current_setting('type_test.admin')::uuid;
 s uuid:=current_setting('type_test.scout')::uuid; y int:=current_setting('type_test.year')::int;
 k text:='custom_'||repeat('a',32); event_key text:='scoutbook:'||repeat('a',64); r jsonb; entries jsonb; rejected boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.annual_event_type_catalog','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.get_toolbox_annual_event_type_catalog(uuid,uuid)','EXECUTE') then raise exception 'FAIL: catalog privileges';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 r:=public.get_toolbox_annual_event_type_catalog(u,a);
 if r->>'version'<>'0' or jsonb_array_length(r->'types')<>10 then raise exception 'FAIL: default catalog';end if;
 entries:=r->'types'||jsonb_build_array(jsonb_build_object('key',k,'label','Community Service','color','#245B45','filter',true));
 r:=public.save_toolbox_annual_event_type_catalog(u,a,0,entries);
 if r->>'version'<>'1' or jsonb_array_length(r->'types')<>11 then raise exception 'FAIL: saved catalog';end if;
 rejected:=false;begin perform public.save_toolbox_annual_event_type_catalog(u,a,0,entries);exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: stale write';end if;
 perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,event_key,k);
 r:=public.save_toolbox_calendar_source(u,null,'Fictional service calendar','https://calendar.google.com/calendar/ical/fictional%40example.invalid/private-abcdefghijklmnop/basic.ics','everyone',k,true);
 if r->>'default_type' is distinct from k then raise exception 'FAIL: custom source default';end if;
 perform set_config('request.jwt.claim.sub',s::text,true);
 r:=public.get_toolbox_annual_event_type_catalog(u,s);
 if r->>'version'<>'1' then raise exception 'FAIL: member catalog';end if;
 perform public.save_toolbox_annual_filter_preference(u,s,'type',k,false);
 r:=public.get_toolbox_annual_filter_preferences(u,s);
 if not (r->'hidden_types' ? k) then raise exception 'FAIL: custom filter';end if;
 rejected:=false;begin perform public.save_toolbox_annual_event_type_catalog(u,s,1,entries);exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: member save';end if;
 rejected:=false;begin perform public.get_toolbox_annual_event_type_catalog(u,a);exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: impersonation';end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select jsonb_agg(e order by ord) into entries from jsonb_array_elements(entries) with ordinality x(e,ord) where e->>'key'<>k;
 r:=public.save_toolbox_annual_event_type_catalog(u,a,1,entries);
 if r->>'version'<>'2' then raise exception 'FAIL: remove type';end if;
 r:=public.get_toolbox_annual_calendar_classified_year(u,'scoutbook',y);
 if r->'events'->0->>'override_type' is distinct from k then raise exception 'FAIL: deleting type deleted event classification data';end if;
 rejected:=false;begin perform public.save_toolbox_annual_calendar_event_type(u,'scoutbook',y,event_key,k);exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: retired type accepted';end if;
 rejected:=false;begin perform public.save_toolbox_annual_event_type_catalog(u,a,2,entries||jsonb_build_array(jsonb_build_object('key',k,'label','Bad','color','red','filter',true)));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: invalid color';end if;
 perform set_config('request.jwt.claim.sub',current_setting('type_test.outsider'),true);
 rejected:=false;begin perform public.get_toolbox_annual_event_type_catalog(u,auth.uid());exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'FAIL: outsider read';end if;
end;$$;
reset role;
rollback;
