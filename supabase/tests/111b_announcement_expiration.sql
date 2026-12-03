-- 111B: Expiration, permissions, timezone conversion, active cap, and editable archive.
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
declare u uuid:=current_setting('announce_test.unit')::uuid; keep uuid; expired uuid; future_id uuid; future_local timestamp:=(now() at time zone 'America/New_York')+interval '1 day'; old_local timestamp:=(now() at time zone 'America/New_York')-interval '1 day'; mode text; denied boolean; n int; i int;
begin
 if has_function_privilege('anon','public.save_toolbox_announcement(uuid,uuid,text,timestamp without time zone,text,timestamptz)','EXECUTE') or has_table_privilege('authenticated','public.toolbox_announcements','UPDATE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 keep:=public.save_toolbox_announcement(u,null,'Fixture permanent',null,null,null);
 expired:=public.save_toolbox_announcement(u,null,'Fixture expired',old_local,null,null);
 future_id:=public.save_toolbox_announcement(u,null,'Fixture future',future_local,null,null);
 if not exists(select 1 from public.toolbox_announcements where id=keep and expires_at is null) or not exists(select 1 from public.toolbox_announcements where id=future_id and expires_at=future_local at time zone 'America/New_York') or not exists(select 1 from public.toolbox_announcements where id=expired and expires_at<now()) then raise exception 'FAIL: expiry conversion or admin archive';end if;
 foreach mode in array array['leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  if exists(select 1 from public.toolbox_announcements where id=expired) then raise exception 'FAIL: expired announcement visible to %',mode;end if;
  if mode<>'outsider' and (select count(*) from public.toolbox_announcements where id in(keep,future_id))<>2 then raise exception 'FAIL: active announcement visibility %',mode;end if;
  denied:=false;begin perform public.save_toolbox_announcement(u,null,'Denied',null,null,null);exception when raise_exception then if sqlerrm<>'Announcement management access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized write';end if;
 end loop;
 foreach mode in array array['spl','aspl'] loop
  perform set_config('request.jwt.claim.sub',current_setting('announce_test.'||mode),true);
  if not exists(select 1 from public.toolbox_announcements where id=expired) then raise exception 'FAIL: youth manager archive';end if;
  perform public.save_toolbox_announcement(u,expired,'Fixture expired',null,'Fixture expired',old_local at time zone 'America/New_York');
  perform public.save_toolbox_announcement(u,expired,'Fixture expired',old_local,'Fixture expired',null);
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('announce_test.admin'),true);
 denied:=false;begin perform public.save_toolbox_announcement(u,expired,'Stale',null,'Fixture expired',null);exception when raise_exception then if sqlerrm<>'Announcement changed; reload before editing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale edit';end if;
 denied:=false;begin perform public.save_toolbox_announcement(u,null,'DST gap',timestamp '2027-03-14 02:30',null,null);exception when raise_exception then if sqlerrm<>'That Eastern Time does not exist due to daylight saving time' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: nonexistent time';end if;
 for i in 1..28 loop perform public.save_toolbox_announcement(u,null,'Fixture active '||i,null,null,null);end loop;
 denied:=false;begin perform public.save_toolbox_announcement(u,null,'31st active',null,null,null);exception when raise_exception then if sqlerrm<>'Maximum 30 active announcements' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: active capacity';end if;
 perform public.save_toolbox_announcement(u,null,'Another archived notice',old_local,null,null);
 perform public.save_toolbox_announcement(u,keep,'Fixture permanent',old_local,'Fixture permanent',null);
 perform public.add_toolbox_leadership_announcement(u,'Replacement active');
 if (select count(*) from public.toolbox_announcements where unit_id=u and (expires_at is null or expires_at>now()))<>30 then raise exception 'FAIL: expiration frees active capacity';end if;
end;$$;
reset role;
rollback;
