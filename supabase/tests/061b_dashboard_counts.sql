-- 061B: Dashboard aggregate privacy and counting, with rolled-back fictional fixtures.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('dashboard_test.unit',u::text,true);
 perform set_config('dashboard_test.scouts',(select count(*)::text from public.members where unit_id=u and active and member_type='youth'),true);
 perform set_config('dashboard_test.leaders',(select count(*)::text from public.members m where m.unit_id=u and m.active and m.member_type='adult'
   and exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code='leader')),true);
 perform set_config('dashboard_test.patrols',(select count(*)::text from public.patrols where unit_id=u and active),true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Dashboard Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Dashboard Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'leader' else mode end);
     if mode='admin' then insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'leader');end if;
   end if;
   perform set_config('dashboard_test.'||mode,actor::text,true);
 end loop;
 insert into public.members(unit_id,display_name,member_type,active) values
   (u,'Fictional Scout without login','youth',true),(u,'Fictional Inactive Scout','youth',false),(u,'Fictional Adult without login','adult',true);
 insert into public.patrols(unit_id,name,active) values(u,'Fictional '||gen_random_uuid()::text,true),(u,'Fictional '||gen_random_uuid()::text,false);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('dashboard_test.unit')::uuid; mode text; counts jsonb; denied boolean; expected jsonb;
begin
 expected:=jsonb_build_object('active_scouts',current_setting('dashboard_test.scouts')::bigint+2,
   'adult_leaders',current_setting('dashboard_test.leaders')::bigint+2,'active_patrols',current_setting('dashboard_test.patrols')::bigint+1);
 if has_function_privilege('anon','public.get_toolbox_dashboard_counts(uuid)','EXECUTE') then raise exception 'FAIL: anonymous aggregate access';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
   perform set_config('request.jwt.claim.sub',current_setting('dashboard_test.'||mode),true);
   counts:=public.get_toolbox_dashboard_counts(u);
   if counts is distinct from expected then raise exception 'FAIL: dashboard counts for %',mode;end if;
 end loop;
 foreach mode in array array['outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('dashboard_test.'||mode),true);
   denied:=false;
   begin perform public.get_toolbox_dashboard_counts(u);
   exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized dashboard access %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('dashboard_test.admin'),true);
 denied:=false;
 begin perform public.get_toolbox_dashboard_counts(gen_random_uuid());
 exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated unit';end if;
end;
$$;
reset role;
rollback;
