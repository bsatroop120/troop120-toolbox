-- Synthetic fixture, rolled back; no hosted or external document access.
begin;
do $$
declare u uuid; v uuid; actor uuid; m uuid; child uuid; k text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional document permissions other','fictional-doc-position-other') returning id into v;
 foreach k in array array['site','asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional document permission '||k);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional document permission '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case k when 'site' then 'admin' when 'parent' then 'parent' when 'scout' then 'scout' else 'leader' end);
  if k='linked' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k not in ('site','noassignment','scout') then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,case when k in ('asm','both','linked','inactive','unverified') then 'assistant-scoutmaster' else 'committee-member' end,
    case when k in ('treasurer','both','parent') then array['treasurer'] when k='secretary' then array['secretary'] else array[]::text[] end);
  end if;
  perform set_config('docpos.'||k,actor::text,true);perform set_config('docpos.'||k||'_member',m::text,true);
 end loop;
 child:=current_setting('docpos.scout_member')::uuid;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('docpos.linked_member')::uuid,child,'parent'),(u,current_setting('docpos.parent_member')::uuid,child,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('docpos.linked_member')::uuid,child,'confirmed','scout-account-pilot-v1');
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(u,1,$matrix${"adult-admin":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"},"adult-leader":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"},"parent":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"}}$matrix$::jsonb,array['plc-agendas','meeting-plans','committee-minutes'],current_setting('docpos.site')::uuid);
 perform set_config('docpos.unit',u::text,true);perform set_config('docpos.other',v::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('docpos.unit')::uuid; v uuid:=current_setting('docpos.other')::uuid; s jsonb; k text; blocked boolean; f jsonb;
begin
 if has_function_privilege('authenticated','toolbox_private.adult_document_position_allows(uuid,uuid,text)','execute') or has_function_privilege('authenticated','toolbox_private.adult_document_legacy_allows(uuid,text)','execute') then raise exception 'FAIL: private helper grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.asm'),true);
 if not(public.can_read_toolbox_plc_agendas(u) and public.can_read_toolbox_meeting_plans(u) and public.can_read_toolbox_committee_minutes(u)) then raise exception 'FAIL: default document access';end if;
 blocked:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"plc-agendas:assistant-scoutmaster":"None"}');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'FAIL: nonadmin save';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 -- The fixture enables only document leadership features. Phase 5 adds two
 -- independently available columns even without a leadership release.
 -- Assert the exact list for both the original and final schema replay.
 if s->'enforced_features' <> ('["plc-minutes","plc-agendas","committee-minutes","meeting-plans"]'::jsonb ||
  case when exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
   where n.nspname='toolbox_private' and p.proname='adult_position_actor_level')
   then '["events","advancement"]'::jsonb else '[]'::jsonb end || case when to_regprocedure('toolbox_private.historian_access_level(uuid)') is not null then '["historian"]'::jsonb else '[]'::jsonb end)
  or s->>'revision'<>'0' then raise exception 'FAIL: phase 2 metadata';end if;
 blocked:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"meeting-plans:treasurer":"Edit"}');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'FAIL: document edit allowed';end if;
 blocked:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"meeting-plans:treasurer:extra":"View"}');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'FAIL: malformed feature key';end if;
 blocked:=false;begin perform public.save_toolbox_adult_position_permissions(v,0,'{"plc-agendas:assistant-scoutmaster":"View"}');exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'FAIL: cross-unit save';end if;
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"treasurer":"Create","plc-agendas:assistant-scoutmaster":"None","plc-agendas:committee-member":"None","plc-agendas:treasurer":"View","meeting-plans:assistant-scoutmaster":"None","meeting-plans:committee-member":"None","meeting-plans:treasurer":"None","committee-minutes:assistant-scoutmaster":"None"}');
 if s->>'revision'<>'1' or s->'overrides'->>'treasurer'<>'Create' then raise exception 'FAIL: atomic multi-feature save';end if;
 foreach k in array array['asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','scout','site'] loop
  perform set_config('request.jwt.claim.sub',current_setting('docpos.'||k),true);
  if public.can_read_toolbox_plc_agendas(u) is distinct from (k in ('treasurer','both','secretary','linked','parent','noassignment','scout','site')) then raise exception 'FAIL: agendas %',k;end if;
  if public.can_read_toolbox_meeting_plans(u) is distinct from (k in ('secretary','linked','parent','noassignment','scout','site')) then raise exception 'FAIL: plans %',k;end if;
  if public.can_read_toolbox_committee_minutes(u) is distinct from (k in ('treasurer','both','secretary','linked','parent','noassignment','site')) then raise exception 'FAIL: committee %',k;end if;
  if public.can_read_toolbox_plc_agendas(v) or public.can_read_toolbox_meeting_plans(v) or public.can_read_toolbox_committee_minutes(v) then raise exception 'FAIL: cross-unit document %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.asm'),true);
 f:=public.get_toolbox_my_leadership_sections(u)->'features';
 if f->>'plc-agendas'<>'false' or f->>'meeting-plans'<>'false' or f->>'committee-minutes'<>'false' then raise exception 'FAIL: restricted nav %',f;end if;
end;$$;
reset role;
-- Position removal and account-level None are effective without resaving the grid.
update public.toolbox_adult_positions set committee_positions=array[]::text[] where member_id=current_setting('docpos.both_member')::uuid;
update toolbox_private.leadership_permission_release set matrix=jsonb_set(matrix,'{adult-leader,plc-agendas}','"None"') where unit_id=current_setting('docpos.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('docpos.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('docpos.both'),true);
 if public.can_read_toolbox_plc_agendas(u) or public.can_read_toolbox_meeting_plans(u) or public.can_read_toolbox_committee_minutes(u) then raise exception 'FAIL: removed assignment still grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.treasurer'),true);
 if public.can_read_toolbox_plc_agendas(u) then raise exception 'FAIL: View overrides account None';end if;
end;$$;
reset role;
-- Verify that the existing fallback path cannot bypass a position denial.
delete from toolbox_private.leadership_permission_release where unit_id=current_setting('docpos.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('docpos.unit')::uuid; s jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('docpos.asm'),true);
 if public.can_read_toolbox_plc_agendas(u) or public.can_read_toolbox_meeting_plans(u) or public.can_read_toolbox_committee_minutes(u) then raise exception 'FAIL: legacy bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.linked'),true);
 if not(public.can_read_toolbox_plc_agendas(u) and public.can_read_toolbox_meeting_plans(u) and public.can_read_toolbox_committee_minutes(u)) then raise exception 'FAIL: independent parent legacy grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,1,'{"treasurer":"Create"}');
 if s->>'revision'<>'2' or s->'overrides'<>'{"treasurer":"Create"}'::jsonb then raise exception 'FAIL: reset docs preserves PLC minutes';end if;
 perform set_config('request.jwt.claim.sub',current_setting('docpos.asm'),true);
 if not(public.can_read_toolbox_plc_agendas(u) and public.can_read_toolbox_meeting_plans(u) and public.can_read_toolbox_committee_minutes(u)) then raise exception 'FAIL: default restored';end if;
end;$$;
rollback;
