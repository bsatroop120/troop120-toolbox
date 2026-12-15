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
  if role_label='admin' then
   perform set_config('trip_details.test.driver',member::text,true);
   insert into toolbox_private.adult_trip_details(unit_id,member_id,phone,share_phone,driver_eligible,passenger_capacity)
   values(u,member,'555-0109',false,true,3);
  end if;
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
 original jsonb; saved jsonb; member_view jsonb; driver text:=current_setting('trip_details.test.driver');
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
 if original->>'show_trip_details' is distinct from 'false' then raise exception 'New documents must start hidden'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.parent'),true);
 if public.get_toolbox_trip_details(u,k) is not null then raise exception 'Hidden document disclosed to parent'; end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'save',1,'[{"field":"show_trip_details","reset":false,"value":true}]');
  raise exception 'Parent could publish a hidden document';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.admin'),true);
 if public.get_toolbox_trip_details(u,k)->>'id' is distinct from original->>'id' then raise exception 'Editor cannot reopen hidden document'; end if;
 saved:=public.write_toolbox_trip_details(u,k,'save',1,'[{"field":"location","reset":false,"value":""},{"field":"show_trip_details","reset":false,"value":true}]');
 if saved->>'show_trip_details' is distinct from 'true' then raise exception 'Publication failed'; end if;
 if saved#>>'{overrides,location}' is distinct from '' then raise exception 'Explicit blank was lost'; end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'save',1,'[]');
  raise exception 'Stale write succeeded';
 exception when serialization_failure then null;
 end;
 saved:=public.write_toolbox_trip_details(u,k,'save',2,'[{"field":"location","reset":true}]');
 if (saved->'overrides') ? 'location' then raise exception 'Reset left a manual override'; end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'save',3,jsonb_build_array(
   jsonb_build_object('field','drivers','reset',false,'value',jsonb_build_array(gen_random_uuid()))
  ));
  raise exception 'Foreign driver was accepted';
 exception when raise_exception then
  if sqlerrm<>'Select eligible drivers from this troop' then raise; end if;
 end;
 saved:=public.write_toolbox_trip_details(u,k,'save',3,jsonb_build_array(
  jsonb_build_object('field','drivers','reset',false,'value',jsonb_build_array(driver)),
  jsonb_build_object('field','coordinator','reset',false,'value',jsonb_build_object('id',driver,'phone','555-9999')),
  jsonb_build_object('field','emergency_contact','reset',false,'value',jsonb_build_object('name','Fictional Manual','phone','555-0110','share_phone',true))
 ));
 saved:=public.write_toolbox_trip_details(u,k,'save',4,'[{"field":"show_trip_details","reset":false,"value":false}]');
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.scout'),true);
 if public.get_toolbox_trip_details(u,k) is not null then raise exception 'Hidden document disclosed to scout'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.admin'),true);
 saved:=public.write_toolbox_trip_details(u,k,'save',5,'[{"field":"show_trip_details","reset":false,"value":true}]');
 if saved#>>'{overrides,emergency_contact,phone}' is distinct from '555-0110' then raise exception 'Visibility toggle destroyed document values'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.parent'),true);
 member_view:=public.get_toolbox_trip_details(u,k);
 if member_view->'automatic' is distinct from saved->'automatic' or member_view->>'can_edit' is distinct from 'false' then
  raise exception 'Parent shared view differs or allows edit';
 end if;
 if member_view->'overrides' is distinct from saved->'overrides'
  or member_view->'directory'<>'null' or member_view->'selections'<>'null'
  or member_view#>>'{overrides,coordinator,phone}' is not null
  or member_view#>>'{overrides,drivers,0,phone}' is not null
  or member_view#>>'{overrides,drivers,0,passenger_capacity}' is distinct from '3'
  or member_view#>>'{overrides,emergency_contact,phone}' is distinct from '555-0110'
 then raise exception 'Trip contact or driver sharing violated selection or privacy rules'; end if;
 begin
  perform public.write_toolbox_trip_details(u,k,'delete',6,null);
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

reset role;
do $$
declare u uuid:=current_setting('trip_details.test.unit')::uuid;
begin
 if toolbox_private.archive_trip_details()<>0 then raise exception 'Upcoming trip archived early'; end if;
 update public.toolbox_google_calendar_events set events=jsonb_set(events,'{0,starts_at}',to_jsonb(now()-interval '2 days'))
 where unit_id=u;
 update public.toolbox_google_calendar_events set events=jsonb_set(events,'{0,ends_at}',to_jsonb(now()-interval '1 day'))
 where unit_id=u;
 update public.toolbox_google_calendar_events set events=jsonb_set(events,'{0,status}','"cancelled"')
 where unit_id=u;
 if toolbox_private.archive_trip_details()<>0 then raise exception 'Cancelled trip archived'; end if;
 update public.toolbox_google_calendar_events set events=events#-'{0,status}' where unit_id=u;
 if toolbox_private.archive_trip_details()<>1 then raise exception 'Missed capture was not recovered'; end if;
 if toolbox_private.archive_trip_details()<>0 then raise exception 'Archive replay duplicated a trip'; end if;
end
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('trip_details.test.unit')::uuid; k text:='google:'||repeat('9',64);
 row jsonb; trip uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.admin'),true);
 row:=public.list_toolbox_trip_details_archive(u)->0;
 if row#>>'{values,location}' is distinct from 'Fictional Park' or row->'layout' is null then
  raise exception 'Archive did not preserve resolved fields and layout';
 end if;
 if row->>'can_correct' is distinct from 'true' then raise exception 'Archive correction missing'; end if;
 trip:=(row->>'id')::uuid;
 perform public.correct_toolbox_trip_details_archive(u,trip,0,'location','Fictional corrected park','Corrected the location name');
 if public.get_toolbox_trip_details(u,k)#>>'{automatic,location}' is distinct from 'Fictional corrected park' then
  raise exception 'Audited correction is not visible';
 end if;
 begin
  perform public.correct_toolbox_trip_details_archive(u,trip,0,'location','Stale value','Outdated edit');
  raise exception 'Stale archive correction succeeded';
 exception when serialization_failure then null;
 end;
 begin
  perform public.write_toolbox_trip_details(u,k,'save',6,'[]');
  raise exception 'Archived trip remained editable';
 exception when insufficient_privilege then null;
 end;
 perform set_config('request.jwt.claim.sub',current_setting('trip_details.test.parent'),true);
 if public.list_toolbox_trip_details_archive(u)->0->>'can_correct' is distinct from 'false' then
  raise exception 'Parent archive permissions incorrect';
 end if;
 begin
  perform public.correct_toolbox_trip_details_archive(u,trip,1,'location','Fictional','Unauthorized');
  raise exception 'Parent archive correction succeeded';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.list_toolbox_trip_details_archive(gen_random_uuid());
  raise exception 'Foreign unit archive accessible';
 exception when insufficient_privilege then null;
 end;
end
$$;
reset role;
do $$
begin
 if not exists(select 1 from public.audit_logs where action='trip_details.archive_corrected'
  and details->>'reason'='Corrected the location name') then raise exception 'Correction audit record was not created'; end if;
 if not exists(select 1 from toolbox_private.trip_details_archive where document_values->>'location'='Fictional Park') then
  raise exception 'Correction overwrote the original snapshot';
 end if;
end
$$;
rollback;
