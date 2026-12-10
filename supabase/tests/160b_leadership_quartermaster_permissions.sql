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
-- Enable only Quartermaster on fictional records.
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; d jsonb:=current_setting('lp_res.matrix')::jsonb;
begin
 d:=jsonb_set(d,'{quartermaster,quartermaster}','"Manage"');
 d:=jsonb_set(d,'{adult-leader,quartermaster}','"Edit"');
 d:=jsonb_set(d,'{adult-admin,quartermaster}','"Manage"');
 d:=jsonb_set(d,'{troop-member,quartermaster}','"View"');
 insert into toolbox_private.unit_admin_permission_overrides(unit_id,permission_code,enabled) values(u,'equipment',false)
 on conflict(unit_id,permission_code) do update set enabled=false;
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_by)
 values(u,1,d,array['quartermaster'],current_setting('lp_res.site')::uuid);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; v uuid:=current_setting('lp_res.other')::uuid; scout uuid:=current_setting('lp_res.scout_member')::uuid; cat uuid; group_id uuid; asset uuid; repair_asset uuid; data jsonb; rows jsonb; k text; denied boolean;
begin
 if has_function_privilege('authenticated','toolbox_private.lp_qm_summary(uuid)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_quartermaster_v2(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.save_toolbox_quartermaster_item(uuid,uuid,text,text,text,text,text,boolean,integer)','EXECUTE')
 or has_table_privilege('authenticated','toolbox_private.qm_assets','SELECT')
 or has_table_privilege('authenticated','toolbox_private.qm_checkouts','SELECT')
 or has_table_privilege('authenticated','toolbox_private.qm_repairs','SELECT') then raise exception 'Raw table or legacy bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 data:=public.get_toolbox_quartermaster_v2(u);
 if data->>'access'<>'admin' then raise exception 'Multiple-position Manage incorrect';end if;
 select (x->>'id')::uuid into strict cat from jsonb_array_elements(data->'categories') x where x->>'name'='Tents';
 rows:=public.add_toolbox_qm_assets(u,null,jsonb_build_object('name','Fictional Test Tent','category_id',cat,'notes','PRIVATE-GROUP-NOTE'),2,'{"condition":"good","notes":"PRIVATE-ASSET-NOTE"}',null);
 asset:=(rows->0->>'id')::uuid; repair_asset:=(rows->1->>'id')::uuid;group_id:=(rows->0->>'group_id')::uuid;
 perform set_config('lp_res.qm_asset',asset::text,true);
 perform set_config('lp_res.qm_repair_asset',repair_asset::text,true);
 perform public.save_toolbox_qm_category(u,null,'Fictional Extra Category',90,false);
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.leader'),true);
 if public.get_toolbox_quartermaster_v2(u)->>'access'<>'manager' then raise exception 'Edit should permit ordinary transactions';end if;
 rows:=public.transact_toolbox_qm_assets(u,'checkout',jsonb_build_array(jsonb_build_object('id',asset,'version',1)),jsonb_build_object('recipient_type','scout','recipient_id',scout,'expected_return',current_date+1,'note','PRIVATE-CHECKOUT-NOTE'));
 if rows->0->>'status'<>'checked-out' then raise exception 'Edit checkout denied';end if;
 rows:=public.transact_toolbox_qm_assets(u,'repair',jsonb_build_array(jsonb_build_object('id',repair_asset,'version',1)),jsonb_build_object('issue','PRIVATE-REPAIR-ISSUE','assigned_to',scout,'note','PRIVATE-REPAIR-NOTE'));
 if rows->0->>'status'<>'needs-repair' then raise exception 'Edit repair denied';end if;
 denied:=false;begin perform public.save_toolbox_qm_category(u,null,'Forbidden Category',90,false);exception when raise_exception then if sqlerrm<>'Quartermaster administrator required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Edit can manage categories';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(u,'retire',jsonb_build_array(jsonb_build_object('id',repair_asset,'version',2)),'{}');exception when raise_exception then if sqlerrm<>'Quartermaster administrator required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Edit can retire';end if;
 foreach k in array array['parent','ordinary','delegated'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  data:=public.get_toolbox_quartermaster_v2(u);
  if data->>'access'<>'reader' or data->>'summary_only'<>'true' or jsonb_array_length(data->'assets')<>2
   or jsonb_array_length(data->'members')<>0 or data::text like '%PRIVATE-%' or data::text like '%'||scout::text||'%'
   or data->'assets' @> '[{"checkout":{"recipient_type":"scout"}}]'::jsonb or data->'assets' @> '[{"repair":{"issue":"PRIVATE-REPAIR-ISSUE"}}]'::jsonb
   or not data->'assets' @> '[{"status":"checked-out","checkout":{"recipient_name":"Checked out"}},{"status":"needs-repair","repair":{"issue":"Repair needed"}}]'::jsonb
  then raise exception 'Reader summary or delegation cap incorrect for %: %',k,data;end if;
  denied:=false;begin perform public.transact_toolbox_qm_assets(u,'return',jsonb_build_array(jsonb_build_object('id',asset,'version',2,'condition','good')),'{}');exception when raise_exception then if sqlerrm<>'Quartermaster management access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Reader could write %',k;end if;
  denied:=false;begin perform public.get_toolbox_qm_history(u,asset,0);exception when raise_exception then if sqlerrm<>'Quartermaster management access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Reader could access transaction history %',k;end if;
 end loop;
 foreach k in array array['other','inactive','unverified','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;begin perform public.get_toolbox_quartermaster_v2(u);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Unauthorized inventory %',k;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('lp_res.scout'),true);
 rows:=public.transact_toolbox_qm_assets(u,'retire',jsonb_build_array(jsonb_build_object('id',repair_asset,'version',2)),'{}');
 if rows->0->>'status'<>'retired' then raise exception 'Manage retirement failed';end if;
 denied:=false;begin perform public.get_toolbox_quartermaster_v2(v);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'Cross-unit inventory';end if;
end;$$;
reset role;
update public.toolbox_scout_responsibilities set extra_position_codes=array['assistant-senior-patrol-leader']::text[] where unit_id=current_setting('lp_res.unit')::uuid and member_id=current_setting('lp_res.scout_member')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('lp_res.unit')::uuid; k text; denied boolean;
begin
 foreach k in array array['scout','parent'] loop
  perform set_config('request.jwt.claim.sub',current_setting('lp_res.'||k),true);
  denied:=false;begin perform public.get_toolbox_quartermaster_v2(u);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'Removed assignment retains access %',k;end if;
 end loop;
end;$$;
reset role;
rollback;
