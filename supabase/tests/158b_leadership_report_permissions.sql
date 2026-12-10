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
-- Test exact write/read scope independently of other enabled features.
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb;
begin
 d:=jsonb_set(d,'{parent,reports}','"Linked Scout"');
 d:=jsonb_set(d,'{adult-admin,reports}','"View All"');
 d:=jsonb_set(d,'{adult-leader,reports}','"View All"');
 d:=jsonb_set(d,'{historian,reports}','"Own Reports"');
 update public.toolbox_scout_responsibilities set position_code='historian'
 where unit_id=u and member_id=current_setting('lp_res.noaccount_member')::uuid;
 perform set_config('lp_res.matrix',d::text,true);
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(u,1,d,array['reports'],current_setting('lp_res.site')::uuid);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; scout uuid:=current_setting('lp_res.scout_member')::uuid; child uuid:=current_setting('lp_res.noaccount_member')::uuid; rid uuid; rid2 uuid; row_data jsonb; data jsonb; k text; denied boolean;
begin
 if has_function_privilege('authenticated','public.save_toolbox_leadership_report(uuid,uuid,text,uuid,date,text,text,text,integer)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.lp_report_grants(uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_leadership_reports','UPDATE')
 or has_table_privilege('authenticated','public.toolbox_leadership_reports','DELETE') then raise exception 'Unsafe alternate write path';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 data:=public.get_toolbox_leadership_report_access(u);
 if data->>'matrix_enforced'<>'true' or data->>'supervisor'<>'true'
 or not data->'assignments' @> '[{"position_code":"scribe","can_submit":true},{"position_code":"assistant-senior-patrol-leader","can_submit":true},{"position_code":"quartermaster","can_submit":false}]'::jsonb
 then raise exception 'Report target scopes incorrect %',data;end if;
 denied:=false;begin perform public.save_toolbox_monthly_leadership_report_state(u,scout,'quartermaster',null,date '2026-01-01',null,'No','','',0,true);exception when raise_exception then if sqlerrm<>'Only the assigned Scout or linked parent may edit a report' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Unassigned report capability allowed';end if;
 row_data:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',null,'','Draft','',0,false);
 rid:=(row_data->>'id')::uuid;perform set_config('lp_res.report',rid::text,true);
 foreach k in array array['site','leader','delegated','ordinary','parent2','other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'Draft exposed to %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 if not exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'Linked parent cannot read draft';end if;
 row_data:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Completed by family','','',1,true);
 if not (row_data->>'last_edit_by_parent')::boolean or row_data->>'submitted_by_member_id'<>current_setting('lp_res.parent_member') then raise exception 'Parent provenance incorrect';end if;
 row_data:=public.save_toolbox_monthly_leadership_report_state(u,child,'historian',null,date '2026-01-01',null,'No login Scout report','','',0,true);
 rid2:=(row_data->>'id')::uuid;
 foreach k in array array['site','leader','delegated','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if not exists(select 1 from public.toolbox_leadership_reports where id=rid2) then raise exception 'Submitted review denied %',k;end if;
  denied:=false;begin perform public.save_toolbox_monthly_leadership_report_state(u,child,'historian',null,date '2026-01-01',rid2,'Forbidden','','',1,false);exception when raise_exception then if sqlerrm<>'Only the assigned Scout or linked parent may edit a report' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Reviewer can edit %',k;end if;
  denied:=false;begin perform public.save_toolbox_monthly_leadership_report(u,child,'historian',null,date '2026-01-01',rid2,'Forbidden','','',1);exception when raise_exception then if sqlerrm<>'Only the assigned Scout or linked parent may edit a report' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Legacy monthly writer bypass %',k;end if;
 end loop;
 foreach k in array array['ordinary','parent2','other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if exists(select 1 from public.toolbox_leadership_reports where id=rid2) then raise exception 'Unrelated report exposed %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 row_data:=public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Owner update','','',2,false);
 if row_data->>'submitted_by_member_id'<>current_setting('lp_res.parent_member') or (row_data->>'last_edit_by_supervisor')::boolean then raise exception 'Owner change should retain first submitter';end if;
end;$$;
reset role;
-- Change the released permission within this disposable fixture only.
update toolbox_private.leadership_permission_release set matrix=jsonb_set(matrix,'{parent,reports}','"View All"') where unit_id=current_setting('lp_res.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; scout uuid:=current_setting('lp_res.scout_member')::uuid; rid uuid:=current_setting('lp_res.report')::uuid; data jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 data:=public.get_toolbox_leadership_report_access(u);
 if data->>'supervisor'<>'false' or not data->'assignments' @> '[{"position_code":"scribe","can_submit":false,"can_read":true}]'::jsonb or not exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'Parent read-only scope missing';end if;
 begin perform public.save_toolbox_monthly_leadership_report_state(u,scout,'scribe',null,date '2026-01-01',rid,'Forbidden','','',3,false);exception when raise_exception then if sqlerrm<>'Only the assigned Scout or linked parent may edit a report' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Read-only linked parent can write';end if;
end;$$;
reset role;
update public.toolbox_scout_responsibilities set position_code='quartermaster',extra_position_codes=array[]::text[] where unit_id=current_setting('lp_res.unit')::uuid and member_id=current_setting('lp_res.scout_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; rid uuid:=current_setting('lp_res.report')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'Removed role retained report read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 if exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'Removed assignment retained linked access';end if;
end;$$;
reset role;
rollback;
