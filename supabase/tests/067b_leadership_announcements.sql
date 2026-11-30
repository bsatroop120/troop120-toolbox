-- 067B: Regression tests for announcement-only youth leadership access.
begin;
do $$
declare u uuid; other_u uuid; p uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Announcement Other Unit','fictional-announcement-other') returning id into other_u;
 insert into public.patrols(unit_id,name) values(u,'Fictional Announcement Patrol '||gen_random_uuid()) returning id into p;
 perform set_config('announce_test.unit',u::text,true);
 perform set_config('announce_test.other',other_u::text,true);
 foreach mode in array array['admin','leader','spl','aspl','apl','pl','scribe','scout','parent','inactive','outsider','former','no_role'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Announcement '||mode);
  perform set_config('announce_test.'||mode,actor::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional Announcement '||mode,case when mode in ('admin','leader','parent') then 'adult' else 'youth' end,mode<>'inactive') returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
  if mode<>'no_role' then
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode in ('admin','leader','parent') then mode else 'scout' end);
  end if;
  perform set_config('announce_test.member_'||mode,member::text,true);
  if mode in ('spl','aspl','inactive','no_role','scribe','former') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
    values(u,member,case when mode='aspl' then 'assistant-senior-patrol-leader' when mode='scribe' then 'scribe' when mode='former' then null else 'senior-patrol-leader' end);
  elsif mode in ('pl','apl') then
   insert into public.patrol_members(unit_id,patrol_id,member_id,patrol_position)
     values(u,p,member,case when mode='apl' then 'assistant-patrol-leader' else 'patrol-leader' end);
  end if;
 end loop;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
   values(u,current_setting('announce_test.member_parent')::uuid,current_setting('announce_test.member_spl')::uuid,'parent');
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('announce_test.unit')::uuid; other_u uuid:=current_setting('announce_test.other')::uuid;
 mode text; permitted boolean; denied boolean; announcement uuid; shared_announcement uuid;
begin
 if has_table_privilege('anon','public.toolbox_announcements','SELECT')
  or has_table_privilege('authenticated','public.toolbox_announcements','INSERT,UPDATE,DELETE,TRUNCATE')
  or has_function_privilege('anon','public.can_manage_toolbox_announcements(uuid)','EXECUTE')
  or has_function_privilege('anon','public.add_toolbox_leadership_announcement(uuid,text)','EXECUTE')
  or has_function_privilege('anon','public.remove_toolbox_leadership_announcement(uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 shared_announcement:=public.add_toolbox_leadership_announcement(u,'Fictional shared notice');
 foreach mode in array array['admin','leader','spl','aspl','apl','pl','scribe','scout','parent','inactive','outsider','former','no_role'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  permitted:=mode in ('admin','spl','aspl');
  if public.can_manage_toolbox_announcements(u) is distinct from permitted then raise exception 'FAIL: capability %',mode;end if;
  if public.can_manage_toolbox_announcements(other_u) is distinct from false then raise exception 'FAIL: cross unit';end if;
  if mode in ('spl','aspl') and public.can_manage_toolbox_albums(u) then raise exception 'FAIL: admin escalation';end if;
  denied:=false;announcement:=null;
  begin announcement:=public.add_toolbox_leadership_announcement(u,'Fictional leadership notice');
  exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
  if denied=permitted then raise exception 'FAIL: add scope %',mode;end if;
  if permitted then
    if announcement is null or not public.remove_toolbox_leadership_announcement(u,announcement) then raise exception 'FAIL: remove own %',mode;end if;
  else
    denied:=false;
    begin perform public.remove_toolbox_leadership_announcement(u,shared_announcement);
    exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
    if not denied then raise exception 'FAIL: remove scope %',mode;end if;
  end if;
 end loop;
 -- SPL may manage an existing troop announcement; no authorship restriction.
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.spl'),true);
 if not public.remove_toolbox_leadership_announcement(u,shared_announcement) then raise exception 'FAIL: manage shared notice';end if;
end;
$$;
reset role;
-- Simulate the end of the SPL/ASPL term and confirm revocation without role changes.
update public.toolbox_scout_responsibilities set position_code=null
 where unit_id=current_setting('announce_test.unit')::uuid and member_id=current_setting('announce_test.member_spl')::uuid;
update public.members set active=false
 where unit_id=current_setting('announce_test.unit')::uuid and id=current_setting('announce_test.member_aspl')::uuid;
set local role authenticated;
do $$
declare u uuid:=current_setting('announce_test.unit')::uuid; mode text; denied boolean;
begin
 foreach mode in array array['spl','aspl'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  if public.can_manage_toolbox_announcements(u) then raise exception 'FAIL: revoked capability %',mode;end if;
  denied:=false;
  begin perform public.add_toolbox_leadership_announcement(u,'Fictional revoked notice');
  exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: revoked add %',mode;end if;
 end loop;
end;
$$;
reset role;
rollback;
