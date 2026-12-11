-- Synthetic fixture, rolled back; no hosted or external document access.
begin;
do $$
declare u uuid; v uuid; actor uuid; m uuid; child uuid; k text; event jsonb; other_child uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional phase 6 permissions other','fictional-phase6-other') returning id into v;
 foreach k in array array['site','asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','delegated','peer','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional phase 6 permission '||k);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional phase 6 permission '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case k when 'site' then 'admin' when 'parent' then 'parent' when 'scout' then 'scout' when 'delegated' then 'unit_admin' when 'peer' then 'unit_admin' else 'leader' end);
  if k='linked' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k in ('delegated','peer') then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'leader');end if;
  if k='delegated' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k not in ('site','noassignment','scout') then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,case when k in ('asm','both','linked','inactive','unverified') then 'assistant-scoutmaster' else 'committee-member' end,
    case when k in ('treasurer','both','parent') then array['treasurer'] when k='secretary' then array['secretary'] when k='delegated' then array['advancement'] else array[]::text[] end);
  end if;
  perform set_config('phase6.'||k,actor::text,true);perform set_config('phase6.'||k||'_member',m::text,true);
 end loop;
 child:=current_setting('phase6.scout_member')::uuid;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('phase6.linked_member')::uuid,child,'parent'),(u,current_setting('phase6.parent_member')::uuid,child,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('phase6.linked_member')::uuid,child,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes) values(u,child,'scribe',array['quartermaster','assistant-senior-patrol-leader']);
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'events',true),(u,'advancement',true),(u,'members',true)
 on conflict(unit_id,permission_code) do update set enabled=true;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional unrelated phase 5 Scout','youth',true) returning id into other_child;
 insert into public.toolbox_advancement_answers(unit_id,scout_id,rank_name,requirement_id,answer) values(u,other_child,'Scout','1a','Fictional unrelated private note');
 perform set_config('phase6.other_child',other_child::text,true);
 event:=jsonb_build_object('title','Fictional Phase 5 Campout','starts_at',now()+interval '1 day','ends_at',now()+interval '2 days','all_day',false);
 insert into public.toolbox_band_events(unit_id,events,refreshed_at) values(u,jsonb_build_array(event||jsonb_build_object('event_url','fixture-phase6-band')),now()) on conflict(unit_id) do update set events=excluded.events;
 insert into public.toolbox_google_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','google:'||repeat('e',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 insert into public.toolbox_scoutbook_calendar_events(unit_id,enabled,events,refreshed_at) values(u,true,jsonb_build_array(event||jsonb_build_object('event_key','scoutbook:'||repeat('f',64))),now()) on conflict(unit_id) do update set enabled=true,events=excluded.events;
 perform set_config('phase6.unit',u::text,true);perform set_config('phase6.other',v::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase6.unit')::uuid; v uuid:=current_setting('phase6.other')::uuid;
 own_id uuid:=current_setting('phase6.delegated_member')::uuid; peer_id uuid:=current_setting('phase6.peer_member')::uuid; child uuid:=current_setting('phase6.scout_member')::uuid;
 ordinary uuid:=current_setting('phase6.asm_member')::uuid; other_child uuid:=current_setting('phase6.other_child')::uuid;
 ev text:='band:fixture-phase6-band'; target uuid; s jsonb; denied boolean; version int;
begin
 if has_function_privilege('authenticated','toolbox_private.adult_permission_target_allowed(uuid,uuid)','EXECUTE') or has_function_privilege('anon','toolbox_private.adult_permission_target_allowed(uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_adult_positions','UPDATE')
 or has_table_privilege('authenticated','public.member_accounts','INSERT')
 or has_table_privilege('authenticated','public.family_relationships','INSERT')
 or has_table_privilege('authenticated','public.user_roles','INSERT') then raise exception 'FAIL: direct write bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase6.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"events:committee-member":"None","events:advancement":"None","events:treasurer":"Manage","advancement:committee-member":"None","advancement:advancement":"None","advancement:treasurer":"Manage"}');
 if s->>'revision'<>'1' then raise exception 'FAIL: position settings';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase6.delegated'),true);
 if public.can_read_toolbox_advancement(u,child) or public.get_toolbox_event_information(u,ev)->>'can_edit'<>'false' then raise exception 'FAIL: starting denial';end if;
 foreach target in array array[own_id,peer_id,current_setting('phase6.site_member')::uuid] loop
  s:=public.get_toolbox_adult_positions(u,target);version:=(s->>'version')::int;
  if s->>'can_manage'<>'false' then raise exception 'FAIL: protected positions UI';end if;
  denied:=false;begin perform public.save_toolbox_adult_position_list(u,target,version,array['committee-member'],array['treasurer']);exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: multi-position protected write';end if;
  denied:=false;begin perform public.save_toolbox_adult_positions(u,target,version,'committee-member',array['treasurer']);exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: legacy protected write';end if;
  denied:=false;begin perform public.set_toolbox_family_relationship(u,target,child,'guardian');exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: privileged family link';end if;
  denied:=false;begin perform public.grant_toolbox_member_role(u,target,'parent');exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: privileged role grant';end if;
  denied:=false;begin perform public.revoke_toolbox_member_role(u,target,'leader');exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: privileged role revoke';end if;
  denied:=false;begin perform public.set_toolbox_member_active(u,target,false);exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: protected lifecycle';end if;
 end loop;
 s:=public.get_toolbox_adult_positions(u,ordinary);
 if s->>'can_manage'<>'true' then raise exception 'FAIL: ordinary delegated assignments lost';end if;
 s:=public.save_toolbox_adult_position_list(u,ordinary,(s->>'version')::int,array['assistant-scoutmaster'],array['training']);
 if not (s->'committee_positions' @> '["training"]'::jsonb) then raise exception 'FAIL: legitimate delegated edit';end if;
 perform public.set_toolbox_family_relationship(u,ordinary,other_child,'guardian');
 perform public.remove_toolbox_family_relationship(u,ordinary,other_child);
 -- Site Admin can explicitly authorize a privileged target.
 perform set_config('request.jwt.claim.sub',current_setting('phase6.site'),true);
 s:=public.get_toolbox_adult_positions(u,own_id);
 if s->>'can_manage'<>'true' then raise exception 'FAIL: site control';end if;
 s:=public.save_toolbox_adult_position_list(u,own_id,(s->>'version')::int,array['committee-member'],array['treasurer']);
 perform public.set_toolbox_family_relationship(u,own_id,child,'parent');
 perform set_config('request.jwt.claim.sub',current_setting('phase6.delegated'),true);
 if not public.can_read_toolbox_advancement(u,child) or public.get_toolbox_event_information(u,ev)->>'can_edit'<>'true' then raise exception 'FAIL: new assignments on next request';end if;
 -- Independent family rights survive a staff denial, but do not extend to others.
 perform set_config('request.jwt.claim.sub',current_setting('phase6.site'),true);
 s:=public.get_toolbox_adult_positions(u,own_id);
 s:=public.save_toolbox_adult_position_list(u,own_id,(s->>'version')::int,array['committee-member'],array['advancement']);
 perform set_config('request.jwt.claim.sub',current_setting('phase6.delegated'),true);
 if not public.can_read_toolbox_advancement(u,child) or public.can_read_toolbox_advancement(u,other_child) or public.get_toolbox_event_information(u,ev)->>'can_edit'<>'false' then raise exception 'FAIL: immediate revocation or independent family rights';end if;
 denied:=false;begin perform public.remove_toolbox_family_relationship(u,own_id,child);exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: self family lifecycle';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_list(v,own_id,0,array[]::text[],array[]::text[]);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit assignment';end if;
