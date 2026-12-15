-- Fixtures are transactional and use fictional identities.
begin;
do $$
declare u uuid; actor uuid; member uuid; role_label text; scout uuid; rsvp_id uuid;
 key text:='google:'||repeat('9',64);
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('trip_details.test.unit',u::text,true);
 foreach role_label in array array['admin','parent','scout','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Trip Details '||role_label);
  perform set_config('trip_details.test.'||role_label,actor::text,true);
  if role_label='outsider' then continue; end if;
  insert into public.members(unit_id,display_name,member_type,active)
  values(u,'Fictional Trip Details '||role_label,case when role_label='scout' then 'youth' else 'adult' end,true)
  returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,role_label);
  if role_label='scout' then scout:=member; end if;
 end loop;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at)
 values(u,true,jsonb_build_array(jsonb_build_object('event_key',key,'title','Fictional Overnight',
  'location','Fictional Park','starts_at',now()+interval '5 days','ends_at',now()+interval '6 days')),now());
 rsvp_id:=toolbox_private.rsvp_resolve(u,key,true);
 insert into toolbox_private.rsvp_responses(unit_id,event_id,member_id,status,actor_id)
 values(u,rsvp_id,scout,'going',current_setting('trip_details.test.admin')::uuid);
end;
$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('trip_details.test.unit')::uuid; k text:='google:'||repeat('9',64);
 original jsonb; saved jsonb; member_view jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.admin'),true);
 if public.get_toolbox_trip_details(u,k)->>'id' is not null then raise exception 'Trip was created automatically'; end if;
 original:=public.write_toolbox_trip_details(u,k,'create',null,null);
 if original->>'id' is null or original#>>'{automatic,location}' is distinct from 'Fictional Park' then
  raise exception 'Event creation or authoritative location failed';
 end if;
 if original#>>'{automatic,scout_count}' is distinct from '1'
   or original#>>'{automatic,scouts,0,name}' is distinct from 'Fictional Trip Details scout' then
  raise exception 'Going RSVP was not projected';
 end if;
 saved:=public.write_toolbox_trip_details(u,k,'save',1,'[{"field":"location","reset":false,"value":""}]');
 if saved#>>'{overrides,location}' is distinct from '' then raise exception 'Explicit blank was lost'; end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'save',1,'[]');
  raise exception 'Stale write succeeded';
 exception when serialization_failure then null;
 end;
 saved:=public.write_toolbox_trip_details(u,k,'save',2,'[{"field":"location","reset":true}]');
 if (saved->'overrides') ? 'location' then raise exception 'Reset left a manual override'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.parent'),true);
 member_view:=public.get_toolbox_trip_details(u,k);
 if member_view->'automatic' is distinct from saved->'automatic' or member_view->>'can_edit' is distinct from 'false' then
  raise exception 'Parent shared view differs or allows edit';
 end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'delete',3,null);
  raise exception 'Parent was able to delete Trip Details';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.outsider'),true);
 begin
  perform public.get_toolbox_trip_details(u,k);
  raise exception 'Outsider was able to read Trip Details';
 exception when insufficient_privilege then null;
 end;
end;
$$;
rollback;
