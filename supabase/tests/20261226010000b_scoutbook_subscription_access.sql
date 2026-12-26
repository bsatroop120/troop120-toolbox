begin;
do $$
declare u1 uuid; u2 uuid; actor uuid; member_id uuid;
begin
 insert into public.units(name,slug) values('Fictional A','fictional-feed-a-'||gen_random_uuid()) returning id into u1;
 insert into public.units(name,slug) values('Fictional B','fictional-feed-b-'||gen_random_uuid()) returning id into u2;
 actor:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(actor,'Fictional member');
 insert into public.members(unit_id,display_name,member_type,active) values(u1,'Fictional member','adult',true) returning id into member_id;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u1,member_id);
 insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u1,'parent');
 insert into toolbox_private.scoutbook_calendar_settings(unit_id,enabled,feed_url) values
 (u1,true,'https://api.scouting.org/advancements/events/calendar/111'),
 (u2,true,'https://api.scouting.org/advancements/events/calendar/222');
 perform set_config('subscription.actor',actor::text,true);
 perform set_config('subscription.unit1',u1::text,true);
 perform set_config('subscription.unit2',u2::text,true);
 perform set_config('subscription.member',member_id::text,true);
end $$;
set local role authenticated;
do $$
declare u1 uuid:=current_setting('subscription.unit1')::uuid; u2 uuid:=current_setting('subscription.unit2')::uuid; denied boolean:=false;
begin
 if has_function_privilege('anon','public.get_toolbox_scoutbook_subscription(uuid)','EXECUTE') then raise exception 'anon access'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('subscription.actor'),true);
 if public.get_toolbox_scoutbook_subscription(u1) <> 'https://api.scouting.org/advancements/events/calendar/111' then raise exception 'own unit access failed'; end if;
 begin perform public.get_toolbox_scoutbook_subscription(u2); exception when insufficient_privilege then denied:=true; end;
 if not denied then raise exception 'cross-unit access granted'; end if;
end $$;
reset role;
update toolbox_private.scoutbook_calendar_settings set enabled=false where unit_id=current_setting('subscription.unit1')::uuid;
set local role authenticated;
do $$ begin
 if public.get_toolbox_scoutbook_subscription(current_setting('subscription.unit1')::uuid) is not null then raise exception 'disabled feed exposed';end if;
end $$;
reset role;
update public.members set active=false where id=current_setting('subscription.member')::uuid;
set local role authenticated;
do $$ declare denied boolean:=false; begin
 begin perform public.get_toolbox_scoutbook_subscription(current_setting('subscription.unit1')::uuid); exception when insufficient_privilege then denied:=true;end;
 if not denied then raise exception 'inactive member access';end if;
end $$;
rollback;
