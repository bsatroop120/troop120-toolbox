begin;
do $$
declare
  u uuid; room uuid; leader uuid; admin_one uuid; admin_two uuid; account uuid; member uuid;
  roster jsonb; expires date := (now() at time zone 'America/New_York')::date+30; stored_expiry date;
begin
  select id into strict u from public.units where slug='troop-120';
  foreach account in array array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid()] loop
    insert into auth.users(id,email,email_confirmed_at) values(account,account||'@example.invalid',now());
    insert into public.profiles(id,display_name) values(account,'Verification fixture');
    insert into public.members(unit_id,display_name,member_type,active)
      values(u,'Verification fixture','adult',true) returning id into member;
    insert into public.member_accounts(profile_id,unit_id,member_id) values(account,u,member);
    if admin_one is null then admin_one:=account;
    elsif admin_two is null then admin_two:=account;
    else leader:=account;
    end if;
    insert into public.user_roles(profile_id,unit_id,role_code)
      values(account,u,case when account=leader then 'leader' else 'admin' end);
  end loop;

  perform set_config('request.jwt.claim.sub',admin_one::text,true);
  select jsonb_agg(jsonb_build_object('member_id',a.member_id,'profile_id',a.profile_id,
    'verified_until',expires,'female_supervisor',a.profile_id=leader))
  into roster from toolbox_private.chat_eligible_accounts(u) a where a.profile_id in (admin_one,admin_two,leader);
  room:=public.save_toolbox_chat_room(u,null,0,'Verification fixture',true,true,roster);

  -- Accept the original date-based contract during historical replay and the
  -- durable attestation introduced by 149 during the final combined replay.
  select m.verified_until into strict stored_expiry from toolbox_private.chat_room_members m
    where m.room_id=room and m.profile_id=admin_one;
  if stored_expiry is null or stored_expiry not in (expires,'infinity'::date) then
    raise exception 'FAIL: initial verification was not recorded';
  end if;

  perform set_config('request.jwt.claim.sub',admin_two::text,true);
  perform public.save_toolbox_chat_room(u,room,1,'Renamed verification fixture',true,true,roster);
  if exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room
    and (m.verified_by is distinct from admin_one or m.verified_until is distinct from stored_expiry)) then
    raise exception 'FAIL: unchanged verification was rewritten';
  end if;

  delete from public.user_roles where unit_id=u and profile_id=leader and role_code='leader';
  insert into public.user_roles(profile_id,unit_id,role_code) values(leader,u,'leader');
  if toolbox_private.chat_room_safe(u,room) or exists(
    select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.profile_id=leader and m.verified_until is not null
  ) then raise exception 'FAIL: lost staff eligibility revived old verification'; end if;
  if (select version from toolbox_private.chat_rooms where id=room)<>3 then
    raise exception 'FAIL: stale editors were not invalidated';
  end if;
  update auth.users set email_confirmed_at=null where id=admin_one;
  if exists(select 1 from toolbox_private.chat_room_members m where m.room_id=room and m.profile_id=admin_one and m.verified_until is not null) then
    raise exception 'FAIL: loss of email confirmation left verification usable';
  end if;
end;
$$;
rollback;
