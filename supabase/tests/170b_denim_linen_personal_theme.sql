-- Verify all fixed themes including Denim & Linen, isolation, reset and inactive rejection.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('theme_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Theme Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Theme Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('theme_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('theme_test.unit')::uuid; mode text; choice text; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_personal_theme','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_theme','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_theme(uuid,text)','EXECUTE') then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('theme_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_theme where unit_id=u) then raise exception 'FAIL: other account theme visible';end if;
  foreach choice in array array['forest','blue-ridge','riverstone','mountain-slate','olive-trail','cedar','burgundy','heather','campfire','denim-linen'] loop
   perform public.save_toolbox_personal_theme(u,choice);
   if choice='forest' then
    if exists(select 1 from public.toolbox_personal_theme where unit_id=u) then raise exception 'FAIL: default reset';end if;
   elsif (select count(*) from public.toolbox_personal_theme where unit_id=u)<>1
    or not exists(select 1 from public.toolbox_personal_theme where unit_id=u and profile_id=auth.uid() and theme=choice)
    then raise exception 'FAIL: save %',choice;
   end if;
  end loop;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('theme_test.parent'),true);
 foreach choice in array array[null::text,'invalid','<style>'] loop
  denied:=false;
  begin perform public.save_toolbox_personal_theme(u,choice);
  exception when raise_exception then if sqlerrm<>'Invalid color scheme' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: invalid choice';end if;
 end loop;
 perform public.save_toolbox_personal_theme(u,'forest');
 if exists(select 1 from public.toolbox_personal_theme where unit_id=u) then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('theme_test.admin'),true);
 if not exists(select 1 from public.toolbox_personal_theme where unit_id=u and theme='denim-linen') then raise exception 'FAIL: parent reset affected admin';end if;
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('theme_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_theme where unit_id=u) then raise exception 'FAIL: unauthorized read';end if;
  denied:=false;
  begin perform public.save_toolbox_personal_theme(u,'denim-linen');
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('theme_test.admin'),true);
 denied:=false;
 begin perform public.save_toolbox_personal_theme(gen_random_uuid(),'cedar');
 exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated unit';end if;
end;
$$;
reset role;
rollback;
