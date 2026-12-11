-- 063B: Fixture-only adult positions, permission and lifecycle regression tests.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; other_u uuid; other_member uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('adult_pos.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional Adult Position Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Position Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'admin' else mode end);
   perform set_config('adult_pos.member_'||mode,member::text,true);
  end if;
  perform set_config('adult_pos.'||mode,actor::text,true);
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Unlinked Adult','adult',true) returning id into member;
 perform set_config('adult_pos.unlinked',member::text,true);
 insert into public.units(name,slug) values('Fictional Other Adult Position Unit','fictional-other-adult-position') returning id into other_u;
 insert into public.members(unit_id,display_name,member_type) values(other_u,'Fictional Other Adult','adult') returning id into other_member;
 perform set_config('adult_pos.other_unit',other_u::text,true);
 perform set_config('adult_pos.other_member',other_member::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('adult_pos.unit')::uuid; parent_id uuid:=current_setting('adult_pos.member_parent')::uuid; r jsonb; mode text; denied boolean; code text;
begin
 if has_table_privilege('authenticated','public.toolbox_adult_positions','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('anon','public.toolbox_adult_positions','SELECT')
 or has_function_privilege('anon','public.get_toolbox_adult_positions(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_adult_positions(uuid,uuid,integer,text,text[])','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('adult_pos.admin'),true);
 r:=public.get_toolbox_adult_positions(u,parent_id);
 if r->>'version'<>'0' or r->>'can_manage'<>'true' then raise exception 'FAIL: initial positions';end if;
 r:=public.save_toolbox_adult_positions(u,parent_id,0,'committee-member',array['treasurer','advancement']);
 if r->>'unit_position'<>'committee-member' or r->'committee_positions'<> '["advancement","treasurer"]'::jsonb or r->>'version'<>'1' then raise exception 'FAIL: assignment';end if;
 perform public.save_toolbox_adult_positions(u,current_setting('adult_pos.unlinked')::uuid,0,'assistant-scoutmaster',array['equipment']);
 perform public.save_toolbox_adult_positions(u,current_setting('adult_pos.member_admin')::uuid,0,'scoutmaster',array[]::text[]);
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('adult_pos.'||mode),true);
  denied:=false;
  begin r:=public.get_toolbox_adult_positions(u,parent_id);
  exception when raise_exception then if sqlerrm<>'Adult profile access required' then raise;end if;denied:=true;end;
  if mode='parent' then
   if denied or r->>'can_manage'<>'false' or r->>'unit_position'<>'committee-member' then raise exception 'FAIL: parent own view';end if;
  elsif not denied then raise exception 'FAIL: other adult profile read';end if;
  if mode='leader' then
   r:=public.get_toolbox_adult_positions(u,current_setting('adult_pos.member_leader')::uuid);
   if r->>'can_manage'<>'false' then raise exception 'FAIL: leader own view';end if;
  end if;
  denied:=false;
  begin perform public.save_toolbox_adult_positions(u,parent_id,1,'scoutmaster',array[]::text[]);
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized write';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('adult_pos.admin'),true);
 denied:=false;begin perform public.save_toolbox_adult_positions(u,parent_id,0,'scoutmaster',array[]::text[]);
 exception when raise_exception then if sqlerrm<>'Adult positions changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale edit';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,current_setting('adult_pos.member_scout')::uuid,0,'committee-member',array[]::text[]);
 exception when raise_exception then if sqlerrm<>'Active adult required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: youth assignment';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,current_setting('adult_pos.member_inactive')::uuid,0,'committee-member',array[]::text[]);
 exception when raise_exception then if sqlerrm<>'Active adult required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: inactive assignment';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,parent_id,1,'admin',array[]::text[]);
 exception when raise_exception then if sqlerrm<>'Invalid adult troop position' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: role injection';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,parent_id,1,'committee-member',array['admin']);
 exception when raise_exception then if sqlerrm<>'Invalid committee assignments' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid functional position';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(u,parent_id,1,'committee-member',array['treasurer','treasurer']);
 exception when raise_exception then if sqlerrm<>'Invalid committee assignments' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicates';end if;
 denied:=false;begin perform public.save_toolbox_adult_positions(current_setting('adult_pos.other_unit')::uuid,current_setting('adult_pos.other_member')::uuid,0,'committee-member',array[]::text[]);
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross unit write';end if;
end;
$$;
reset role;
do $$
declare u uuid:=current_setting('adult_pos.unit')::uuid; p uuid:=current_setting('adult_pos.member_parent')::uuid;
begin
 if (select array_agg(role_code order by role_code) from public.user_roles where unit_id=u and profile_id=current_setting('adult_pos.parent')::uuid)<>array['parent']::text[] then raise exception 'FAIL: position granted access role';end if;
 update public.members set active=false where unit_id=u and id=p;
 if not exists(select 1 from public.toolbox_adult_positions where unit_id=u and member_id=p and unit_position is null and cardinality(committee_positions)=0 and version=2) then raise exception 'FAIL: deactivation clear';end if;
end;
$$;
rollback;
