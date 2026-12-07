-- Fictional reference database fixtures only. Roll back everything.
begin;
do $$
declare u uuid; v uuid; p uuid; m uuid; k text; t uuid; pat uuid; pat2 uuid; d jsonb:=$matrix${"adult-admin":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"adult-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"parent":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"}}$matrix$;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from toolbox_private.leadership_permission_defaults) or exists(select 1 from toolbox_private.leadership_permission_release) then raise exception 'Use disposable DB only';end if;
 insert into public.units(name,slug) values('Fictional other unit','fictional-lp-resolver-other') returning id into v;
 perform set_config('lp_res.unit',u::text,true);perform set_config('lp_res.other',v::text,true);
 foreach k in array array['site','leader','delegated','parent','parent2','scout','ordinary','other','inactive','unverified','outsider','noaccount'] loop
  t:=case when k='other' then v else u end;
  p:=gen_random_uuid();
  if k<>'noaccount' then
   insert into auth.users(id,email,email_confirmed_at) values(p,p::text||'@example.invalid',case when k='unverified' then null else now() end);
   insert into public.profiles(id,display_name) values(p,'Fictional resolver test');
   perform set_config('lp_res.'||k,p::text,true);
  end if;
  if k='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
  values(t,'Fictional resolver test',case when k in ('scout','ordinary','noaccount') then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  perform set_config('lp_res.'||k||'_member',m::text,true);
  if k='noaccount' then continue;end if;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(p,t,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(p,t,case when k='site' then 'admin' when k='delegated' then 'unit_admin' when k in ('parent','parent2') then 'parent' when k in ('scout','ordinary') then 'scout' else 'leader' end);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('lp_res.parent_member')::uuid,current_setting('lp_res.scout_member')::uuid,'parent'),
 (u,current_setting('lp_res.parent_member')::uuid,current_setting('lp_res.noaccount_member')::uuid,'guardian'),
 (u,current_setting('lp_res.parent2_member')::uuid,current_setting('lp_res.ordinary_member')::uuid,'parent');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('lp_res.parent_member')::uuid,current_setting('lp_res.scout_member')::uuid,'confirmed','scout-account-pilot-v1'),
 (u,current_setting('lp_res.parent2_member')::uuid,current_setting('lp_res.ordinary_member')::uuid,'confirmed','scout-account-pilot-v1');
 insert into public.patrols(unit_id,name) values(u,'Fictional Resolver Patrol') returning id into pat;
 insert into public.patrols(unit_id,name) values(u,'Fictional Resolver Other Patrol') returning id into pat2;
 perform set_config('lp_res.patrol',pat::text,true);perform set_config('lp_res.patrol2',pat2::text,true);
 insert into public.patrol_members(unit_id,member_id,patrol_id,patrol_position)
 values(u,current_setting('lp_res.scout_member')::uuid,pat,'patrol-leader'),
 (u,current_setting('lp_res.ordinary_member')::uuid,pat2,null);
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
 values(u,current_setting('lp_res.scout_member')::uuid,'scribe',array['quartermaster','assistant-senior-patrol-leader']),
 (u,current_setting('lp_res.noaccount_member')::uuid,'instructor',array[]::text[]);
 d:=jsonb_set(d,'{scribe,plc-agendas}','"View"');
 d:=jsonb_set(d,'{scribe,reports}','"Own Reports"');
 d:=jsonb_set(d,'{scribe,committee-minutes}','"View"'); -- Must be capped.
 d:=jsonb_set(d,'{quartermaster,quartermaster}','"Manage"');
 d:=jsonb_set(d,'{assistant-senior-patrol-leader,reports}','"View All + Own"');
 d:=jsonb_set(d,'{patrol-leader,attendance}','"Own Patrol"');
 d:=jsonb_set(d,'{instructor,meeting-plans}','"View"');
 d:=jsonb_set(d,'{troop-member,plc-agendas}','"View"');
 d:=jsonb_set(d,'{parent,attendance}','"Inherit"');
 d:=jsonb_set(d,'{parent,quartermaster}','"Inherit – View Only"');
 d:=jsonb_set(d,'{parent,meeting-plans}','"Inherit – View Only"');
 d:=jsonb_set(d,'{parent,reports}','"View All"');
 d:=jsonb_set(d,'{parent,announcements}','"Manage"'); -- linked role never grants broad writes
 d:=jsonb_set(d,'{adult-admin,attendance}','"Manage"');
 d:=jsonb_set(d,'{adult-leader,plc-agendas}','"View"');
 d:=jsonb_set(d,'{adult-leader,committee-minutes}','"View"');
 perform set_config('lp_res.matrix',d::text,true);
 insert into toolbox_private.leadership_permission_defaults(unit_id,revision,matrix,updated_by)
 values(u,1,d,current_setting('lp_res.site')::uuid);
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'attendance',false)
 on conflict(unit_id,permission_code) do update set enabled=false;
