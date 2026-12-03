-- 112B: All fixtures are fictional; rollback after verifying position isolation.
begin;
do $$
declare u uuid; actor uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('multi.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Multi Position Patrol') returning id into p;
 perform set_config('multi.patrol',p::text,true);
 foreach mode in array array['admin','scout','parent','peer','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Multi Position Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Multi '||mode,case when mode in ('scout','peer') then 'youth' else 'adult' end) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='peer' then 'scout' else mode end);
   perform set_config('multi.member_'||mode,m::text,true);
   if mode='scout' then
    insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,'scribe');
   elsif mode='peer' then
    insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position) values(u,p,m,'patrol-leader');
    insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,m,'historian');
   elsif mode='parent' then
    insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions) values(u,m,'committee-member',array['treasurer']);
   end if;
  end if;
  perform set_config('multi.actor_'||mode,actor::text,true);
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
 values(u,current_setting('multi.member_parent')::uuid,current_setting('multi.member_scout')::uuid,'parent');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('multi.unit')::uuid; p uuid:=current_setting('multi.patrol')::uuid; scout uuid:=current_setting('multi.member_scout')::uuid; adult uuid:=current_setting('multi.member_parent')::uuid;
 r jsonb; a jsonb; denied boolean; mode text;
begin
 if has_function_privilege('anon','public.save_toolbox_scout_positions(uuid,uuid,integer,text[],uuid,text,text)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_adult_position_list(uuid,uuid,integer,text[],text[])','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_scout_responsibilities','UPDATE')
 or has_table_privilege('authenticated','public.toolbox_adult_positions','UPDATE') then raise exception 'FAIL: position grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('multi.actor_admin'),true);
 r:=public.get_toolbox_scout_responsibility(u,scout);
 if r->'troop_positions' is distinct from '["scribe"]'::jsonb then raise exception 'FAIL: legacy Scout position';end if;
 r:=public.get_toolbox_adult_positions(u,adult);
 if r->'unit_positions' is distinct from '["committee-member"]'::jsonb then raise exception 'FAIL: legacy adult position';end if;
 r:=public.save_toolbox_scout_positions(u,scout,1,array['scribe','quartermaster'],p,null,'assistant-patrol-leader');
 if r->'troop_positions' is distinct from '["quartermaster","scribe"]'::jsonb or r->>'patrol_position' is distinct from 'assistant-patrol-leader' or r->>'version' is distinct from '2' then raise exception 'FAIL: multiple Scout positions';end if;
 r:=public.save_toolbox_adult_position_list(u,adult,1,array['committee-member','assistant-scoutmaster'],array['treasurer','equipment']);
 if r->'unit_positions' is distinct from '["assistant-scoutmaster","committee-member"]'::jsonb or r->'committee_positions' is distinct from '["equipment","treasurer"]'::jsonb or r->>'version' is distinct from '2' then raise exception 'FAIL: multiple adult positions';end if;
 denied:=false;begin perform public.save_toolbox_scout_responsibility(u,scout,2,'scribe',p,'assistant-patrol-leader',null);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: stale client erased Scout positions';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,adult,2,'committee-member',array['treasurer']);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: stale client erased adult positions';end if;
 denied:=false;begin perform public.save_toolbox_scout_positions(u,scout,2,array['scribe','scribe'],p,'assistant-patrol-leader',null);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: duplicate positions';end if;
 denied:=false;begin perform public.save_toolbox_adult_position_list(u,adult,2,array['admin'],array[]::text[]);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: role injection';end if;
 denied:=false;begin perform public.save_toolbox_scout_positions(u,scout,1,array['scribe'],p,'assistant-patrol-leader',null);
 exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: version guard';end if;
 foreach mode in array array['scout','parent','peer','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('multi.actor_'||mode),true);
  denied:=false;begin perform public.save_toolbox_scout_positions(u,scout,2,array['senior-patrol-leader'],p,'assistant-patrol-leader',null);
  exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: unauthorized Scout edit';end if;
  denied:=false;begin perform public.save_toolbox_adult_position_list(u,adult,2,array['scoutmaster'],array[]::text[]);
  exception when raise_exception then denied:=true;end;if not denied then raise exception 'FAIL: unauthorized adult edit';end if;
  a:=public.get_toolbox_leadership_report_access(u);
  if (a->>'supervisor')::boolean then raise exception 'FAIL: unrelated oversight';end if;
  if mode in ('scout','parent') and (select count(*) from jsonb_array_elements(a->'assignments') x where x->>'owner_member_id'=scout::text)<>3 then raise exception 'FAIL: own or linked report positions';end if;
  if mode='peer' and exists(select 1 from jsonb_array_elements(a->'assignments') x where x->>'owner_member_id'=scout::text) then raise exception 'FAIL: unrelated report scope';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('multi.actor_admin'),true);
 r:=public.save_toolbox_scout_positions(u,scout,2,array['scribe','assistant-senior-patrol-leader'],p,'assistant-patrol-leader','assistant-patrol-leader');
 if r->>'version' is distinct from '3' then raise exception 'FAIL: supervisory edit';end if;
 perform set_config('request.jwt.claim.sub',current_setting('multi.actor_scout'),true);
 a:=public.get_toolbox_leadership_report_access(u);
 if not (a->>'supervisor')::boolean or not public.can_manage_toolbox_announcements(u) then raise exception 'FAIL: ASPL oversight';end if;
 perform set_config('request.jwt.claim.sub',current_setting('multi.actor_parent'),true);
 if public.can_manage_toolbox_announcements(u) or (public.get_toolbox_leadership_report_access(u)->>'supervisor')::boolean then raise exception 'FAIL: adult positions changed account permissions';end if;
 perform set_config('request.jwt.claim.sub',current_setting('multi.actor_admin'),true);
 r:=public.get_toolbox_patrol_roster_positions(u,p);
 if not exists(select 1 from jsonb_array_elements(r->'members') x where x->>'member_id'=scout::text and x->'troop_positions'='["assistant-senior-patrol-leader","scribe"]'::jsonb) then raise exception 'FAIL: patrol roster positions';end if;
end;
$$;
reset role;
do $$
declare u uuid:=current_setting('multi.unit')::uuid; scout uuid:=current_setting('multi.member_scout')::uuid; adult uuid:=current_setting('multi.member_parent')::uuid;
begin
 if not exists(select 1 from public.user_roles where unit_id=u and profile_id=current_setting('multi.actor_parent')::uuid and role_code='parent') then raise exception 'FAIL: account role changed';end if;
 update public.members set active=false where unit_id=u and id in(scout,adult);
 if exists(select 1 from public.toolbox_scout_responsibilities where unit_id=u and member_id=scout and (position_code is not null or cardinality(extra_position_codes)>0))
 or exists(select 1 from public.toolbox_adult_positions where unit_id=u and member_id=adult and (unit_position is not null or cardinality(extra_unit_positions)>0 or cardinality(committee_positions)>0)) then raise exception 'FAIL: inactive positions not cleared';end if;
end;
$$;
rollback;
