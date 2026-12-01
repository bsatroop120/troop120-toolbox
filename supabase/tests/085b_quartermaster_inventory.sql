-- 085B: Synthetic equipment and accounts; rollback-only.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('qm.test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Quartermaster Patrol') returning id into p;
 foreach mode in array array['admin','leader','parent','quartermaster','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Quartermaster '||mode);
  perform set_config('qm.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Quartermaster '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  perform set_config('qm.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('quartermaster','spl','aspl') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
   values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'quartermaster' end);
  end if;
  if mode='unassigned' then insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);end if;
 end loop;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('qm.test.unit')::uuid; r jsonb; d jsonb; item uuid; mode text; denied boolean; p uuid;
begin
 if has_table_privilege('authenticated','toolbox_private.quartermaster_items','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','toolbox_private.quartermaster_history','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('authenticated','toolbox_private.can_administer_quartermaster(uuid)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_quartermaster(uuid,boolean)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.admin'),true);
 r:=public.save_toolbox_quartermaster_item(u,null,'Fictional Tent','Tents','T-001','Gear shelf','good',true,0);
 item:=(r->>'id')::uuid;
 d:=public.get_toolbox_quartermaster(u,true);
 if not (d->>'can_admin')::boolean or jsonb_array_length(d->'items')<>1 then raise exception 'FAIL: add';end if;
 p:=(d->'patrols'->0->>'id')::uuid;
 foreach mode in array array['admin','leader','parent','quartermaster','spl','aspl','unassigned'] loop
  perform set_config('request.jwt.claim.sub',current_setting('qm.test.'||mode),true);
  d:=public.get_toolbox_quartermaster(u,false);
  if (d->>'can_edit')::boolean is distinct from (mode in ('admin','leader','quartermaster','spl','aspl')) then raise exception 'FAIL: write scope %',mode;end if;
  if (d->>'can_admin')::boolean is distinct from (mode in ('admin','quartermaster')) then raise exception 'FAIL: admin scope %',mode;end if;
  if mode not in ('admin','quartermaster') then
   denied:=false;begin perform public.get_toolbox_quartermaster(u,true);exception when raise_exception then if sqlerrm<>'Quartermaster administration access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized catalog read %',mode;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.quartermaster'),true);
 r:=public.update_toolbox_quartermaster_item(u,item,'checkout',p,'good','Campout',1);
 if r->>'status'<>'checked-out' or r->>'assigned_to' is null then raise exception 'FAIL: checkout';end if;
 denied:=false;
 begin perform public.update_toolbox_quartermaster_item(u,item,'checkin',null,'fair','Stale',1);exception when raise_exception then if sqlerrm<>'Equipment changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'checkin',null,'repair','Broken pole',2);
 if r->>'status'<>'available' or r->>'condition'<>'repair' then raise exception 'FAIL: checkin';end if;
 denied:=false;
 begin perform public.update_toolbox_quartermaster_item(u,item,'checkout',null,'repair','',3);exception when raise_exception then if sqlerrm<>'Equipment is not available for checkout' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: damaged checkout';end if;
 if jsonb_array_length(public.get_toolbox_quartermaster_history(u,item))<>3 then raise exception 'FAIL: transaction history';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'condition',null,'good','Repaired pole',3);
 foreach mode in array array['parent','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('qm.test.'||mode),true);
  denied:=false;begin perform public.update_toolbox_quartermaster_item(u,item,'missing',null,'good','',4);exception when raise_exception then if sqlerrm<>'Quartermaster management access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized edit %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.leader'),true);
 denied:=false;begin perform public.save_toolbox_quartermaster_item(u,item,'Invalid','Tents','','','good',true,4);exception when raise_exception then if sqlerrm<>'Quartermaster administration access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized catalog edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.admin'),true);
 r:=public.save_toolbox_quartermaster_item(u,item,'Fictional Tent','Tents','T-001','Gear shelf','good',false,4);
 if jsonb_array_length(public.get_toolbox_quartermaster(u,false)->'items')<>0 or jsonb_array_length(public.get_toolbox_quartermaster(u,true)->'items')<>1 then raise exception 'FAIL: archive';end if;
 r:=public.save_toolbox_quartermaster_item(u,item,'Fictional Tent','Tents','T-001','Gear shelf','good',true,5);
 if not (r->>'active')::boolean then raise exception 'FAIL: restore';end if;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.outsider'),true);
 denied:=false;begin perform public.get_toolbox_quartermaster(u,false);exception when raise_exception then if sqlerrm<>'Quartermaster access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: outsider read';end if;
 -- Verify the assigned Quartermaster can manage the catalog but not other administration.
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.quartermaster'),true);
 d:=public.get_toolbox_quartermaster(u,true);
 if not (d->>'can_admin')::boolean then raise exception 'FAIL: assigned Quartermaster catalog';end if;
 r:=public.save_toolbox_quartermaster_item(u,null,'Fictional Stove','Cooking','Q-002','Shelf','good',true,0);
 item:=(r->>'id')::uuid;
 perform set_config('qm.test.catalog_item',item::text,true);
 r:=public.save_toolbox_quartermaster_item(u,item,'Updated Stove','Cooking','Q-002','Shelf 2','fair',true,1);
 if r->>'name'<>'Updated Stove' then raise exception 'FAIL: Quartermaster edit';end if;
 r:=public.save_toolbox_quartermaster_item(u,item,'Updated Stove','Cooking','Q-002','Shelf 2','fair',false,2);
 if (r->>'active')::boolean then raise exception 'FAIL: Quartermaster archive';end if;
 r:=public.save_toolbox_quartermaster_item(u,item,'Updated Stove','Cooking','Q-002','Shelf 2','fair',true,3);
 if not (r->>'active')::boolean then raise exception 'FAIL: Quartermaster restore';end if;
 denied:=false;begin perform public.get_toolbox_scoutbook_report(u);exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated administrator access';end if;
 foreach mode in array array['leader','spl','aspl','parent','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('qm.test.'||mode),true);
  denied:=false;begin perform public.save_toolbox_quartermaster_item(u,item,'Unauthorized','Cooking','Q-002','','good',true,4);exception when raise_exception then if sqlerrm<>'Quartermaster administration access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized catalog mutation %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.leader'),true);
 r:=public.update_toolbox_quartermaster_item(u,item,'checkout',null,'fair','Leader checkout',4);
 if r->>'status'<>'checked-out' then raise exception 'FAIL: leader checkout';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'checkin',null,'fair','Returned',5);
end;$$;
reset role;
-- Simulate normal reassignment of the troop position.
update public.toolbox_scout_responsibilities set position_code=null
 where unit_id=current_setting('qm.test.unit')::uuid and member_id=current_setting('qm.test.member_quartermaster')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('qm.test.unit')::uuid; i uuid:=current_setting('qm.test.catalog_item')::uuid; denied boolean; d jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('qm.test.quartermaster'),true);
 d:=public.get_toolbox_quartermaster(u,false);
 if (d->>'can_admin')::boolean or (d->>'can_edit')::boolean then raise exception 'FAIL: revoked position';end if;
 denied:=false;begin perform public.get_toolbox_quartermaster(u,true);exception when raise_exception then if sqlerrm<>'Quartermaster administration access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: revoked catalog read';end if;
 denied:=false;begin perform public.save_toolbox_quartermaster_item(u,i,'Unauthorized','Cooking','Q-002','','good',true,6);exception when raise_exception then if sqlerrm<>'Quartermaster administration access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: revoked catalog write';end if;
end;$$;
reset role;
rollback;
