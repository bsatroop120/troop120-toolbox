-- Synthetic fixture, rolled back; no hosted or external document access.
begin;
do $$
declare u uuid; v uuid; actor uuid; m uuid; child uuid; k text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional phase 3 permissions other','fictional-phase3-other') returning id into v;
 foreach k in array array['site','asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','delegated','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional phase 3 permission '||k);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional phase 3 permission '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case k when 'site' then 'admin' when 'parent' then 'parent' when 'scout' then 'scout' when 'delegated' then 'unit_admin' else 'leader' end);
  if k='linked' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k not in ('site','noassignment','scout') then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,case when k in ('asm','both','linked','inactive','unverified') then 'assistant-scoutmaster' else 'committee-member' end,
    case when k in ('treasurer','both','parent') then array['treasurer'] when k in ('secretary','delegated') then array['secretary'] else array[]::text[] end);
  end if;
  perform set_config('phase3.'||k,actor::text,true);perform set_config('phase3.'||k||'_member',m::text,true);
 end loop;
 child:=current_setting('phase3.scout_member')::uuid;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('phase3.linked_member')::uuid,child,'parent'),(u,current_setting('phase3.parent_member')::uuid,child,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('phase3.linked_member')::uuid,child,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,child,'scribe');
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'attendance',false)
 on conflict(unit_id,permission_code) do update set enabled=false;
 perform set_config('phase3.unit',u::text,true);perform set_config('phase3.other',v::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase3.unit')::uuid; s jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase3.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if s->'enforced_features' ? 'reports' or s->'enforced_features' ? 'attendance' then raise exception 'FAIL: unreleased features';end if;
 begin perform public.save_toolbox_adult_position_permissions(u,0,'{"attendance:treasurer":"None"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: save unreleased features';end if;
end;$$;
reset role;
insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(current_setting('phase3.unit')::uuid,1,$matrix${"adult-admin":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"None","meeting-plans":"View","announcements":"None"},"adult-leader":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"None","meeting-plans":"View","announcements":"None"},"parent":{"reports":"Linked Scout","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Inherit – View Only","quartermaster":"None","meeting-plans":"View","announcements":"None"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"Own Reports","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"Edit","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"}}$matrix$::jsonb,array['plc-agendas','meeting-plans','committee-minutes','reports','attendance'],current_setting('phase3.site')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('phase3.unit')::uuid; v uuid:=current_setting('phase3.other')::uuid; child uuid:=current_setting('phase3.scout_member')::uuid; s jsonb; a jsonb; k text; denied boolean; sheet uuid; rid uuid; statuses jsonb;
begin
 if has_function_privilege('authenticated','toolbox_private.adult_report_attendance_level(uuid,uuid,text,integer)','execute') then raise exception 'FAIL: unsafe grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.asm'),true);
 if public.get_toolbox_leadership_report_access(u)->>'supervisor'<>'true' or public.get_toolbox_attendance_access(u)->>'can_manage'<>'true' then raise exception 'FAIL: default grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if not (s->'enforced_features' @> '["reports","attendance"]'::jsonb) then raise exception 'FAIL: metadata';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"reports:treasurer":"Edit"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: report editor allowed';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"attendance:treasurer":"Create"}');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid attendance level';end if;
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"treasurer":"Create","plc-agendas:treasurer":"View","reports:assistant-scoutmaster":"None","reports:committee-member":"None","reports:treasurer":"View","attendance:assistant-scoutmaster":"None","attendance:committee-member":"None","attendance:treasurer":"View","attendance:secretary":"Edit"}');
 if s->>'revision'<>'1' or s->'overrides'->>'treasurer'<>'Create' then raise exception 'FAIL: atomic save';end if;
 denied:=false;begin perform public.set_toolbox_leadership_permission_release(u,0,1,false);exception when raise_exception then if sqlerrm not like 'Reset adult position%' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: deactivation bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.scout'),true);
 s:=public.save_toolbox_monthly_leadership_report_state(u,child,'scribe',null,date '2026-01-01',null,'','Draft','',0,false);rid:=(s->>'id')::uuid;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.treasurer'),true);
 if exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'FAIL: adult review leaked draft';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.linked'),true);
 if not exists(select 1 from public.toolbox_leadership_reports where id=rid) then raise exception 'FAIL: independent linked parent draft access';end if;
 s:=public.save_toolbox_monthly_leadership_report_state(u,child,'scribe',null,date '2026-01-01',rid,'Submitted by family','','',1,true);
 if s->>'submitted_by_member_id'<>current_setting('phase3.linked_member') then raise exception 'FAIL: parent attribution';end if;
 foreach k in array array['asm','treasurer','both','secretary','linked','parent','inactive','unverified','delegated','noassignment'] loop
  perform set_config('request.jwt.claim.sub',current_setting('phase3.'||k),true);
  if (exists(select 1 from public.toolbox_leadership_reports where id=rid)) is distinct from (k in ('treasurer','both','secretary','linked','parent','delegated','noassignment')) then raise exception 'FAIL: report read %',k;end if;
  a:=public.get_toolbox_attendance_access(u);
  if (a->>'can_view')::boolean is distinct from (k not in ('asm','inactive','unverified')) or (a->>'can_edit')::boolean is distinct from (k in ('secretary','noassignment')) or (a->>'can_manage')::boolean is distinct from (k='noassignment') then raise exception 'FAIL: attendance % %',k,a;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.treasurer'),true);
 denied:=false;begin perform public.save_toolbox_monthly_leadership_report_state(u,child,'scribe',null,date '2026-01-01',rid,'Forbidden','','',2,true);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: reviewer wrote report';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.secretary'),true);
 select jsonb_object_agg(x->>'member_id','present') into statuses from jsonb_array_elements(public.get_toolbox_attendance_roster(u)) x;
 s:=public.save_toolbox_attendance(u,null,date '2026-01-01','troop-meeting','Fictional phase 3 attendance',statuses,0);sheet:=(s->>'id')::uuid;
 s:=public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional phase 3 attendance',statuses,1);
 if s->>'version'<>'2' then raise exception 'FAIL: edit attendance';end if;
 denied:=false;begin perform public.delete_toolbox_attendance(u,sheet,2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: Edit deleted attendance';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.treasurer'),true);
 if public.get_toolbox_attendance_record(u,sheet)->>'id'<>sheet::text then raise exception 'FAIL: view attendance';end if;
 denied:=false;begin perform public.save_toolbox_attendance(u,sheet,date '2026-01-01','troop-meeting','Fictional phase 3 attendance',statuses,2);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: View edited attendance';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.asm'),true);
 if exists(select 1 from public.toolbox_attendance where id=sheet) then raise exception 'FAIL: RLS attendance bypass';end if;
 denied:=false;begin perform public.get_toolbox_attendance_record(u,sheet);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: denied attendance RPC';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.linked'),true);
 s:=public.get_toolbox_attendance_record(u,sheet);
 if jsonb_array_length(s->'roster')<>1 or s->'roster'->0->>'member_id'<>child::text or s->'roster'->0->>'can_edit'<>'false' or exists(select 1 from public.toolbox_attendance where id=sheet) then raise exception 'FAIL: linked attendance scope';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.secretary'),true);
 if public.get_toolbox_attendance_access(v)->>'can_view'<>'false' then raise exception 'FAIL: cross-unit access';end if;
 perform set_config('phase3.sheet',sheet::text,true);perform set_config('phase3.report',rid::text,true);
