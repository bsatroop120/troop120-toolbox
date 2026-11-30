-- 068B: rollback-only presence isolation, deduplication, expiry, and membership checks.
begin;
do $$
declare u uuid; other_u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional Presence Unit','fictional-presence-unit') returning id into other_u;
 perform set_config('presence_test.unit',u::text,true);
 perform set_config('presence_test.other',other_u::text,true);
 foreach mode in array array['admin','leader','parent','scout','inactive','outsider'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Presence '||mode);
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Presence '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
   end if;
   perform set_config('presence_test.'||mode,actor::text,true);
 end loop;
 perform set_config('presence_test.tab1',gen_random_uuid()::text,true);
 perform set_config('presence_test.tab2',gen_random_uuid()::text,true);
 perform set_config('presence_test.tab3',gen_random_uuid()::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('presence_test.unit')::uuid;
 tab1 uuid:=current_setting('presence_test.tab1')::uuid; tab2 uuid:=current_setting('presence_test.tab2')::uuid;
 tab3 uuid:=current_setting('presence_test.tab3')::uuid; denied boolean; mode text;
begin
 if has_table_privilege('anon','public.toolbox_presence','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.toolbox_presence','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.heartbeat_toolbox_presence(uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.leave_toolbox_presence(uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: presence privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.admin'),true);
 if public.heartbeat_toolbox_presence(u,tab1)<>1 or public.heartbeat_toolbox_presence(u,tab2)<>1 then raise exception 'FAIL: count multiple tabs';end if;
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.scout'),true);
 if public.heartbeat_toolbox_presence(u,tab3)<>2 then raise exception 'FAIL: count unique accounts';end if;
 perform public.leave_toolbox_presence(u,tab1);
 if public.heartbeat_toolbox_presence(u,tab3)<>2 then raise exception 'FAIL: other-account removal';end if;
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.admin'),true);
 perform public.leave_toolbox_presence(u,tab1);
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.scout'),true);
 if public.heartbeat_toolbox_presence(u,tab3)<>2 then raise exception 'FAIL: sign-out of one tab';end if;
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.admin'),true);
 perform public.leave_toolbox_presence(u,tab2);
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.scout'),true);
 if public.heartbeat_toolbox_presence(u,tab3)<>1 then raise exception 'FAIL: last tab signout';end if;
 foreach mode in array array['leader','parent'] loop
  perform set_config('request.jwt.claim.sub',current_setting('presence_test.'||mode),true);
  if public.heartbeat_toolbox_presence(u,tab1)<>2 then raise exception 'FAIL: member heartbeat %',mode;end if;
  perform public.leave_toolbox_presence(u,tab1);
 end loop;
 foreach mode in array array['inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('presence_test.'||mode),true);
  denied:=false;
  begin perform public.heartbeat_toolbox_presence(u,tab1);
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized heartbeat %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.admin'),true);
 denied:=false;
 begin perform public.heartbeat_toolbox_presence(current_setting('presence_test.other')::uuid,tab1);
 exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit heartbeat';end if;
end;
$$;
reset role;
update public.toolbox_presence set last_seen=clock_timestamp()-interval '3 minutes' where unit_id=current_setting('presence_test.unit')::uuid;
set local role authenticated;
do $$
begin
 perform set_config('request.jwt.claim.sub',current_setting('presence_test.admin'),true);
 if public.heartbeat_toolbox_presence(current_setting('presence_test.unit')::uuid,current_setting('presence_test.tab1')::uuid)<>1 then raise exception 'FAIL: expiry';end if;
end;
$$;
reset role;
do $$
begin
 if (select count(*) from public.toolbox_presence where unit_id=current_setting('presence_test.unit')::uuid)<>1 then raise exception 'FAIL: expired row pruning';end if;
end;
$$;
rollback;
