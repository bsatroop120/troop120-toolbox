-- Synthetic fixture, rolled back; no hosted or external document access.
begin;
do $$
declare u uuid; v uuid; actor uuid; m uuid; child uuid; k text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional phase 4 permissions other','fictional-phase4-other') returning id into v;
 foreach k in array array['site','asm','treasurer','both','secretary','linked','parent','inactive','unverified','noassignment','delegated','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',case when k='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional phase 4 permission '||k);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional phase 4 permission '||k,case when k='scout' then 'youth' else 'adult' end,k<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case k when 'site' then 'admin' when 'parent' then 'parent' when 'scout' then 'scout' when 'delegated' then 'unit_admin' else 'leader' end);
  if k='linked' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'parent');end if;
  if k not in ('site','noassignment','scout') then
   insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,case when k in ('asm','both','linked','inactive','unverified') then 'assistant-scoutmaster' else 'committee-member' end,
    case when k in ('treasurer','both','parent') then array['treasurer'] when k in ('secretary','delegated') then array['secretary'] else array[]::text[] end);
  end if;
  perform set_config('phase4.'||k,actor::text,true);perform set_config('phase4.'||k||'_member',m::text,true);
 end loop;
 child:=current_setting('phase4.scout_member')::uuid;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('phase4.linked_member')::uuid,child,'parent'),(u,current_setting('phase4.parent_member')::uuid,child,'guardian');
 insert into toolbox_private.scout_account_consent_events(unit_id,adult_member_id,scout_member_id,decision,notice_version)
 values(u,current_setting('phase4.linked_member')::uuid,child,'confirmed','scout-account-pilot-v1');
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes) values(u,child,'scribe',array['quartermaster','assistant-senior-patrol-leader']);
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'equipment',false),(u,'announcements',false)
 on conflict(unit_id,permission_code) do update set enabled=false;
 perform set_config('phase4.unit',u::text,true);perform set_config('phase4.other',v::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase4.unit')::uuid; s jsonb; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase4.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if s->'enforced_features' ? 'quartermaster' or s->'enforced_features' ? 'announcements' then raise exception 'FAIL: unreleased phase 4';end if;
 begin perform public.save_toolbox_adult_position_permissions(u,0,'{"quartermaster:treasurer":"View"}');exception when raise_exception then if sqlerrm not like 'Save existing Leadership Permissions%' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unreleased inventory override';end if;
end;$$;
reset role;
insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(current_setting('phase4.unit')::uuid,1,$matrix${"adult-admin":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"Manage","meeting-plans":"View","announcements":"Manage"},"adult-leader":{"reports":"View All","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Manage","quartermaster":"Manage","meeting-plans":"View","announcements":"Manage"},"parent":{"reports":"Linked Scout","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"Inherit – View Only","quartermaster":"Inherit – View Only","meeting-plans":"View","announcements":"Inherit – View Only"},"senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-senior-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"Edit"},"junior-assistant-scoutmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"assistant-patrol-leader":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-guide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"quartermaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"Manage","meeting-plans":"None","announcements":"None"},"scribe":{"reports":"Own Reports","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"Edit","quartermaster":"None","meeting-plans":"None","announcements":"None"},"historian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"librarian":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"instructor":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"chaplain-aide":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"den-chief":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"outdoor-ethics":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"webmaster":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"bugler":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"oa-representative":{"reports":"None","plc-agendas":"None","plc-minutes":"None","committee-minutes":"None","attendance":"None","quartermaster":"None","meeting-plans":"None","announcements":"None"},"troop-member":{"reports":"None","plc-agendas":"View","plc-minutes":"None","committee-minutes":"View","attendance":"None","quartermaster":"None","meeting-plans":"View","announcements":"None"}}$matrix$::jsonb,array['plc-agendas','meeting-plans','committee-minutes','reports','attendance','quartermaster','announcements'],current_setting('phase4.site')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('phase4.unit')::uuid; v uuid:=current_setting('phase4.other')::uuid; child uuid:=current_setting('phase4.scout_member')::uuid; s jsonb; a jsonb; k text; denied boolean; cat uuid; asset uuid; expired uuid; notice uuid; expected text;
begin
 if has_function_privilege('authenticated','toolbox_private.adult_report_attendance_level(uuid,uuid,text,integer)','execute')
 or has_table_privilege('authenticated','toolbox_private.qm_assets','select')
 or has_table_privilege('authenticated','public.toolbox_announcements','insert') then raise exception 'FAIL: unsafe direct access';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.asm'),true);
 if public.get_toolbox_quartermaster_v2(u)->>'access'<>'admin' or public.get_toolbox_announcement_access(u)->>'can_manage'<>'true' then raise exception 'FAIL: default grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.site'),true);
 s:=public.get_toolbox_adult_position_permissions(u);
 if not (s->'enforced_features' @> '["quartermaster","announcements"]'::jsonb) then raise exception 'FAIL: metadata';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"quartermaster:treasurer":"Create"}');exception when raise_exception then if sqlerrm<>'Invalid position permission settings' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid inventory level';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_permissions(u,0,'{"announcements:treasurer":"Create"}');exception when raise_exception then if sqlerrm<>'Invalid position permission settings' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid announcement level';end if;
 s:=public.save_toolbox_adult_position_permissions(u,0,'{"treasurer":"Create","reports:treasurer":"View","attendance:treasurer":"View","quartermaster:assistant-scoutmaster":"None","quartermaster:committee-member":"None","quartermaster:treasurer":"View","quartermaster:secretary":"Edit","announcements:assistant-scoutmaster":"None","announcements:committee-member":"None","announcements:treasurer":"View","announcements:secretary":"Edit"}');
 if s->>'revision'<>'1' or s->'overrides'->>'treasurer'<>'Create' or s->'overrides'->>'reports:treasurer'<>'View' then raise exception 'FAIL: atomic save';end if;
 denied:=false;begin perform public.set_toolbox_leadership_permission_release(u,0,1,false);exception when raise_exception then if sqlerrm not like 'Reset adult position%' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: release bypass';end if;
 -- Use authorized Scout positions to exercise existing inventory and publishing paths.
 expired:=public.save_toolbox_announcement(u,null,'Fictional expired phase 4 notice',timestamp '2000-02-01',null,null);
 perform set_config('request.jwt.claim.sub',current_setting('phase4.scout'),true);
 s:=public.get_toolbox_quartermaster_v2(u);
 if s->>'access'<>'admin' or public.get_toolbox_announcement_access(u)->>'can_edit'<>'true' then raise exception 'FAIL: Scout positions changed';end if;
 select (x->>'id')::uuid into strict cat from jsonb_array_elements(s->'categories') x where x->>'name'='Tents';
 s:=public.add_toolbox_qm_assets(u,null,jsonb_build_object('name','Fictional Phase 4 Tent','category_id',cat,'notes','PRIVATE-GROUP-PHASE4'),1,'{"condition":"good","notes":"PRIVATE-ASSET-PHASE4"}',null);
 asset:=(s->0->>'id')::uuid;
 notice:=public.save_toolbox_announcement(u,null,'Fictional active phase 4 notice',null,null,null);
 -- Both None means no inventory or archive administration, not no troop broadcasts.
 perform set_config('request.jwt.claim.sub',current_setting('phase4.asm'),true);
 denied:=false;begin perform public.get_toolbox_quartermaster_v2(u);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
 if not denied or public.get_toolbox_announcement_access(u)->>'can_view'<>'false'
 or exists(select 1 from public.toolbox_announcements where id=expired)
 or not exists(select 1 from public.toolbox_announcements where id=notice) then raise exception 'FAIL: denied staff access/broadcast';end if;
 -- A second allowed position grants only its own capped level.
 foreach k in array array['treasurer','both','secretary','linked','parent','delegated','noassignment'] loop
  perform set_config('request.jwt.claim.sub',current_setting('phase4.'||k),true);
  expected:=case k when 'secretary' then 'manager' when 'noassignment' then 'admin' else 'reader' end;
  s:=public.get_toolbox_quartermaster_v2(u);
  if s->>'access'<>expected then raise exception 'FAIL: equipment % %',k,s->>'access';end if;
  a:=public.get_toolbox_announcement_access(u);
  if a->>'can_view'<>'true' or (a->>'can_edit')::boolean is distinct from (k in ('secretary','noassignment')) or (a->>'can_manage')::boolean is distinct from (k='noassignment') then raise exception 'FAIL: announcement % %',k,a;end if;
  if expected='reader' and (s->>'summary_only'<>'true' or s::text like '%PRIVATE-%' or s->'members'<>'[]'::jsonb) then raise exception 'FAIL: inventory summary %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.secretary'),true);
 s:=public.transact_toolbox_qm_assets(u,'checkout',jsonb_build_array(jsonb_build_object('id',asset,'version',1)),jsonb_build_object('recipient_type','scout','recipient_id',child,'expected_return',current_date+1,'note','PRIVATE-CHECKOUT-PHASE4'));
 if s->0->>'status'<>'checked-out' then raise exception 'FAIL: authorized checkout';end if;
 denied:=false;begin perform public.save_toolbox_qm_category(u,null,'Forbidden Phase 4 Category',90,false);exception when raise_exception then if sqlerrm<>'Quartermaster administrator required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: Edit category management';end if;
 perform public.save_toolbox_announcement(u,notice,'Fictional edited phase 4 notice',null,'Fictional active phase 4 notice',null);
 denied:=false;begin perform public.remove_toolbox_announcement(u,notice);exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: Edit removed notice';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.treasurer'),true);
 s:=public.get_toolbox_quartermaster_v2(u);
 if s::text like '%PRIVATE-%' or s::text like '%'||child::text||'%' or not (s->'assets' @> '[{"status":"checked-out","checkout":{"recipient_name":"Checked out"}}]'::jsonb) then raise exception 'FAIL: private checkout leaked';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(u,'return',jsonb_build_array(jsonb_build_object('id',asset,'version',2,'condition','good')),'{}');exception when raise_exception then if sqlerrm<>'Quartermaster management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: reader changed inventory';end if;
 denied:=false;begin perform public.get_toolbox_qm_history(u,asset,0);exception when raise_exception then if sqlerrm<>'Quartermaster management access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: reader history leak';end if;
 denied:=false;begin perform public.save_toolbox_announcement(u,null,'Forbidden notice',null,null,null);exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
 if not denied or not exists(select 1 from public.toolbox_announcements where id=expired) then raise exception 'FAIL: reader announcement access';end if;
 foreach k in array array['inactive','unverified'] loop
  perform set_config('request.jwt.claim.sub',current_setting('phase4.'||k),true);
  denied:=false;begin perform public.get_toolbox_quartermaster_v2(u);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
  if not denied or public.get_toolbox_announcement_access(u)->>'can_view'<>'false' then raise exception 'FAIL: inactive or unverified staff %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.noassignment'),true);
 if not public.remove_toolbox_leadership_announcement(u,notice) then raise exception 'FAIL: Manage remove';end if;
 perform public.save_toolbox_qm_category(u,null,'Fictional Phase 4 Category',90,false);
 denied:=false;begin perform public.get_toolbox_quartermaster_v2(v);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
 if not denied or public.get_toolbox_announcement_access(v)->>'can_view'<>'false' then raise exception 'FAIL: cross-unit access';end if;