end;$$;
reset role;
update public.toolbox_adult_positions set committee_positions=array[]::text[] where member_id=current_setting('phase3.both_member')::uuid;
update toolbox_private.leadership_permission_release set matrix=jsonb_set(jsonb_set(matrix,'{adult-leader,reports}','"None"'),'{adult-leader,attendance}','"View"') where unit_id=current_setting('phase3.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase3.unit')::uuid; s jsonb; sheet uuid:=current_setting('phase3.sheet')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase3.both'),true);
 if public.get_toolbox_attendance_access(u)->>'can_view'<>'false' then raise exception 'FAIL: assignment removal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.secretary'),true);
 if public.get_toolbox_attendance_access(u)->>'can_edit'<>'false' or public.get_toolbox_leadership_report_access(u)->>'supervisor'<>'false' then raise exception 'FAIL: account ceiling';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,1,'{"treasurer":"Create","plc-agendas:treasurer":"View"}');
 if s->>'revision'<>'2' or s->'overrides'<>'{"treasurer":"Create","plc-agendas:treasurer":"View"}'::jsonb then raise exception 'FAIL: reset preserves earlier settings';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase3.asm'),true);
 if public.get_toolbox_attendance_access(u)->>'can_view'<>'true' or public.get_toolbox_attendance_access(u)->>'can_edit'<>'false' then raise exception 'FAIL: restore current base';end if;
end;$$;
rollback;
