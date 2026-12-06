-- Rollback-only; all accounts and equipment here are fictional.
begin;
do $$
declare u uuid; other uuid; p uuid; a uuid; m uuid; mode text; sug uuid;
begin
 insert into public.units(name,slug) values('Fictional QM Unit','fictional-qm-test') returning id into u;
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-qm-other') returning id into other;
 perform set_config('qm153.unit',u::text,true);perform set_config('qm153.other',other::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Falcons') returning id into p;
 perform set_config('qm153.patrol',p::text,true);
 insert into toolbox_private.quartermaster_items(unit_id,name,category,condition) values(u,'Fictional starter tent','Tents','unverified') returning id into sug;
 perform set_config('qm153.suggestion',sug::text,true);
 foreach mode in array array['admin','manager','leader','equipment','parent','scout','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional '||mode);
  perform set_config('qm153.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional '||mode,case when mode in ('manager','scout') then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  perform set_config('qm153.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode in ('admin','inactive') then 'admin' when mode in ('leader','equipment') then 'leader' when mode='parent' then 'parent' else 'scout' end);
  if mode='manager' then insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code,extra_position_codes)
   values(u,m,'scribe',array['quartermaster']);end if;
  if mode='equipment' then insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
   values(u,m,'committee-member',array['equipment']);end if;
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('qm153.unit')::uuid; other uuid:=current_setting('qm153.other')::uuid;
 pat uuid:=current_setting('qm153.patrol')::uuid; cat uuid; g uuid; a uuid; b uuid; r jsonb; data jsonb; rows jsonb;
 v jsonb; rec jsonb; denied boolean; mode text; old_code text; n integer;
begin
 if has_table_privilege('authenticated','toolbox_private.qm_assets','UPDATE')
 or has_table_privilege('authenticated','toolbox_private.qm_history','DELETE')
 or has_table_privilege('anon','toolbox_private.qm_assets','SELECT')
 or has_function_privilege('anon','public.get_toolbox_quartermaster_v2(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.save_toolbox_quartermaster_item(uuid,uuid,text,text,text,text,text,boolean,integer)','EXECUTE')
 then raise exception 'FAIL: direct privileges or legacy bypass';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qm153.admin'),true);
 data:=public.get_toolbox_quartermaster_v2(u);
 if data->>'access'<>'admin' or jsonb_array_length(data->'assets')<>0 or jsonb_array_length(data->'categories')<>14
 or jsonb_array_length(data->'suggestions')<>1 then raise exception 'FAIL: default categories and suggestions';end if;
 select (x->>'id')::uuid into cat from jsonb_array_elements(data->'categories') x where x->>'name'='Tents';
 perform set_config('request.jwt.claim.sub',current_setting('qm153.manager'),true);
 r:=public.add_toolbox_qm_assets(u,null,jsonb_build_object('name','Fictional Coleman tent','category_id',cat,'brand','Coleman','model','4-person'),6,
  jsonb_build_object('condition','good','patrol_id',pat),current_setting('qm153.suggestion')::uuid);
 if jsonb_array_length(r)<>6 or (select count(distinct x->>'asset_id') from jsonb_array_elements(r) x)<>6 then raise exception 'FAIL: batch IDs';end if;
 if r->0->>'asset_id'<>'TENT-001' or r->5->>'asset_id'<>'TENT-006' then raise exception 'FAIL: asset prefixes';end if;
 g:=(r->0->>'group_id')::uuid;a:=(r->0->>'id')::uuid;b:=(r->1->>'id')::uuid;old_code:=r->0->>'asset_id';
 data:=public.get_toolbox_quartermaster_v2(u);
 if jsonb_array_length(data->'groups')<>1 or jsonb_array_length(data->'assets')<>6 or jsonb_array_length(data->'suggestions')<>0 then raise exception 'FAIL: verified count';end if;
 r:=public.add_toolbox_qm_assets(u,g,'{}',1,'{"condition":"broken"}');
 if r->0->>'status'<>'needs-repair' or r->0->>'asset_id'<>'TENT-007' then raise exception 'FAIL: add to group and broken safeguard';end if;
 rec:=jsonb_build_object('recipient_type','patrol','recipient_id',pat,'expected_return',current_date+1);
 rows:=jsonb_build_array(jsonb_build_object('id',a,'version',1),jsonb_build_object('id',b,'version',1));
 r:=public.transact_toolbox_qm_assets(u,'checkout',rows,rec);
 if jsonb_array_length(r)<>2 or exists(select 1 from jsonb_array_elements(r) x where x->>'status'<>'checked-out') then raise exception 'FAIL: batch checkout';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(u,'checkout',rows,rec);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate or stale checkout';end if;
 r:=public.transact_toolbox_qm_assets(u,'return',jsonb_build_array(jsonb_build_object('id',a,'version',2,'condition','broken','note','Fictional damaged pole')),'{}');
 if r->0->>'status'<>'needs-repair' then raise exception 'FAIL: damaged return';end if;
 data:=public.get_toolbox_quartermaster_v2(u);
 if (select count(*) from jsonb_array_elements(data->'assets') x where x->>'status'='checked-out')<>1 then raise exception 'FAIL: partial return';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(u,'complete-repair',jsonb_build_array(jsonb_build_object('id',a,'version',3,'condition','broken')),'{}');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: broken repair completion';end if;
 r:=public.transact_toolbox_qm_assets(u,'complete-repair',jsonb_build_array(jsonb_build_object('id',a,'version',3,'condition','fair')),'{"note":"Pole replaced","cost":"12.50"}');
 if r->0->>'status'<>'available' or r->0->>'last_maintenance_at' is null then raise exception 'FAIL: repair completion';end if;
 r:=public.transact_toolbox_qm_assets(u,'missing',jsonb_build_array(jsonb_build_object('id',b,'version',2)),'{"note":"Not returned"}');
 if r->0->>'status'<>'missing' then raise exception 'FAIL: missing checkout';end if;
 r:=public.transact_toolbox_qm_assets(u,'inspect',jsonb_build_array(jsonb_build_object('id',b,'version',3,'condition','good','decision','found'),jsonb_build_object('id',a,'version',4,'condition','poor','decision','accounted')),'{}');
 if jsonb_array_length(r)<>2 or exists(select 1 from jsonb_array_elements(r) x where x->>'status'<>'available' or x->>'last_inspection_at' is null) then raise exception 'FAIL: inspection/found';end if;
 data:=public.get_toolbox_quartermaster_v2(u);
 if (select count(*) from jsonb_array_elements(data->'assets') x where x->>'status'='available')<>6 then raise exception 'FAIL: uninspected items changed';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(u,'retire',jsonb_build_array(jsonb_build_object('id',a,'version',5)),'{}');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: manager retirement';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qm153.admin'),true);
 r:=public.transact_toolbox_qm_assets(u,'retire',jsonb_build_array(jsonb_build_object('id',a,'version',5)),'{}');
 if r->0->>'status'<>'retired' then raise exception 'FAIL: retirement';end if;
 r:=public.add_toolbox_qm_assets(u,g,'{}',1,'{"condition":"good"}');
 if r->0->>'asset_id'=old_code or r->0->>'asset_id'<>'TENT-008' then raise exception 'FAIL: ID reuse';end if;
 if jsonb_array_length(public.get_toolbox_qm_history(u,a,0))<5 then raise exception 'FAIL: retained history';end if;
 perform public.save_toolbox_qm_category(u,cat,'Fictional renamed tents',5,true);
 data:=public.get_toolbox_quartermaster_v2(u);
 if jsonb_array_length(data->'assets')<>8 or not exists(select 1 from jsonb_array_elements(data->'categories') x where x->>'id'=cat::text and (x->>'archived')::boolean) then raise exception 'FAIL: archived category retention';end if;
 foreach mode in array array['leader','equipment','parent','scout','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('qm153.'||mode),true);
  if mode in ('leader','equipment') then
   data:=public.get_toolbox_quartermaster_v2(u);
   if data->>'access'<>(case mode when 'equipment' then 'manager' else 'reader' end) then raise exception 'FAIL: role %',mode;end if;
   if mode='leader' and jsonb_array_length(data->'members')<>0 then raise exception 'FAIL: reader roster';end if;
  else
   denied:=false;begin perform public.get_toolbox_quartermaster_v2(u);exception when others then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized read %',mode;end if;
  end if;
  if mode<>'equipment' then
   denied:=false;begin perform public.add_toolbox_qm_assets(u,g,'{}',1,'{"condition":"good"}');exception when others then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('qm153.admin'),true);
 denied:=false;begin perform public.get_toolbox_quartermaster_v2(other);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit read';end if;
 denied:=false;begin perform public.transact_toolbox_qm_assets(other,'edit',jsonb_build_array(jsonb_build_object('id',b,'version',4)),'{"notes":"Forbidden"}');exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit write';end if;
end;$$;
reset role;
update public.toolbox_scout_responsibilities set extra_position_codes=array[]::text[] where unit_id=current_setting('qm153.unit')::uuid and member_id=current_setting('qm153.member_manager')::uuid;
set local role authenticated;
do $$
declare denied boolean:=false;
begin
 perform set_config('request.jwt.claim.sub',current_setting('qm153.manager'),true);
 begin perform public.get_toolbox_quartermaster_v2(current_setting('qm153.unit')::uuid);exception when others then denied:=true;end;
 if not denied then raise exception 'FAIL: Quartermaster position revocation';end if;
end;$$;
reset role;
rollback;