end;$$;
reset role;
do $$
declare u uuid:=current_setting('phase6.unit')::uuid; own_id uuid:=current_setting('phase6.delegated_member')::uuid;
begin
 if (select count(*) from public.audit_logs where unit_id=u and action='adult.positions_updated' and entity_id=own_id and actor_profile_id=current_setting('phase6.site')::uuid)<>2
 or not exists(select 1 from public.audit_logs where unit_id=u and action='permission.adult_positions.saved' and details->>'revision'='1' and details->'overrides' ? 'events:treasurer')
 then raise exception 'FAIL: assignment or grid audit';end if;
end;$$;
-- Onboarding cannot create a family link to a delegated reviewer or peer.
do $$
declare u uuid:=current_setting('phase6.unit')::uuid; a uuid; request_id uuid;
begin
 a:=gen_random_uuid();insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(a,'Fictional phase 6 applicant');
 insert into public.access_requests(unit_id,profile_id,status) values(u,a,'pending') returning id into request_id;
 perform set_config('phase6.request',request_id::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase6.unit')::uuid; request_id uuid:=current_setting('phase6.request')::uuid;
 own_id uuid:=current_setting('phase6.delegated_member')::uuid; peer_id uuid:=current_setting('phase6.peer_member')::uuid; denied boolean; t uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase6.delegated'),true);
 foreach t in array array[own_id,peer_id] loop
  denied:=false;begin perform public.approve_toolbox_member_request(request_id,'scout',null,'Fictional applicant',t,null,'parent',true,true);exception when raise_exception then if sqlerrm<>'Site Admin must manage administrator assignments and access' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: onboarding privileged link';end if;
 end loop;
end;$$;
reset role;
rollback;