end;$$;
reset role;
-- Assignment revocation takes effect without editing the grid.
update public.toolbox_adult_positions set committee_positions=array[]::text[] where member_id=current_setting('phase4.both_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase4.unit')::uuid; denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase4.both'),true);
 begin perform public.get_toolbox_quartermaster_v2(u);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
 if not denied or public.get_toolbox_announcement_access(u)->>'can_view'<>'false' then raise exception 'FAIL: assignment revocation';end if;
end;$$;
reset role;
update toolbox_private.leadership_permission_release set matrix=jsonb_set(jsonb_set(matrix,'{adult-leader,quartermaster}','"View"'),'{adult-leader,announcements}','"None"') where unit_id=current_setting('phase4.unit')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('phase4.unit')::uuid; s jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('phase4.secretary'),true);
 if public.get_toolbox_quartermaster_v2(u)->>'access'<>'reader' or public.get_toolbox_announcement_access(u)->>'can_view'<>'false' then raise exception 'FAIL: account ceilings';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.site'),true);
 s:=public.save_toolbox_adult_position_permissions(u,1,'{"treasurer":"Create","reports:treasurer":"View","attendance:treasurer":"View"}');
 if s->>'revision'<>'2' or s->'overrides'<>'{"treasurer":"Create","reports:treasurer":"View","attendance:treasurer":"View"}'::jsonb then raise exception 'FAIL: reset preserves earlier phase';end if;
 perform set_config('request.jwt.claim.sub',current_setting('phase4.asm'),true);
 if public.get_toolbox_quartermaster_v2(u)->>'access'<>'reader' or public.get_toolbox_announcement_access(u)->>'can_view'<>'false' then raise exception 'FAIL: reset to current base';end if;
end;$$;
rollback;
