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
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; v uuid:=current_setting('lp_res.other')::uuid; j jsonb; k text; denied boolean; scout uuid:=current_setting('lp_res.scout_member')::uuid; ordinary uuid:=current_setting('lp_res.ordinary_member')::uuid;
begin
 if has_function_privilege('anon','public.get_toolbox_my_leadership_permission_preview(uuid)','EXECUTE')
 or has_function_privilege('authenticated','toolbox_private.lp_resolve(uuid,jsonb)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.leadership_permission_release','INSERT') then raise exception 'Unexpected grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 j:=public.get_toolbox_my_leadership_permission_preview(u);
 if j->>'enforced'<>'false' or j->>'revision'<>'1' then raise exception 'Preview must remain inactive';end if;
 if not j->'grants' @> '[{"feature":"quartermaster","access_level":"manage","access_scope":"unit"},{"feature":"reports","access_level":"view","access_scope":"unit"},{"feature":"reports","access_level":"edit","access_scope":"own-position","position_code":"scribe"},{"feature":"reports","access_level":"edit","access_scope":"own-position","position_code":"assistant-senior-patrol-leader"}]'::jsonb
 or not j->'grants' @> jsonb_build_array(jsonb_build_object('feature','attendance','access_level','edit','access_scope','patrol','patrol_id',current_setting('lp_res.patrol')::uuid))
 or j->'grants' @> '[{"feature":"committee-minutes"}]'::jsonb then raise exception 'Scout combined positions or caps incorrect: %',j;end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 j:=public.get_toolbox_my_leadership_permission_preview(u);
 if not j->'grants' @> jsonb_build_array(jsonb_build_object('feature','attendance','access_level','view','access_scope','linked','subject_id',scout))
 or not j->'grants' @> '[{"feature":"quartermaster","access_level":"view","access_scope":"inventory-summary"},{"feature":"meeting-plans","access_level":"view","access_scope":"unit"},{"feature":"announcements","access_level":"view","access_scope":"unit"}]'::jsonb
 or j->'grants' @> '[{"feature":"reports","access_scope":"unit"}]'::jsonb
 or j->'grants' @> '[{"feature":"reports","access_level":"edit"}]'::jsonb
 or not j->'grants' @> jsonb_build_array(jsonb_build_object('feature','reports','access_level','view','access_scope','linked','subject_id',scout))
 or j->'grants' @> jsonb_build_array(jsonb_build_object('feature','reports','subject_id',ordinary))
 or j->'grants' @> '[{"feature":"quartermaster","access_level":"manage"}]'::jsonb then raise exception 'Linked scope or independent no-login Scout inheritance incorrect: %',j;end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.delegated'),true);
 j:=public.get_toolbox_my_leadership_permission_preview(u);
 if not j->'grants' @> '[{"feature":"attendance","access_level":"view"}]'::jsonb or j->'grants' @> '[{"feature":"attendance","access_level":"manage"}]'::jsonb then raise exception 'Delegation restriction bypassed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.ordinary'),true);
 j:=public.get_toolbox_my_leadership_permission_preview(u);
 if not j->'grants' @> '[{"feature":"plc-agendas","access_level":"view"}]'::jsonb or j->'grants' @> '[{"feature":"quartermaster"}]'::jsonb then raise exception 'Ordinary Scout fallback incorrect';end if;
 foreach k in array array['other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;begin perform public.get_toolbox_my_leadership_permission_preview(u);exception when raise_exception then if sqlerrm<>'Active unit membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Unauthorized preview %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_my_leadership_permission_preview(u)->>'configured'<>'true' then raise exception 'Leader preview unavailable';end if;
end;$$;
reset role;
-- Test-only release snapshot. No production activation endpoint exists.
insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
values(current_setting('lp_res.unit')::uuid,1,current_setting('lp_res.matrix')::jsonb,array['plc-agendas','meeting-plans'],current_setting('lp_res.site')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; k text;
begin
 foreach k in array array['site','leader','scout','ordinary'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if not public.can_read_toolbox_plc_agendas(u) then raise exception 'Expected document access %',k;end if;
 end loop;
 foreach k in array array['parent','delegated','parent2','other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  if public.can_read_toolbox_plc_agendas(u) then raise exception 'Unexpected document access %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 if not public.can_read_toolbox_meeting_plans(u) then raise exception 'Parent inherited plan access missing';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if public.can_read_toolbox_meeting_plans(u) then raise exception 'None should deny access';end if;
end;$$;
reset role;
-- Extra position removal revokes its capability on the next request.
update public.toolbox_scout_responsibilities set extra_position_codes=array[]::text[]
where unit_id=current_setting('lp_res.unit')::uuid and member_id=current_setting('lp_res.scout_member')::uuid;
-- Parent loses access from unlinking the Scout with no account.
delete from public.family_relationships where unit_id=current_setting('lp_res.unit')::uuid
and adult_member_id=current_setting('lp_res.parent_member')::uuid and scout_member_id=current_setting('lp_res.noaccount_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; j jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 j:=public.get_toolbox_my_leadership_permission_preview(u);
 if j->'grants' @> '[{"feature":"quartermaster"},{"feature":"reports","access_scope":"unit"}]'::jsonb or j->'grants' @> '[{"feature":"quartermaster"}]'::jsonb or j->'grants' @> '[{"feature":"reports","access_scope":"unit"}]'::jsonb then raise exception 'Removed position still grants access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 if public.can_read_toolbox_meeting_plans(u) then raise exception 'Unlinked Scout still grants access';end if;
end;$$;
reset role;
delete from public.family_relationships where unit_id=current_setting('lp_res.unit')::uuid
and adult_member_id=current_setting('lp_res.parent_member')::uuid and scout_member_id=current_setting('lp_res.scout_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if public.can_read_toolbox_plc_agendas(u) then raise exception 'Consent withdrawal still permits Scout access';end if;
end;$$;
reset role;
rollback;
