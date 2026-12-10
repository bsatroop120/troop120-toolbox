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
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb;
begin
 d:=jsonb_set(d,'{adult-leader,attendance}','"Manage"');
 d:=jsonb_set(d,'{troop-member,attendance}','"View"');
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(u,1,d,array['attendance'],current_setting('lp_res.site')::uuid);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; scout uuid:=current_setting('lp_res.scout_member')::uuid; other_scout uuid:=current_setting('lp_res.ordinary_member')::uuid; sheet uuid; data jsonb; denied boolean; k text; statuses jsonb;
begin
 if has_function_privilege('authenticated','toolbox_private.lp_attendance_grants(uuid)','EXECUTE') or has_function_privilege('anon','public.get_toolbox_attendance_record(uuid,uuid)','EXECUTE') or has_table_privilege('authenticated','public.toolbox_attendance','UPDATE') then raise exception 'Unsafe grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 data:=public.get_toolbox_attendance_access(u);
 if data->>'can_edit'<>'true' or data->>'unit_edit'<>'false' or data->>'can_manage'<>'false' then raise exception 'Patrol grant wrong %',data;end if;
 data:=public.get_toolbox_attendance_roster(u);
 if jsonb_array_length(data)<>1 or data->0->>'member_id'<>scout::text or data->0->>'can_edit'<>'true' then raise exception 'Scoped roster leaked %',data;end if;
 data:=public.save_toolbox_attendance(u,null,date '2026-01-01','troop-meeting','Fictional patrol attendance',jsonb_build_object(scout::text,'present'),0);
 sheet:=(data->>'id')::uuid;perform set_config('lp_res.attendance',sheet::text,true);
 if jsonb_array_length(data->'roster')<>1 or data ? 'submitted_by_name' then raise exception 'Scoped response leaked %',data;end if;
 if exists(select 1 from public.toolbox_attendance where id=sheet) then raise exception 'Raw JSON roster accessible';end if;
 if public.list_toolbox_attendance_records(u,0,'Fictional','',null,null,'newest')->>'count'<>'1' then raise exception 'Scoped list failed';end if;
 denied:=false;begin perform public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional patrol attendance',jsonb_build_object(other_scout::text,'absent'),1);exception when raise_exception then if sqlerrm<>'Roster changed or invalid statuses; reopen before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Unauthorized row write';end if;
 denied:=false;begin perform public.save_toolbox_attendance(u,sheet,date '2026-01-02','troop-meeting','Fictional patrol attendance',jsonb_build_object(scout::text,'absent'),1);exception when raise_exception then if sqlerrm<>'Only unit attendance editors may change activity details' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Patrol changed activity metadata';end if;
 data:=public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional patrol attendance',jsonb_build_object(scout::text,'excused'),1);
 if data->>'version'<>'2' then raise exception 'Patrol update failed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.parent'),true);
 data:=public.get_toolbox_attendance_record(u,sheet);
 if jsonb_array_length(data->'roster')<>1 or data->'roster'->0->>'status'<>'excused' or data->'roster'->0->>'can_edit'<>'false' then raise exception 'Parent projection wrong %',data;end if;
 if exists(select 1 from public.toolbox_attendance where id=sheet) then raise exception 'Parent raw roster leak';end if;
 denied:=false;begin perform public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional patrol attendance',jsonb_build_object(scout::text,'present'),2);exception when raise_exception then if sqlerrm<>'Attendance management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Parent write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.ordinary'),true);
 data:=public.get_toolbox_attendance_record(u,sheet);
 if jsonb_array_length(data->'roster')<>3 or data->'roster' @> jsonb_build_array(jsonb_build_object('member_id',other_scout,'status','absent')) or data->'roster' @> '[{"can_edit":true}]'::jsonb then raise exception 'Unit viewer or untouched rows incorrect %',data;end if;
 foreach k in array array['other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;begin perform public.get_toolbox_attendance_record(u,sheet);exception when raise_exception then if sqlerrm<>'Attendance access required' then raise;end if;denied:=true;end;
  if not denied or exists(select 1 from public.toolbox_attendance where id=sheet) then raise exception 'Unauthorized record %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 select jsonb_object_agg(x->>'member_id','present') into statuses from public.toolbox_attendance a cross join lateral jsonb_array_elements(a.roster) x where a.id=sheet;
 data:=public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional patrol attendance',statuses,2);
 if jsonb_array_length(data->'roster')<>3 or data->>'version'<>'3' or data->>'submitted_by_member_id'<>scout::text then raise exception 'Manager update or attribution failed';end if;
end;$$;
reset role;
update public.patrol_members set patrol_position=null where unit_id=current_setting('lp_res.unit')::uuid and member_id=current_setting('lp_res.scout_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; sheet uuid:=current_setting('lp_res.attendance')::uuid; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 if public.get_toolbox_attendance_access(u)->>'can_view'<>'false' then raise exception 'Patrol revocation failed';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.delegated'),true);
 if public.get_toolbox_attendance_access(u)->>'can_manage'<>'false' then raise exception 'Delegation override ignored';end if;
 begin perform public.delete_toolbox_attendance(u,sheet,3);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Viewer could delete';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if not public.delete_toolbox_attendance(u,sheet,3) then raise exception 'Manage delete failed';end if;
end;$$;
reset role;
rollback;