end;$$;
-- Override only the minutes column; the existing attendance behavior must be identical.
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb; k text;
begin
 d:=jsonb_set(d,'{scribe,plc-minutes}','"None"');
 d:=jsonb_set(d,'{quartermaster,plc-minutes}','"Edit"');
 d:=jsonb_set(d,'{troop-member,plc-minutes}','"Manage"');
 d:=jsonb_set(d,'{adult-leader,plc-minutes}','"View"');
 d:=jsonb_set(d,'{parent,plc-minutes}','"Inherit – View Only"');
 update toolbox_private.leadership_permission_defaults set matrix=d where unit_id=u;
 perform set_config('lp_res.matrix',d::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; k text;
begin
 foreach k in array array['site','leader','scout','ordinary','parent','parent2','delegated','unverified','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if public.can_edit_toolbox_plc_minutes(u) is distinct from public.can_edit_toolbox_attendance(u) then
   raise exception 'Legacy attendance behavior changed before release for %',k;end if;
  if public.can_manage_toolbox_plc_minutes(u) then raise exception 'Delete enabled before release';end if;
 end loop;
end;$$;
reset role;
insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(current_setting('lp_res.unit')::uuid,1,current_setting('lp_res.matrix')::jsonb,array['plc-minutes'],current_setting('lp_res.site')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; other_u uuid:=current_setting('lp_res.other')::uuid; data jsonb; rid uuid; k text; denied boolean;
begin
 if has_function_privilege('anon','public.remove_toolbox_plc_minutes(uuid,uuid,integer)','EXECUTE') then raise exception 'Anonymous delete grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if not public.can_edit_toolbox_plc_minutes(u) or public.can_manage_toolbox_plc_minutes(u) then raise exception 'Edit grant incorrect';end if;
 if not public.can_edit_toolbox_attendance(u) then raise exception 'Existing Scribe attendance access changed';end if;
 data:=public.save_toolbox_plc_minutes(u,null,'Fictional minutes',date '2026-12-01','<p>Fictional</p>',0);
 rid:=(data->>'id')::uuid;
 perform set_config('lp_res.minutes',rid::text,true);
 denied:=false;begin perform public.remove_toolbox_plc_minutes(u,rid,1);exception when raise_exception then if sqlerrm<>'PLC minutes management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Edit permits delete';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.ordinary'),true);
 if not public.can_manage_toolbox_plc_minutes(u) or public.can_edit_toolbox_attendance(u) then raise exception 'Minutes Manage leaked Attendance';end if;
 denied:=false;begin perform public.get_toolbox_attendance_roster(u);exception when raise_exception then if sqlerrm<>'Attendance management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Minutes permission permits direct attendance roster';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if not public.can_read_toolbox_plc_minutes(u) or public.can_edit_toolbox_plc_minutes(u) or not public.can_edit_toolbox_attendance(u) then raise exception 'Leader read-only minutes or independent attendance incorrect';end if;
 if not exists(select 1 from public.toolbox_plc_minutes where unit_id=u and id=rid) then raise exception 'Read-only minutes RLS denied';end if;
 denied:=false;begin perform public.save_toolbox_plc_minutes(u,rid,'Forbidden',date '2026-12-01','<p>Forbidden</p>',1);exception when raise_exception then if sqlerrm<>'PLC minutes edit access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Read only grant permits write';end if;
 foreach k in array array['parent','parent2'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if not public.can_read_toolbox_plc_minutes(u) or public.can_edit_toolbox_plc_minutes(u) or public.can_manage_toolbox_plc_minutes(u) then raise exception 'Inherited minutes view scope incorrect %',k;end if;
 end loop;
 foreach k in array array['delegated','other','unverified','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if public.can_read_toolbox_plc_minutes(u) or exists(select 1 from public.toolbox_plc_minutes where unit_id=u and id=rid) then raise exception 'Unauthorized direct minutes access %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.ordinary'),true);
 denied:=false;begin perform public.remove_toolbox_plc_minutes(u,rid,999);exception when raise_exception then if sqlerrm<>'Minutes changed; reopen before deleting' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Stale deletion accepted';end if;
 denied:=false;begin perform public.remove_toolbox_plc_minutes(other_u,rid,1);exception when raise_exception then if sqlerrm<>'PLC minutes management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Cross-unit deletion accepted';end if;
 perform public.remove_toolbox_plc_minutes(u,rid,1);
 if exists(select 1 from public.toolbox_plc_minutes where unit_id=u and id=rid) then raise exception 'Delete did not remove minutes';end if;
end;$$;
reset role;
do $$
begin
 if not exists(select 1 from public.audit_logs where action='plc_minutes.deleted' and entity_id=current_setting('lp_res.minutes')::uuid) then raise exception 'Delete audit missing';end if;
end;$$;
rollback;
