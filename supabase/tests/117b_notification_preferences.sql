-- 117B: Fictional members only, default visibility and account isolation.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('notification_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Notification Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Notification Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('notification_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('notification_test.unit')::uuid; mode text; denied boolean; a uuid;
begin
 if has_table_privilege('anon','public.toolbox_notification_preferences','SELECT') or has_table_privilege('authenticated','public.toolbox_notification_preferences','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_notification_preference(uuid,text,text,boolean)','EXECUTE') then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('notification_test.'||mode),true);
  if exists(select 1 from public.toolbox_notification_preferences where unit_id=u) then raise exception 'FAIL: account isolation';end if;
  denied:=false;begin perform public.save_toolbox_notification_preference(u,'new_event','email',true);
  exception when raise_exception then if sqlerrm<>'Email notifications are a future feature' then raise;end if;denied:=true;end;
  if not denied or exists(select 1 from public.toolbox_notification_preferences where unit_id=u) then raise exception 'FAIL: future email enabled';end if;
  perform public.save_toolbox_notification_preference(u,'new_event','push',true);
  if not exists(select 1 from public.toolbox_notification_preferences where unit_id=u and profile_id=auth.uid() and category='new_event' and not email_enabled and push_enabled) then raise exception 'FAIL: push only';end if;
  denied:=false;begin perform public.save_toolbox_notification_preference(u,'new_event','email',true);
  exception when raise_exception then if sqlerrm<>'Email notifications are a future feature' then raise;end if;denied:=true;end;
  if not denied or not exists(select 1 from public.toolbox_notification_preferences where unit_id=u and category='new_event' and not email_enabled and push_enabled) then raise exception 'FAIL: future email affected phone';end if;
  perform public.save_toolbox_notification_preference(u,'new_event','push',false);
  if not exists(select 1 from public.toolbox_notification_preferences where unit_id=u and category='new_event' and not email_enabled and not push_enabled) then raise exception 'FAIL: neither';end if;
  perform public.save_toolbox_notification_preference(u,'chat_message','push',true);
  if (select count(*) from public.toolbox_notification_preferences where unit_id=u)<>2 then raise exception 'FAIL: category isolation';end if;
 end loop;
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('notification_test.'||mode),true);
  if exists(select 1 from public.toolbox_notification_preferences where unit_id=u) then raise exception 'FAIL: unauthorized read';end if;
  denied:=false;begin perform public.save_toolbox_notification_preference(u,'new_event','email',true);
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('notification_test.admin'),true);
 denied:=false;begin perform public.save_toolbox_notification_preference(u,'invalid','email',true);
 exception when raise_exception then if sqlerrm<>'Invalid notification preference' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid category';end if;
 denied:=false;begin perform public.save_toolbox_notification_preference(u,'new_event','sms',true);
 exception when raise_exception then if sqlerrm<>'Invalid notification preference' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid channel';end if;
end;
$$;
reset role;
rollback;
