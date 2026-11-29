-- 051B: synthetic accounts, rollback only; role-first onboarding is atomic.
begin;
do $$
declare u uuid; a uuid; mid uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('delete.test.unit',u::text,true);
 foreach mode in array array['admin','leader','scout','parent','denied','duplicate','unverified','existing','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',case when mode='unverified' then null else now() end);
  insert into public.profiles(id,display_name) values(a,'Fictional deletion '||mode);
  perform set_config('delete.test.'||mode,a::text,true);
  if mode='admin' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional deletion administrator','adult',true) returning id into mid;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,mid);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,'admin');
   perform set_config('delete.test.admin_member',mid::text,true);
  end if;
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional deletion existing adult','adult',true) returning id into mid;
 perform set_config('delete.test.existing_member',mid::text,true);
end;$$;
do $$
declare u uuid:=current_setting('delete.test.unit')::uuid; m uuid; a uuid; s uuid;
begin
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive unused','adult',false) returning id into m;
 perform set_config('delete.test.unused',m::text,true);
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive linked','adult',false) returning id into m;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(current_setting('delete.test.leader')::uuid,u,m);
 perform set_config('delete.test.linked',m::text,true);
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional inactive guardian','adult',false) returning id into a;
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional deletion child','youth',true) returning id into s;
 insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(u,a,s,'parent');
 perform set_config('delete.test.guardian',a::text,true);
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('delete.test.unit')::uuid; unused uuid:=current_setting('delete.test.unused')::uuid; linked uuid:=current_setting('delete.test.linked')::uuid; guarded uuid:=current_setting('delete.test.guardian')::uuid; active_member uuid:=current_setting('delete.test.existing_member')::uuid; denied boolean;
begin
 if has_function_privilege('anon','public.delete_toolbox_inactive_member(uuid,uuid)','EXECUTE') then raise exception 'FAIL: anon';end if;
 perform set_config('request.jwt.claim.sub',current_setting('delete.test.outsider'),true);
 denied:=false;begin perform public.delete_toolbox_inactive_member(u,unused);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unauthorized delete';end if;
 perform set_config('request.jwt.claim.sub',current_setting('delete.test.admin'),true);
 denied:=false;begin perform public.delete_toolbox_inactive_member(u,active_member);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: active delete';end if;
 denied:=false;begin perform public.delete_toolbox_inactive_member(u,guarded);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: family history deletion';end if;
 perform public.delete_toolbox_inactive_member(u,unused);
 perform public.delete_toolbox_inactive_member(u,linked);
 if exists(select 1 from public.members where id in (unused,linked)) or exists(select 1 from public.member_accounts where unit_id=u and member_id=linked) then raise exception 'FAIL: removed records';end if;
 if not exists(select 1 from public.members where id=guarded) then raise exception 'FAIL: retained record';end if;
end;$$;
reset role;
do $$ begin
 if not exists(select 1 from auth.users where id=current_setting('delete.test.leader')::uuid) then raise exception 'FAIL: auth identity removed';end if;
end;$$;
rollback;
