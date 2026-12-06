-- 150B: Formatting preserves existing announcement access and revision semantics.
begin;
do $$
declare u uuid; actor uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('rich_test.unit',u::text,true);
 foreach mode in array array['admin','scout'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional rich text '||mode);
  perform set_config('rich_test.'||mode,actor::text,true);
  insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional rich '||mode,case when mode='admin' then 'adult' else 'youth' end,true) returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,mode);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rich_test.unit')::uuid; a uuid; rev uuid; newrev uuid; denied boolean; doc jsonb:='[{"tag":"strong","children":["Campout"]}]'; shown jsonb;
begin
 if has_function_privilege('anon','public.save_toolbox_announcement_rich(uuid,uuid,text,timestamp without time zone,text,timestamptz,boolean,uuid,jsonb)','EXECUTE') then raise exception 'FAIL: anonymous write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rich_test.admin'),true);
 a:=public.save_toolbox_announcement_rich(u,null,'Campout',null,null,null,true,null,doc);
 select login_revision into rev from public.toolbox_announcements where id=a;
 if not exists(select 1 from public.toolbox_announcements where id=a and body='Campout' and rich_body=doc) then raise exception 'FAIL: formatted body';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rich_test.scout'),true);
 shown:=public.get_toolbox_login_announcements(u);
 if not shown @> jsonb_build_array(jsonb_build_object('id',a,'body','Campout','rich_body',doc)) then raise exception 'FAIL: login formatted body';end if;
 if public.ack_toolbox_login_announcements(u,jsonb_build_array(jsonb_build_object('id',a,'revision',rev)))<>1 then raise exception 'FAIL: acknowledgment';end if;
 denied:=false;begin perform public.save_toolbox_announcement_rich(u,null,'Unauthorized',null,null,null,false,null,doc);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized write';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rich_test.admin'),true);
 perform public.save_toolbox_announcement_rich(u,a,'Campout',null,'Campout',null,true,rev,'[{"tag":"em","children":["Campout"]}]');
 select login_revision into newrev from public.toolbox_announcements where id=a;
 if newrev=rev then raise exception 'FAIL: formatting change must revise login notice';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rich_test.scout'),true);
 if not public.get_toolbox_login_announcements(u) @> jsonb_build_array(jsonb_build_object('id',a,'revision',newrev)) then raise exception 'FAIL: updated notice must bypass acknowledgment';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rich_test.admin'),true);
 denied:=false;begin perform public.save_toolbox_announcement_rich(u,a,'Campout',null,'Campout',null,true,rev,doc);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale revision';end if;
 perform public.save_toolbox_announcement_with_login(u,a,'New plain text',null,'Campout',null,true,newrev);
 if not exists(select 1 from public.toolbox_announcements where id=a and rich_body is null and body='New plain text') then raise exception 'FAIL: stale rich content';end if;
end;$$;
reset role;
rollback;
