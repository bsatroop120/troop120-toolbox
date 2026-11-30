-- 060B: personal appearance is isolated per verified account. Fixtures rolled back.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Settings Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Settings Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'parent' else mode end);
   end if;
   perform set_config('personal_test.'||mode,actor::text,true);
 end loop;
 perform set_config('personal_test.unit',u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('personal_test.unit')::uuid; mode text; denied boolean; initial_default text[];
begin
 if has_table_privilege('anon','public.toolbox_personal_navigation','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_navigation','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_navigation(uuid,text[])','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('personal_test.admin'),true);
 select item_order into initial_default from public.toolbox_navigation_order where unit_id=u;
 foreach mode in array array['admin','leader','parent','scout'] loop
   perform set_config('request.jwt.claim.sub',current_setting('personal_test.'||mode),true);
   if exists(select 1 from public.toolbox_personal_navigation where unit_id=u) then raise exception 'FAIL: other account settings visible to %',mode;end if;
   perform public.save_toolbox_personal_navigation(u,array['overview-panel','resources',mode]);
   if (select count(*) from public.toolbox_personal_navigation where unit_id=u)<>1
     or not exists(select 1 from public.toolbox_personal_navigation where unit_id=u and profile_id=auth.uid() and item_order=array['overview-panel','resources',mode])
   then raise exception 'FAIL: own settings %',mode;end if;
 end loop;
 foreach mode in array array['outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('personal_test.'||mode),true);
   if exists(select 1 from public.toolbox_personal_navigation where unit_id=u) then raise exception 'FAIL: unauthorized read %',mode;end if;
   denied:=false;
   begin perform public.save_toolbox_personal_navigation(u,array['resources']);
   exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('personal_test.parent'),true);
 denied:=false;
 begin perform public.save_toolbox_personal_navigation(u,array['resources','resources']);
 exception when raise_exception then if sqlerrm<>'Invalid navigation order' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate key';end if;
 perform public.save_toolbox_personal_navigation(u,array['resources','overview-panel']);
 if not exists(select 1 from public.toolbox_personal_navigation where unit_id=u and item_order=array['resources','overview-panel']) then raise exception 'FAIL: own update';end if;
 perform public.save_toolbox_personal_navigation(u,null);
 if exists(select 1 from public.toolbox_personal_navigation where unit_id=u) then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('personal_test.admin'),true);
 if not exists(select 1 from public.toolbox_personal_navigation where unit_id=u and item_order=array['overview-panel','resources','admin']) then raise exception 'FAIL: parent altered admin settings';end if;
 if (select item_order from public.toolbox_navigation_order where unit_id=u) is distinct from initial_default then raise exception 'FAIL: troop default changed';end if;
end;
$$;
reset role;
rollback;
