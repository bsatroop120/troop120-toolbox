-- 136B: Important notices, expiry, permissions, account-specific dismissal and revisions.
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
 regular uuid; first_id uuid; second_id uuid; expired uuid; later_id uuid; ver uuid; shown jsonb; first_items jsonb; mode text; denied boolean;
 future_local timestamp:=(now() at time zone 'America/New_York')+interval '1 day';
 old_local timestamp:=(now() at time zone 'America/New_York')-interval '1 day';
begin
 if has_table_privilege('authenticated','toolbox_private.login_announcement_acknowledgments','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_login_announcements(uuid)','EXECUTE') or has_function_privilege('anon','public.ack_toolbox_login_announcements(uuid,jsonb)','EXECUTE') or has_function_privilege('anon','public.save_toolbox_announcement_with_login(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 regular:=public.save_toolbox_announcement_with_login(u,null,'Fixture regular',null,null,null,false,null);
 first_id:=public.save_toolbox_announcement_with_login(u,null,'Fixture first important',future_local,null,null,true,null);
 second_id:=public.save_toolbox_announcement_with_login(u,null,'Fixture second important',null,null,null,true,null);
 expired:=public.save_toolbox_announcement_with_login(u,null,'Fixture expired important',old_local,null,null,true,null);
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>2 or not shown @> jsonb_build_array(jsonb_build_object('id',first_id),jsonb_build_object('id',second_id)) then raise exception 'FAIL: only active important notices';end if;
 if not exists(select 1 from public.toolbox_announcements where id=first_id and login_important and expires_at=future_local at time zone 'America/New_York') then raise exception 'FAIL: Eastern expiration';end if;
 foreach mode in array array['admin','leader','parent','scout','spl','aspl'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  if jsonb_array_length(public.get_toolbox_login_announcements(u))<>2 then raise exception 'FAIL: login visibility %',mode;end if;
  denied:=false;begin perform public.get_toolbox_login_announcements(other_u);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: cross-unit read';end if;
 end loop;
 foreach mode in array array['leader','parent','scout','outsider','inactive','no_role','former'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  denied:=false;begin perform public.save_toolbox_announcement_with_login(u,null,'Denied',null,null,null,true,null);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized publish %',mode;end if;
 end loop;
 foreach mode in array array['outsider','inactive','no_role'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  denied:=false;begin perform public.get_toolbox_login_announcements(u);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized read %',mode;end if;
  denied:=false;begin perform public.ack_toolbox_login_announcements(u,shown);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized dismissal %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 first_items:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>2 then raise exception 'FAIL: read must not dismiss';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 later_id:=public.save_toolbox_announcement_with_login(u,null,'Fixture later important',null,null,null,true,null);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 if public.ack_toolbox_login_announcements(u,first_items)<>2 then raise exception 'FAIL: dismiss shown messages';end if;
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>1 or not shown @> jsonb_build_array(jsonb_build_object('id',later_id)) then raise exception 'FAIL: new message hidden by earlier dismissal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.scout'),true);
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>3 then raise exception 'FAIL: dismissal affected another member';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 select login_revision into ver from public.toolbox_announcements where id=second_id;
 perform public.save_toolbox_announcement_with_login(u,second_id,'Fixture updated important',null,'Fixture second important',null,true,ver);
 denied:=false;begin perform public.save_toolbox_announcement_with_login(u,second_id,'Stale edit',null,'Fixture updated important',null,true,ver);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale revision';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 if public.ack_toolbox_login_announcements(u,first_items)<>1 then raise exception 'FAIL: old revision matched updated message';end if;
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>2 or not shown @> jsonb_build_array(jsonb_build_object('id',second_id),jsonb_build_object('id',later_id)) then raise exception 'FAIL: updated message should reappear';end if;
 if public.ack_toolbox_login_announcements(u,shown)<>2 then raise exception 'FAIL: second dismissal write';end if;
 if jsonb_array_length(public.get_toolbox_login_announcements(u))<>0 then raise exception 'FAIL: second dismissal read';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 -- Old editing clients also create a new revision when content changes.
 perform public.save_toolbox_announcement(u,second_id,'Legacy edit',null,'Fixture updated important',null);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.parent'),true);
 shown:=public.get_toolbox_login_announcements(u);
 if jsonb_array_length(shown)<>1 or not shown @> jsonb_build_array(jsonb_build_object('id',second_id,'body','Legacy edit')) then raise exception 'FAIL: legacy edit does not reappear';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.spl'),true);
 perform public.save_toolbox_announcement_with_login(u,null,'Delegated important announcement',null,null,null,true,null);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.aspl'),true);
 perform public.save_toolbox_announcement_with_login(u,null,'Delegated assistant announcement',null,null,null,true,null);
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 perform public.remove_toolbox_announcement(u,second_id);
 if exists(select 1 from public.toolbox_announcements where id=second_id) then raise exception 'FAIL: acknowledged announcement cannot be removed';end if;
end;$$;
reset role;
rollback;
