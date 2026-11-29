-- 027B: rollback-only fictional roster access and leadership checks.
-- Apply 027 first; no actual Scout sign-in or changes to consent gates.
begin;
do $$
declare u uuid; admin_id uuid; p1 uuid; p2 uuid; child uuid; peer uuid; other_scout uuid;
 parent_id uuid:=gen_random_uuid(); leader_id uuid:=gen_random_uuid(); outsider_id uuid:=gen_random_uuid(); actor uuid;
 parent_member uuid; leader_member uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 select ur.profile_id into admin_id from public.user_roles ur
 join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
 join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
 where ur.unit_id=u and ur.role_code='admin' and m.active and m.member_type='adult' limit 1;
 if admin_id is null then raise exception 'Active test administrator required';end if;
 for actor in select unnest(array[parent_id,leader_id,outsider_id]) loop
   insert into auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
   values(actor,'authenticated','authenticated',actor::text||'@example.invalid',now(),now(),now(),'{}','{}');
   insert into public.profiles(id,display_name) values(actor,'Fictional Position Roster Account') on conflict(id) do nothing;
 end loop;
 insert into public.patrols(unit_id,name) values(u,'Fictional Position Roster A '||gen_random_uuid()) returning id into p1;
 insert into public.patrols(unit_id,name) values(u,'Fictional Position Roster B '||gen_random_uuid()) returning id into p2;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Position Roster Scout','youth') returning id into child;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Position Roster Peer','youth') returning id into peer;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Other Scout','youth') returning id into other_scout;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Position Roster Parent','adult') returning id into parent_member;
 insert into public.members(unit_id,display_name,member_type) values(u,'Fictional Position Roster Leader','adult') returning id into leader_member;
 insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p1,child),(u,p1,peer),(u,p2,other_scout);
 insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code) values(u,child,'scribe'),(u,other_scout,'historian');
 insert into public.member_accounts(profile_id,unit_id,member_id) values(parent_id,u,parent_member),(leader_id,u,leader_member);
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,parent_member,child,'parent');
 insert into public.user_roles(profile_id,unit_id,role_code) values(parent_id,u,'parent'),(leader_id,u,'leader');
 perform set_config('roster.positions.test',jsonb_build_object('u',u,'admin',admin_id,'parent',parent_id,'leader',leader_id,'outsider',outsider_id,'p1',p1,'p2',p2,'child',child,'peer',peer,'other',other_scout)::text,true);
end;
$$;
set local role authenticated;
do $$
declare f jsonb:=current_setting('roster.positions.test')::jsonb; u uuid:=(f->>'u')::uuid; p1 uuid:=(f->>'p1')::uuid; p2 uuid:=(f->>'p2')::uuid;
 child uuid:=(f->>'child')::uuid; peer uuid:=(f->>'peer')::uuid; other_scout uuid:=(f->>'other')::uuid;
 actor uuid; mode text; result jsonb; i integer; denied boolean; pid uuid; allowed boolean;
begin
 if has_function_privilege('anon','public.get_toolbox_patrol_roster_positions(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_patrol_leadership(uuid,uuid,uuid,uuid,uuid,uuid)','EXECUTE')
 or has_table_privilege('authenticated','public.patrol_members','INSERT,UPDATE,DELETE')
 then raise exception 'FAIL: roster privileges';end if;
 for mode in select unnest(array['admin','parent','leader','outsider']) loop
   actor:=(f->>mode)::uuid;
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   if mode='admin' then perform public.save_toolbox_patrol_leadership(u,p1,child,peer,null,null);end if;
   for i in 1..2 loop
     pid:=case when i=1 then p1 else p2 end;
     allowed:=mode in ('admin','leader') or (mode='parent' and i=1);
     denied:=false;result:=null;
     begin result:=public.get_toolbox_patrol_roster_positions(u,pid);
     exception when raise_exception then if sqlerrm<>'Patrol roster access required' then raise;end if;denied:=true;end;
     if denied=allowed then raise exception 'FAIL: roster scope % %',mode,i;end if;
     if allowed then
       if jsonb_array_length(result->'members')<>case when i=1 then 2 else 1 end then raise exception 'FAIL: roster member count';end if;
       if (result->>'can_manage')::boolean is distinct from (mode='admin') then raise exception 'FAIL: edit flag';end if;
       if i=1 and (result->'members'->0->>'troop_position' is distinct from 'scribe' or result->'members'->1->>'troop_position' is not null) then raise exception 'FAIL: troop positions';end if;
       if i=2 and result->'members'->0->>'troop_position' is distinct from 'historian' then raise exception 'FAIL: other patrol troop position';end if;
       if mode<>'admin' and exists(select 1 from jsonb_array_elements(result->'members') m where m->>'member_id' is not null) then raise exception 'FAIL: non-admin member ID';end if;
       if exists(select 1 from jsonb_array_elements(result->'members') m where (m-array['member_id','display_name','position','troop_position'])<>'{}'::jsonb) then raise exception 'FAIL: extra roster fields';end if;
       if i=1 and (result->'members'->0->>'position' is distinct from 'patrol-leader' or result->'members'->1->>'position' is distinct from 'assistant-patrol-leader') then raise exception 'FAIL: leadership ordering';end if;
     end if;
   end loop;
   if mode<>'admin' then
     denied:=false;
     begin perform public.save_toolbox_patrol_leadership(u,p1,peer,child,child,peer);
     exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
     if not denied then raise exception 'FAIL: non-admin assignment';end if;
   end if;
 end loop;
 actor:=(f->>'admin')::uuid;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 for i in 1..3 loop
   denied:=false;
   begin
     case i
       when 1 then perform public.save_toolbox_patrol_leadership(u,p1,child,child,child,peer);
       when 2 then perform public.save_toolbox_patrol_leadership(u,p1,other_scout,peer,child,peer);
       when 3 then perform public.save_toolbox_patrol_leadership(u,p1,peer,child,null,null);
     end case;
   exception when raise_exception then
     if sqlerrm not in ('Choose different patrol leaders','Select an active Scout assigned to this patrol','Patrol leadership changed; refresh before saving') then raise;end if;
     denied:=true;
   end;
   if not denied then raise exception 'FAIL: rejected assignment %',i;end if;
 end loop;
 perform public.save_toolbox_patrol_leadership(u,p1,peer,child,child,peer);
 perform public.assign_toolbox_patrol(u,peer,p2);
 if exists(select 1 from public.patrol_members where unit_id=u and member_id=peer and patrol_position is not null) then raise exception 'FAIL: transferred position retained';end if;
 perform public.set_toolbox_member_active(u,child,false);
 if exists(select 1 from public.patrol_members where unit_id=u and member_id=child and patrol_position is not null) then raise exception 'FAIL: inactive position retained';end if;
 result:=public.get_toolbox_patrol_roster_positions(u,p1);
 if jsonb_array_length(result->'members')<>0 then raise exception 'FAIL: inactive Scout visible';end if;
end;
$$;
reset role;
rollback;
select 'PASS: scoped roster, minimal fields, leadership edit authorization, transfers and deactivation' as result;
