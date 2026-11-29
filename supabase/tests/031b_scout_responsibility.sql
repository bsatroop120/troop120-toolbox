-- 031B: disposable database; all fictional data rolls back.
begin;
do $$
declare u uuid; member uuid; actor uuid; mode text; p uuid; child uuid; peer uuid; other_u uuid; other_child uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.patrols(unit_id,name) values(u,'Fictional POR Patrol') returning id into p;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional POR Scout','youth') returning id into child;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional POR Peer','youth') returning id into peer;
 insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position) values(u,p,child,null),(u,p,peer,'patrol-leader');
 insert into public.units(name,slug) values('Fictional Other Unit','fictional-other-por') returning id into other_u;
 insert into public.members(unit_id,display_name,member_type) values(other_u,'Fictional Other Scout','youth') returning id into other_child;
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional POR Account');
   if mode='scout' then member:=child;
   elsif mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional POR Adult','adult',mode<>'inactive') returning id into member;
   end if;
   if mode<>'outsider' then
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'admin' else mode end);
     if mode='parent' then insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,member,child,'parent');end if;
     if mode='admin' then perform set_config('por.admin_member',member::text,true);end if;
   end if;
   perform set_config('por.'||mode,actor::text,true);
 end loop;
 perform set_config('por.unit',u::text,true);
 perform set_config('por.patrol',p::text,true);
 perform set_config('por.child',child::text,true);
 perform set_config('por.peer',peer::text,true);
 perform set_config('por.other_unit',other_u::text,true);
 perform set_config('por.other_child',other_child::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('por.unit')::uuid; p uuid:=current_setting('por.patrol')::uuid;
 child uuid:=current_setting('por.child')::uuid; peer uuid:=current_setting('por.peer')::uuid;
 actor uuid; mode text; r jsonb; denied boolean;
begin
 if has_table_privilege('authenticated','public.toolbox_scout_responsibilities','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','public.toolbox_scout_responsibilities','SELECT')
 or has_function_privilege('anon','public.get_toolbox_scout_responsibility(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_scout_responsibility(uuid,uuid,integer,text,uuid,text,text)','EXECUTE')
 then raise exception 'FAIL: privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('por.admin'),true);
 r:=public.get_toolbox_scout_responsibility(u,child);
 if (r->>'version')::integer<>0 or not (r->>'can_manage')::boolean then raise exception 'FAIL: initial profile';end if;
 r:=public.save_toolbox_scout_responsibility(u,child,0,'quartermaster',p,null,'assistant-patrol-leader');
 if r->>'troop_position' is distinct from 'quartermaster' or r->>'patrol_position' is distinct from 'assistant-patrol-leader' or (r->>'version')::integer<>1 then raise exception 'FAIL: assignment';end if;
 if not exists(select 1 from public.patrol_members where unit_id=u and member_id=child and patrol_position='assistant-patrol-leader') then raise exception 'FAIL: shared patrol roster';end if;
 denied:=false;
 begin perform public.save_toolbox_scout_responsibility(u,child,1,'scribe',p,'assistant-patrol-leader','patrol-leader');
 exception when raise_exception then if sqlerrm<>'Patrol position already assigned; use Patrol Roster to change leadership' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: occupied patrol position';end if;
 denied:=false;
 begin perform public.save_toolbox_scout_responsibility(u,child,0,'scribe',p,'assistant-patrol-leader',null);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;
 begin perform public.save_toolbox_scout_responsibility(u,current_setting('por.admin_member')::uuid,0,'scribe',null,null,null);
 exception when raise_exception then if sqlerrm<>'Active Scout required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: adult assignment';end if;
 denied:=false;
 begin perform public.save_toolbox_scout_responsibility(current_setting('por.other_unit')::uuid,current_setting('por.other_child')::uuid,0,'scribe',null,null,null);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit write';end if;
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('por.'||mode),true);
   denied:=false;r:=null;
   begin r:=public.get_toolbox_scout_responsibility(u,child);
   exception when raise_exception then if sqlerrm<>'Scout profile access required' then raise;end if;denied:=true;end;
   if denied=(mode in ('leader','parent','scout')) then raise exception 'FAIL: profile scope';end if;
   if not denied and (r->>'troop_position' is distinct from 'quartermaster' or (r->>'can_manage')::boolean) then raise exception 'FAIL: read-only position';end if;
   denied:=false;
   begin perform public.save_toolbox_scout_responsibility(u,child,1,'scribe',p,'assistant-patrol-leader',null);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write';end if;
   if mode in ('parent','scout') then
     denied:=false;
     begin perform public.get_toolbox_scout_responsibility(u,peer);
     exception when raise_exception then denied:=true;end;
     if not denied then raise exception 'FAIL: unrelated Scout access';end if;
   end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('por.admin'),true);
 r:=public.save_toolbox_scout_responsibility(u,child,1,'scribe',p,'assistant-patrol-leader',null);
 if r->>'troop_position' is distinct from 'scribe' or r->>'patrol_position' is not null or (r->>'version')::integer<>2 then raise exception 'FAIL: edit and clear';end if;
 perform public.save_toolbox_scout_responsibility(u,child,2,'scribe',p,null,'assistant-patrol-leader');
end;
$$;
reset role;
-- Fixture-only deactivation checks both independently stored assignments clear.
update public.members set active=false where id=current_setting('por.child')::uuid;
do $$
begin
 if exists(select 1 from public.toolbox_scout_responsibilities where member_id=current_setting('por.child')::uuid and position_code is not null)
 or exists(select 1 from public.patrol_members where member_id=current_setting('por.child')::uuid and patrol_position is not null)
 then raise exception 'FAIL: deactivation clears positions';end if;
end;
$$;
rollback;
