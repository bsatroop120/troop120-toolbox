-- Disposable: Scout and anonymous access denied.
begin;
do $$
declare u uuid; a uuid:=gen_random_uuid(); s uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into auth.users(id,email) values(a,a::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(a,'Fictional MB Guard');
 insert into public.members(unit_id,display_name,member_type,active)
 values(u,'Fictional MB Guard','youth',true) returning id into s;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,s);
 insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'scout');
 insert into public.toolbox_scoutbook_advancement(unit_id,scout_id,bsa_id,report_id,source_uploaded_at,snapshot)
 values(u,s,'999991234',gen_random_uuid(),now(),jsonb_build_object('mb_report_id',gen_random_uuid(),'mb_progress',jsonb_build_array(jsonb_build_object('badge_name','Fictional Guard','edition_year',2026,'remaining','1'))));
 perform set_config('mbguard.unit',u::text,true);
 perform set_config('mbguard.scout',s::text,true);
 perform set_config('mbguard.actor',a::text,true);
end;
$$;
set local role authenticated;
do $$
begin
 perform set_config('request.jwt.claim.sub',current_setting('mbguard.actor'),true);
 begin
  perform public.get_toolbox_mb_report_editions(current_setting('mbguard.unit')::uuid);
  raise exception 'Scout could access administration totals';
 exception when insufficient_privilege then null;
 end;
 if has_function_privilege('anon','public.get_toolbox_mb_report_editions(uuid)','execute') then
  raise exception 'Anonymous access';
 end if;
end;
$$;
rollback;
