-- 086B: Validate seed entries, checkout safety and verification using synthetic accounts.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('qm.seed.test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Starter Inventory Patrol') returning id into p;
 foreach mode in array array['admin','leader','parent','quartermaster','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Starter Inventory '||mode);
  perform set_config('qm.seed.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Starter Inventory '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  perform set_config('qm.seed.test.member_'||mode,m::text,true);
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
declare u uuid:=current_setting('qm.seed.test.unit')::uuid; d jsonb; r jsonb; item uuid; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('qm.seed.test.quartermaster'),true);
 d:=public.get_toolbox_quartermaster(u,true);
 if jsonb_array_length(d->'items')<>34 then raise exception 'FAIL: starter count';end if;
 if exists(select 1 from jsonb_array_elements(d->'items') i
  where i->>'condition'<>'unverified' or i->>'asset_tag'<>'' or i->>'storage_location'<>'' or i->>'assigned_to'<>'')
 then raise exception 'FAIL: unverified starter data';end if;
 select (i->>'id')::uuid into item from jsonb_array_elements(d->'items') i where i->>'name'='Troop tent';
 if item is null then raise exception 'FAIL: starter tent';end if;
 if jsonb_array_length(public.get_toolbox_quartermaster_history(u,item))<>1 then raise exception 'FAIL: starter history';end if;
 denied:=false;
 begin perform public.update_toolbox_quartermaster_item(u,item,'checkout',null,'good','',1);
 exception when raise_exception then if sqlerrm<>'Verify equipment before recording transactions' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unverified checkout';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'condition',null,'good','Physical item confirmed',1);
 if r->>'condition'<>'good' then raise exception 'FAIL: verification';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'checkout',null,'good','Campout',2);
 if r->>'status'<>'checked-out' then raise exception 'FAIL: verified checkout';end if;
 r:=public.update_toolbox_quartermaster_item(u,item,'checkin',null,'fair','Returned',3);
 if r->>'status'<>'available' or r->>'condition'<>'fair' then raise exception 'FAIL: verified checkin';end if;
 -- A suggestion that the troop does not own can be archived without inventing a condition.
 select (i->>'id')::uuid into item from jsonb_array_elements(d->'items') i where i->>'name'='Camp chair';
 r:=public.save_toolbox_quartermaster_item(u,item,'Camp chair','Storage & Transport','','','unverified',false,1);
 if (r->>'active')::boolean then raise exception 'FAIL: archive suggestion';end if;
 if jsonb_array_length(public.get_toolbox_quartermaster(u,false)->'items')<>33
 then raise exception 'FAIL: archive visibility';end if;
end;$$;
reset role;
rollback;
