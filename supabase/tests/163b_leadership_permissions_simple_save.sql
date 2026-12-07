-- Fictional reference database fixtures only. Roll back everything.
begin;
do $$
declare u uuid; v uuid; p uuid; m uuid; k text; t uuid; pat uuid; pat2 uuid; d jsonb:=$matrix${"adult-admin":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"adult-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"parent":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"}}$matrix$;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from toolbox_private.leadership_permission_defaults) or exists(select 1 from toolbox_private.leadership_permission_release) then raise exception 'Use disposable DB only';end if;
 insert into public.units(name,slug) values('Fictional other unit','fictional-lp-resolver-other') returning id into v;
 perform set_config('lp_res.unit',u::text,true);perform set_config('lp_res.other_unit',v::text,true);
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


-- Migration helper adopts only existing, approved revision 1, not other units,
-- not newer drafts, not active releases. All test rows are fictional.
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; v uuid:=current_setting('lp_res.other_unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb;
begin
 insert into toolbox_private.leadership_permission_defaults(unit_id,revision,matrix,updated_by)
 values(v,1,d,current_setting('lp_res.site')::uuid);
 update toolbox_private.leadership_permission_defaults set revision=2 where unit_id=u;
 if toolbox_private.lp_apply_approved_initial_settings() then raise exception 'Newer staged revision automatically applied';end if;
 update toolbox_private.leadership_permission_defaults set revision=1 where unit_id=u;
 if not toolbox_private.lp_apply_approved_initial_settings() then raise exception 'Existing approved revision not adopted';end if;
 if toolbox_private.lp_apply_approved_initial_settings() then raise exception 'Existing release overwritten';end if;
 if exists(select 1 from toolbox_private.leadership_permission_release where unit_id=v) then raise exception 'Other unit activated';end if;
 if not exists(select 1 from toolbox_private.leadership_permission_release where unit_id=u and matrix=d and revision=1 and released_by is null and cardinality(enabled_features)=8)
 then raise exception 'Migration altered settings or misattributed release';end if;
 if not exists(select 1 from toolbox_private.leadership_permission_defaults where unit_id=u and matrix=d and baseline_matrix=d and revision=1)
 then raise exception 'Approved settings were not preserved as baseline';end if;
 if not exists(select 1 from public.audit_logs where unit_id=u and action='permission.leadership.initial_settings_applied' and actor_profile_id is null and details->>'revision'='1')
 then raise exception 'Migration adoption not audited';end if;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; v uuid:=current_setting('lp_res.other_unit')::uuid;
 d jsonb:=current_setting('lp_res.matrix')::jsonb; changed jsonb; result jsonb; denied boolean; k text;
begin
 if has_function_privilege('authenticated','toolbox_private.lp_apply_approved_initial_settings()','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_leadership_permission_settings(uuid,integer,integer,jsonb)','EXECUTE')
 or has_function_privilege('service_role','public.save_toolbox_leadership_permission_settings(uuid,integer,integer,jsonb)','EXECUTE')
 then raise exception 'Permission bypass';end if;
 foreach k in array array['leader','delegated','scout','parent','outsider','unverified','inactive','other'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;begin perform public.save_toolbox_leadership_permission_settings(u,1,1,d);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Unauthorized settings save: %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 result:=public.get_toolbox_leadership_permission_settings(u);
 if result->>'enforced'<>'true' or result->'matrix' is distinct from d or result->'baseline' is distinct from d
 then raise exception 'Initial saved baseline is incorrect';end if;
 changed:=jsonb_set(d,'{adult-leader,announcements}','"Manage"');
 denied:=false;begin perform public.save_toolbox_leadership_permission_settings(u,1,0,changed);
 exception when raise_exception then if sqlerrm<>'Permission settings changed; reopen Leadership Permissions' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Stale release revision accepted';end if;
 denied:=false;begin perform public.save_toolbox_leadership_permission_settings(u,0,1,changed);
 exception when raise_exception then if sqlerrm<>'Permission settings changed; reopen Leadership Permissions' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Stale defaults revision accepted';end if;
 denied:=false;begin perform public.save_toolbox_leadership_permission_settings(u,1,1,'{}'::jsonb);
 exception when raise_exception then if sqlerrm<>'Invalid leadership permission settings' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Invalid matrix accepted';end if;
 result:=public.get_toolbox_leadership_permission_settings(u);
 if result->>'revision'<>'1' or result->>'release_revision'<>'1' or result->'matrix' is distinct from d
 then raise exception 'Rejected changes modified settings';end if;
 result:=public.save_toolbox_leadership_permission_settings(u,1,1,changed);
 if result->>'enforced'<>'true' or result->>'revision'<>'2' or result->>'release_revision'<>'2'
 or result->'matrix' is distinct from changed or result->'baseline' is distinct from d
 then raise exception 'Atomic save or immutable baseline incorrect';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_announcement_access(u)->>'can_manage'<>'true'
 then raise exception 'Saved permissions not enforced immediately';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 result:=public.save_toolbox_leadership_permission_settings(u,2,2,changed);
 if result->>'revision'<>'2' or result->>'enforced'<>'true' then raise exception 'Unchanged save changed revision';end if;
 -- Rollback is retained only as a behind-the-scenes Site Admin recovery path.
 perform public.set_toolbox_leadership_permission_release(u,2,2,false);
 result:=public.save_toolbox_leadership_permission_settings(u,2,0,changed);
 if result->>'enforced'<>'true' or result->>'revision'<>'2' then raise exception 'Unchanged saved permissions not reapplied';end if;
 result:=public.save_toolbox_leadership_permission_settings(u,2,2,d);
 if result->>'revision'<>'3' or result->>'release_revision'<>'3' or result->'baseline' is distinct from d
 then raise exception 'Save of restored baseline incorrect';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_announcement_access(u)->>'can_manage'<>'false'
 then raise exception 'Restored baseline not enforced';end if;
end;$$;
reset role;
-- A previously unconfigured unit can initialize via one save, and its first
-- approved settings become the reset baseline.
delete from toolbox_private.leadership_permission_defaults where unit_id=current_setting('lp_res.other_unit')::uuid;
insert into public.user_roles(profile_id,unit_id,role_code)
 values(current_setting('lp_res.other')::uuid,current_setting('lp_res.other_unit')::uuid,'admin')
 on conflict do nothing;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.other_unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb; result jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.other'),true);
 result:=public.get_toolbox_leadership_permission_settings(u);
 if result->>'revision'<>'0' or result->>'enforced'<>'false' then raise exception 'Unexpected existing settings';end if;
 result:=public.save_toolbox_leadership_permission_settings(u,0,0,d);
 if result->>'enforced'<>'true' or result->>'revision'<>'1' or result->'baseline' is distinct from d then raise exception 'First save failed';end if;
end;$$;
reset role;
rollback;
