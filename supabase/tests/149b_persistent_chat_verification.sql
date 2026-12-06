begin;
do $$
declare
 u uuid; room uuid; leader uuid; admin_one uuid; admin_two uuid; account uuid; member uuid; leader_member uuid;
 roster jsonb; revoked jsonb; v integer;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach account in array array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()] loop
  insert into auth.users(id,email,email_confirmed_at) values(account,account||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(account,'Persistent verification fixture');
  insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Persistent verification fixture','adult',true) returning id into member;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(account,u,member);
  if admin_one is null then admin_one:=account;
  elsif admin_two is null then admin_two:=account;
  else leader:=account;leader_member:=member;
  end if;
  insert into public.user_roles(profile_id,unit_id,role_code) values(account,u,case when account=leader then 'leader' else 'admin' end);
 end loop;
 perform set_config('request.jwt.claim.sub',admin_one::text,true);
 select jsonb_agg(jsonb_build_object('member_id',a.member_id,'profile_id',a.profile_id,
   'verified_until',case when a.profile_id=admin_one then (now() at time zone 'America/New_York')::date::text else 'infinity' end,
   'female_supervisor',a.profile_id=leader))
 into roster from toolbox_private.chat_eligible_accounts(u) a where a.profile_id in (admin_one,admin_two,leader);
 room:=public.save_toolbox_chat_room(u,null,0,'Persistent verification fixture',true,true,roster);
 if not toolbox_private.chat_room_safe(u,room) or (select count(*) from toolbox_private.chat_room_members m where m.room_id=room and m.verified_until='infinity'::date and m.verified_until>current_date+36500 and m.verified_by=admin_one)<>3 then
  raise exception 'FAIL: persistent and legacy verified inputs must never expire';
 end if;
 select jsonb_agg(jsonb_build_object('member_id',m.member_id,'profile_id',m.profile_id,'verified_until',m.verified_until,'female_supervisor',m.female_supervisor)) into roster
 from toolbox_private.chat_room_members m where m.room_id=room;
 perform set_config('request.jwt.claim.sub',admin_two::text,true);
 perform public.save_toolbox_chat_room(u,room,1,'Renamed persistent fixture',true,true,roster);
 if exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.verified_by is distinct from admin_one) then raise exception 'FAIL: unchanged verification lost original verifier';end if;
 delete from public.user_roles where unit_id=u and profile_id=leader and role_code='leader';
 insert into public.user_roles(profile_id,unit_id,role_code) values(leader,u,'leader');
 if toolbox_private.chat_room_safe(u,room) or exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.profile_id=leader and m.verified_until is not null) then raise exception 'FAIL: role loss must revoke verification permanently';end if;
 select version into v from toolbox_private.chat_rooms where id=room;
 perform public.save_toolbox_chat_room(u,room,v,'Reverified persistent fixture',true,true,roster);
 update public.members set active=false where id=leader_member;
 update public.members set active=true where id=leader_member;
 if toolbox_private.chat_room_safe(u,room) or exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.profile_id=leader and m.verified_until is not null) then raise exception 'FAIL: deactivation and reactivation must not revive verification';end if;
 select version into v from toolbox_private.chat_rooms where id=room;
 perform public.save_toolbox_chat_room(u,room,v,'Reverified persistent fixture',true,true,roster);
 select version into v from toolbox_private.chat_rooms where id=room;
 select jsonb_agg(case when (item->>'profile_id')::uuid=leader then item||jsonb_build_object('verified_until',null,'female_supervisor',false) else item end) into revoked from jsonb_array_elements(roster) item;
 begin
  perform public.save_toolbox_chat_room(u,room,v,'Unsafe persistent fixture',true,true,revoked);
  raise exception 'FAIL: required female supervisor was bypassed';
 exception when others then
  if sqlerrm not like 'Room requires two verified%' then raise;end if;
 end;
 perform public.save_toolbox_chat_room(u,room,v,'Paused persistent fixture',false,true,revoked);
 if toolbox_private.chat_room_safe(u,room) or exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.profile_id=leader and (m.verified_until is not null or m.female_supervisor or m.verified_by is not null)) then raise exception 'FAIL: explicit revocation must clear attestation';end if;
end;
$$;
rollback;
