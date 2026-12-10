-- 109B: managed room safeguarding and post removal.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text; address text; definition text; i int;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('pc_test.unit',u::text,true);
 -- Replace only the three reviewed hash literals in this disposable transaction,
 -- so fictional identities exercise the identical access predicate.
 select pg_get_functiondef(coalesce(to_regprocedure('toolbox_private.posts_chat_actor_allowed(uuid,uuid)'), 'toolbox_private.posts_chat_access(uuid)'::regprocedure)) into definition;
 if strpos(definition,'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'f8922bd1a4378d4c3da8897503c143560da60ef59c97217f703f06324be28095',encode(sha256(convert_to('pilot1@example.invalid','UTF8')),'hex'));
 if strpos(definition,'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383',encode(sha256(convert_to('pilot2@example.invalid','UTF8')),'hex'));
 if strpos(definition,'2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782')=0 then raise exception 'FAIL: missing pilot hash';end if;
 definition:=replace(definition,'2f0664a269b6a917334562a078a0d9fbe640cf936f5ad7fc97f83e7bee272782',encode(sha256(convert_to('pilot3@example.invalid','UTF8')),'hex'));
 execute definition;
 foreach mode in array array['pilot1','pilot2','pilot3','other','outsider','inactive','unverified','youth'] loop
  actor:=gen_random_uuid();
  address:=mode||'@example.invalid';
  insert into auth.users(id,email,email_confirmed_at) values(actor,address,case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,case when mode='youth' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='youth' then 'scout' else 'admin' end);
  end if;
  perform set_config('pc_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('pc_test.unit')::uuid;
  room uuid; roster jsonb; started bigint; message_id bigint;
begin
  if has_table_privilege('anon','public.toolbox_communication_signal','SELECT') or
    has_table_privilege('authenticated','public.toolbox_communication_signal','INSERT,UPDATE,DELETE')
  then raise exception 'FAIL: signal grants'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
  perform public.send_toolbox_troop_posts(u,'post','Fictional realtime post',gen_random_uuid());
  select revision into started from public.toolbox_communication_signal where unit_id=u;
  if started is distinct from 1 or (select count(*) from public.toolbox_communication_signal where unit_id=u)<>1 then
    raise exception 'FAIL: scoped post signal';
  end if;
  select jsonb_agg(jsonb_build_object('member_id',a->>'member_id','profile_id',a->>'profile_id',
    'verified_until',case when (a->>'staff')::boolean then (now() at time zone 'America/New_York')::date+30 end,
    'female_supervisor',a->>'profile_id'=current_setting('pc_test.pilot2'))) into roster
  from jsonb_array_elements(public.get_toolbox_chat_admin(u)->'accounts') a
  where a->>'profile_id' in(current_setting('pc_test.pilot1'),current_setting('pc_test.pilot2'),current_setting('pc_test.youth'));
  room:=public.save_toolbox_chat_room(u,null,0,'Realtime fixture',true,true,roster);
  message_id:=public.send_toolbox_chat_room(u,room,'Fictional room message',gen_random_uuid());
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.other'),true);
  if (select revision from public.toolbox_communication_signal where unit_id=u) is distinct from 1 then
    raise exception 'FAIL: private room activity leaked to a nonparticipant';
  end if;
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.pilot1'),true);
  if public.get_toolbox_communication_access(u)->>'pilot_chat'='true' then
  perform public.send_toolbox_posts_chat(u,'chat','Fictional pilot message',gen_random_uuid());
 else
  perform public.send_toolbox_posts_chat(u,'post','Fictional historical private post',gen_random_uuid());
 end if;
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.youth'),true);
  select revision into started from public.toolbox_communication_signal where unit_id=u;
  if started is distinct from 2 then raise exception 'FAIL: pilot activity leaked or room signal absent'; end if;
  perform public.get_toolbox_communication_unread_details(u,'room',message_id,room);
  perform public.get_toolbox_communication_unread_details(u,'room',message_id,room);
  if (select revision from public.toolbox_communication_signal where unit_id=u) is distinct from started+1 then
    raise exception 'FAIL: duplicate read cursor signal';
  end if;
  perform set_config('request.jwt.claim.sub',current_setting('pc_test.outsider'),true);
  if exists(select 1 from public.toolbox_communication_signal) then raise exception 'FAIL: outsider read'; end if;
end;
$$;
reset role;
rollback;
