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

-- The final feature gates remain dormant until a Site Admin explicitly
-- releases the exact saved revision. No live data is used.
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb;
begin
 d:=jsonb_set(d,'{assistant-senior-patrol-leader,announcements}','"Edit"');
 d:=jsonb_set(d,'{adult-leader,announcements}','"Manage"');
 d:=jsonb_set(d,'{adult-admin,announcements}','"Manage"');
 d:=jsonb_set(d,'{parent,announcements}','"Inherit – View Only"');
 d:=jsonb_set(d,'{parent,committee-minutes}','"View"');
 update toolbox_private.leadership_permission_defaults set matrix=d where unit_id=u;
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'announcements',false)
 on conflict(unit_id,permission_code) do update set enabled=false;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; v uuid:=current_setting('lp_res.other')::uuid;
 state jsonb; access jsonb; a uuid; expired uuid; denied boolean; k text;
begin
 if has_function_privilege('anon','public.set_toolbox_leadership_permission_release(uuid,integer,integer,boolean)','EXECUTE')
 or has_function_privilege('service_role','public.set_toolbox_leadership_permission_release(uuid,integer,integer,boolean)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.leadership_permission_release','INSERT')
 then raise exception 'Unexpected release bypass';end if;
 foreach k in array array['leader','scout','parent','delegated','ordinary','outsider','unverified','inactive','other'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;
  begin perform public.set_toolbox_leadership_permission_release(u,1,0,true);
  exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Unexpected release access: %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 state:=public.get_toolbox_leadership_permission_release(u);
 if state->>'active'<>'false' or state->>'defaults_revision'<>'1' then raise exception 'Unexpected automatic activation';end if;
 denied:=false;begin perform public.set_toolbox_leadership_permission_release(u,0,0,true);
 exception when raise_exception then if sqlerrm<>'Permission revisions changed; reload before activation' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Stale activation accepted';end if;
 state:=public.set_toolbox_leadership_permission_release(u,1,0,true);
 if state->>'active'<>'true' or state->>'release_revision'<>'1' or jsonb_array_length(state->'enabled_features')<>8
 or public.get_toolbox_leadership_permission_defaults(u)->>'enforced'<>'true' then raise exception 'Release not verified';end if;
 denied:=false;begin perform public.set_toolbox_leadership_permission_release(v,0,0,true);
 exception when raise_exception then if sqlerrm<>'Site Admin access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Cross-unit activation accepted';end if;
 expired:=public.save_toolbox_announcement(u,null,'Fictional expired notice',timestamp '2000-02-01',null,null);
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 access:=public.get_toolbox_announcement_access(u);
 if access->>'can_edit'<>'true' or access->>'can_manage'<>'false' or public.can_read_toolbox_committee_minutes(u)
 then raise exception 'Scout edit/delete or committee boundary incorrect';end if;
 a:=public.save_toolbox_announcement(u,null,'Fictional active notice',null,null,null);
 perform set_config('lp_res.announcement',a::text,true);
 perform public.save_toolbox_announcement(u,a,'Fictional edited notice',null,'Fictional active notice',null);
 denied:=false;begin perform public.remove_toolbox_leadership_announcement(u,a);
 exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Edit could remove announcement';end if;
 denied:=false;begin perform public.remove_toolbox_announcement(u,a);
 exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Legacy delete bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 access:=public.get_toolbox_announcement_access(u);
 if access->>'can_view'<>'true' or access->>'can_edit'<>'false' or not public.can_read_toolbox_committee_minutes(u)
 then raise exception 'Parent view-only boundary incorrect';end if;
 if not exists(select 1 from public.toolbox_announcements where id=expired) then raise exception 'Authorized archive view missing';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.ordinary'),true);
 if public.get_toolbox_announcement_access(u)->>'can_view'<>'false' or public.can_read_toolbox_committee_minutes(u)
 or exists(select 1 from public.toolbox_announcements where id=expired)
 or not exists(select 1 from public.toolbox_announcements where id=a)
 then raise exception 'Ordinary member archive/broadcast boundary incorrect';end if;
 state:=public.get_toolbox_my_leadership_sections(u);
 if state->>'enforced'<>'true' or state->'features'->>'committee-minutes'<>'false' then raise exception 'Navigation gate incorrect';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.delegated'),true);
 if public.get_toolbox_announcement_access(u)->>'can_edit'<>'false' then raise exception 'Delegated permission cap bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_announcement_access(u)->>'can_manage'<>'true' or not public.can_read_toolbox_committee_minutes(u)
 then raise exception 'Adult Manage permission missing';end if;
 if not public.remove_toolbox_leadership_announcement(u,a) then raise exception 'Manage deletion failed';end if;
end;$$;
reset role;
update public.toolbox_scout_responsibilities set extra_position_codes=array['quartermaster']::text[] where unit_id=current_setting('lp_res.unit')::uuid and member_id=current_setting('lp_res.scout_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; state jsonb; d jsonb; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if public.get_toolbox_announcement_access(u)->>'can_edit'<>'false' then raise exception 'Removed assignment retained edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 if public.get_toolbox_announcement_access(u)->>'can_view'<>'false' then raise exception 'Removed assignment retained inherited access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 d:=public.get_toolbox_leadership_permission_defaults(u)->'matrix';
 perform public.save_toolbox_leadership_permission_defaults(u,1,jsonb_set(d,'{adult-leader,announcements}','"None"'));
 state:=public.get_toolbox_leadership_permission_release(u);
 if state->>'release_revision'<>'1' or state->>'defaults_revision'<>'2' or public.get_toolbox_leadership_permission_defaults(u)->>'enforced'<>'false' then raise exception 'Draft silently changed release';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_announcement_access(u)->>'can_manage'<>'true' then raise exception 'Staging modified live permission';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 state:=public.set_toolbox_leadership_permission_release(u,2,1,true);
 if state->>'release_revision'<>'2' then raise exception 'New revision not activated';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_announcement_access(u)->>'can_manage'<>'false' then raise exception 'Released revocation failed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.site'),true);
 state:=public.set_toolbox_leadership_permission_release(u,2,2,false);
 if state->>'active'<>'false' or state->>'release_revision'<>'0' or state->>'defaults_revision'<>'2' then raise exception 'Rollback did not preserve defaults';end if;
end;$$;
reset role;
rollback;
