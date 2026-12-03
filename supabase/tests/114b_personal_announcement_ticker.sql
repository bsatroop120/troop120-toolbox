-- 114B: Fictional members only, default visibility and account isolation.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('ticker_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Ticker Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Ticker Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('ticker_test.'||mode,actor::text,true);
 end loop;
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('ticker_test.unit')::uuid; mode text; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_personal_announcement_ticker','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_announcement_ticker','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_announcement_ticker(uuid,boolean)','EXECUTE') then raise exception 'FAIL: grants';end if;
 foreach mode in array array['admin','leader','parent','scout'] loop
  perform set_config('request.jwt.claim.sub',current_setting('ticker_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_announcement_ticker where unit_id=u) then raise exception 'FAIL: other account preference visible';end if;
  perform public.save_toolbox_personal_announcement_ticker(u,false);
  if (select count(*) from public.toolbox_personal_announcement_ticker where unit_id=u)<>1
    or not exists(select 1 from public.toolbox_personal_announcement_ticker where unit_id=u and profile_id=auth.uid() and not show_ticker)
    then raise exception 'FAIL: hide ticker';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('ticker_test.parent'),true);
 perform public.save_toolbox_personal_announcement_ticker(u,true);
 if exists(select 1 from public.toolbox_personal_announcement_ticker where unit_id=u) then raise exception 'FAIL: reset';end if;
 perform set_config('request.jwt.claim.sub',current_setting('ticker_test.admin'),true);
 if not exists(select 1 from public.toolbox_personal_announcement_ticker where unit_id=u and not show_ticker) then raise exception 'FAIL: parent reset affected admin';end if;
 denied:=false;begin perform public.save_toolbox_personal_announcement_ticker(u,null);
 exception when raise_exception then if sqlerrm<>'Invalid ticker preference' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: null preference';end if;
 foreach mode in array array['outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('ticker_test.'||mode),true);
  if exists(select 1 from public.toolbox_personal_announcement_ticker where unit_id=u) then raise exception 'FAIL: unauthorized read';end if;
  denied:=false;begin perform public.save_toolbox_personal_announcement_ticker(u,false);
  exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('ticker_test.admin'),true);
 denied:=false;begin perform public.save_toolbox_personal_announcement_ticker(gen_random_uuid(),false);
 exception when raise_exception then if sqlerrm<>'Active troop membership required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated unit';end if;
end;
$$;
reset role;
rollback;
