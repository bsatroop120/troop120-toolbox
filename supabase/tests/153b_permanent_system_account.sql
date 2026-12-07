-- 153B: disposable reference database only; fictional IDs and names.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; e uuid; ev jsonb;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from toolbox_private.permanent_administrator where unit_id=u) then raise exception 'Use an isolated reference database';end if;
 perform set_config('system_test.unit',u::text,true);
 foreach mode in array array['system','ordinary','scout'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional System Account Test');
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional System Account Test',case when mode='scout' then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='scout' then 'scout' else 'admin' end);
  if mode<>'scout' then insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'leader');end if;
  perform set_config('system_test.'||mode,a::text,true);
  perform set_config('system_test.member_'||mode,m::text,true);
 end loop;
 ev:=jsonb_build_object('title','Fictional system-account RSVP','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false,'event_url','fixture-system-account');
 insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(ev),now()) on conflict(unit_id) do update set events=excluded.events;
 insert into toolbox_private.rsvp_events(unit_id,title,starts_at,ends_at) values(u,'Fictional system-account RSVP',now()+interval '1 day',now()+interval '2 days') returning id into e;
 insert into toolbox_private.rsvp_aliases(unit_id,event_key,event_id) values(u,'band:fixture-system-account',e);
 insert into toolbox_private.rsvp_responses(unit_id,event_id,member_id,status,actor_id)
 values(u,e,current_setting('system_test.member_system')::uuid,'going',current_setting('system_test.system')::uuid);
 insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
 values(u,current_setting('system_test.member_system')::uuid,'committee-member',array[]::text[]);
 insert into toolbox_private.permanent_administrator(unit_id,profile_id) values(u,current_setting('system_test.system')::uuid);
 -- Pinning removes erroneous active roles/positions, preserves the role/anchor and historical RSVP.
 if exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('system_test.system')::uuid and role_code<>'admin')
 or exists(select 1 from public.toolbox_adult_positions where unit_id=u and member_id=current_setting('system_test.member_system')::uuid)
 or not exists(select 1 from toolbox_private.rsvp_responses where unit_id=u and event_id=e and member_id=current_setting('system_test.member_system')::uuid)
 or not toolbox_private.permanent_administrator_ready(u)
 then raise exception 'FAIL: system cleanup or preserved authorization/history';end if;
 update auth.users set email='fictional-system-renamed@example.invalid' where id=current_setting('system_test.system')::uuid;
 if not toolbox_private.is_system_member(u,current_setting('system_test.member_system')::uuid)
 or toolbox_private.is_system_member(u,current_setting('system_test.member_ordinary')::uuid)
 then raise exception 'FAIL: stable identity / same display name';end if;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('system_test.unit')::uuid; a uuid:=current_setting('system_test.system')::uuid;
 m uuid:=current_setting('system_test.member_system')::uuid; ordinary uuid:=current_setting('system_test.member_ordinary')::uuid;
 k text:='band:fixture-system-account'; data jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not (public.get_toolbox_unit_admin_permissions(u)->>'can_edit')::boolean or public.get_toolbox_system_member(u) is distinct from m
 or not (public.get_toolbox_communication_access(u)->>'posts')::boolean
 then raise exception 'FAIL: system administrative access';end if;
 data:=public.get_toolbox_rsvp(u,k);
 if not (data->>'can_manage')::boolean
 or exists(select 1 from jsonb_array_elements(data->'roster') x where x->>'member_id'=m::text)
 or not exists(select 1 from jsonb_array_elements(data->'roster') x where x->>'member_id'=ordinary::text)
 then raise exception 'FAIL: RSVP roster excludes only system';end if;
 data:=public.list_toolbox_rsvp_events(u);
 if not exists(select 1 from jsonb_array_elements(data->'events') x where x->>'key'=k and (x->>'going')::int=0)
 then raise exception 'FAIL: historical system RSVP counted';end if;
 begin perform public.save_toolbox_rsvp(u,k,m,'going',1);
 exception when raise_exception then if sqlerrm<>'You cannot RSVP for this member' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: system RSVP accepted';end if;
 data:=public.save_toolbox_rsvp(u,k,ordinary,'going',0);
 if not exists(select 1 from jsonb_array_elements(data->'roster') x where x->>'member_id'=ordinary::text and x->>'status'='going') then raise exception 'FAIL: real member RSVP';end if;
 data:=public.get_toolbox_chat_admin(u);
 if exists(select 1 from jsonb_array_elements(data->'accounts') x where x->>'member_id'=m::text)
 or not exists(select 1 from jsonb_array_elements(data->'accounts') x where x->>'member_id'=ordinary::text)
 or public.list_toolbox_chat_rooms(u)<>'[]'::jsonb then raise exception 'FAIL: chat participant exclusion or moderation access';end if;
 data:=public.get_toolbox_quartermaster_v2(u);
 if exists(select 1 from jsonb_array_elements(data->'members') x where x->>'id'=m::text)
 or not exists(select 1 from jsonb_array_elements(data->'members') x where x->>'id'=ordinary::text)
 then raise exception 'FAIL: quartermaster picker';end if;
 if (public.get_toolbox_adult_positions(u,m)->>'can_manage')::boolean then raise exception 'FAIL: system adult positions editable';end if;
 perform set_config('request.jwt.claim.sub',current_setting('system_test.scout'),true);
 if public.get_toolbox_system_member(u) is not null then raise exception 'FAIL: system member ID disclosed to ordinary member';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('system_test.unit')::uuid; a uuid:=current_setting('system_test.system')::uuid;
 m uuid:=current_setting('system_test.member_system')::uuid; denied boolean:=false;
begin
 begin insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'leader');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: direct system role write';end if;
 denied:=false;
 begin insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,m,current_setting('system_test.member_scout')::uuid,'parent');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: direct system family write';end if;
 denied:=false;
 begin insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
 values(u,m,'committee-member',array[]::text[]);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: direct system position write';end if;
end;$$;
rollback;
