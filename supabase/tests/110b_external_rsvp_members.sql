-- 110B: admin-only event-specific external RSVP records, totals, removal, and shared aliases.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; child uuid; unrelated uuid; mode text; event jsonb;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('rsvp_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','other','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional RSVP '||mode);
  perform set_config('rsvp_test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional RSVP '||mode,case when mode in ('scout','other') then 'youth' else 'adult' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='other' then 'scout' else mode end);
  perform set_config('rsvp_test.member_'||mode,m::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('rsvp_test.member_parent')::uuid,current_setting('rsvp_test.member_scout')::uuid,'parent');
 event:=jsonb_build_object('title','Fictional RSVP Campout','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
 insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(event||jsonb_build_object('event_url','fixture-rsvp-band')),now()) on conflict(unit_id) do update set events=excluded.events;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','google:'||repeat('a',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','scoutbook:'||repeat('b',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rsvp_test.unit')::uuid; k text:='band:fixture-rsvp-band'; b text:='scoutbook:'||repeat('b',64); g text:='google:'||repeat('a',64); r jsonb; xid uuid; mode text; denied boolean;
begin
 if has_table_privilege('authenticated','toolbox_private.rsvp_external_members','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.save_toolbox_external_rsvp(uuid,text,uuid,text,text,integer)','EXECUTE') or has_function_privilege('anon','public.remove_toolbox_external_rsvp(uuid,text,uuid,integer)','EXECUTE') then raise exception 'FAIL: external grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 perform public.configure_toolbox_rsvp(u,k,true,null);
 r:=public.save_toolbox_external_rsvp(u,k,null,'  Guest   One  ','going',0);
 xid:=(r->'external_members'->0->>'id')::uuid;
 if xid is null or not (r->>'can_manage_external')::boolean or r->'external_members'->0->>'name'<>'Guest One' then raise exception 'FAIL: admin guest creation';end if;
 perform public.save_toolbox_external_rsvp(u,k,null,'Guest Two','not-going',0);
 r:=public.list_toolbox_rsvp_events(u);
 if (select count(*) from jsonb_array_elements(r->'events') e where e->>'key' in(k,b,g) and (e->>'going')::int=1)<>3 then raise exception 'FAIL: external total or alias';end if;
 denied:=false;begin perform public.save_toolbox_external_rsvp(u,k,null,'guest one','going',0);exception when raise_exception then if sqlerrm<>'External member already listed' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate guest';end if;
 denied:=false;begin perform public.save_toolbox_external_rsvp(u,k,null,'Fictional RSVP scout','going',0);exception when raise_exception then if sqlerrm<>'Use the existing troop member response' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate troop member';end if;
 foreach mode in array array['leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.'||mode),true);
  if mode<>'outsider' then
   r:=public.get_toolbox_rsvp(u,b);
   if coalesce((r->>'can_manage_external')::boolean,true) or jsonb_array_length(r->'external_members')<>2 or r->'external_members'->0->>'id' is not null or r->'external_members'->0->>'version' is not null then raise exception 'FAIL: member external roster';end if;
  end if;
  denied:=false;begin perform public.save_toolbox_external_rsvp(u,k,xid,'Guest One','not-going',1);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: nonadmin external edit';end if;
  denied:=false;begin perform public.remove_toolbox_external_rsvp(u,k,xid,1);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: nonadmin external remove';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('rsvp_test.admin'),true);
 r:=public.save_toolbox_external_rsvp(u,b,xid,'Guest One','not-going',1);
 if r->'external_members'->0->>'status'<>'not-going' or (r->'external_members'->0->>'version')::int<>2 then raise exception 'FAIL: admin edit';end if;
 denied:=false;begin perform public.remove_toolbox_external_rsvp(u,k,xid,1);exception when raise_exception then if sqlerrm<>'External response changed; reopen RSVP' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale delete';end if;
 r:=public.remove_toolbox_external_rsvp(u,g,xid,2);
 if jsonb_array_length(r->'external_members')<>1 or r->'external_members'->0->>'name'<>'Guest Two' then raise exception 'FAIL: external remove';end if;
 r:=public.list_toolbox_rsvp_events(u);
 if (select count(*) from jsonb_array_elements(r->'events') e where e->>'key' in(k,b,g) and (e->>'going')::int=0)<>3 then raise exception 'FAIL: removal totals';end if;
 perform public.save_toolbox_rsvp_source_setting(u,'band',false);
 denied:=false;begin perform public.save_toolbox_external_rsvp(u,k,null,'Hidden Guest','going',0);exception when raise_exception then if sqlerrm<>'Calendar is hidden' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: hidden calendar mutation';end if;
end;$$;
reset role;
rollback;
