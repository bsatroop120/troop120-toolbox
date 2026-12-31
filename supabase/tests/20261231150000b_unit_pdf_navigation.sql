begin;
do $$
declare ua uuid; ub uuid; aa uuid; ab uuid; ma uuid; mb uuid; ac uuid; mc uuid;
begin
 insert into public.units(name,slug) values('Color Fixture A','fixture-color-a-'||gen_random_uuid()) returning id into ua;
 insert into public.units(name,slug) values('Color Fixture B','fixture-color-b-'||gen_random_uuid()) returning id into ub;
 aa:=gen_random_uuid();ab:=gen_random_uuid();ac:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(aa,aa::text||'@example.invalid',now()),(ab,ab::text||'@example.invalid',now()),(ac,ac::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(aa,'Fixture Color Admin A'),(ab,'Fixture Color Admin B'),(ac,'Fixture Non-admin');
 insert into public.members(unit_id,display_name,member_type,active) values(ua,'Fixture Color Admin A','adult',true) returning id into ma;
 insert into public.members(unit_id,display_name,member_type,active) values(ub,'Fixture Color Admin B','adult',true) returning id into mb;
 insert into public.members(unit_id,display_name,member_type,active) values(ua,'Fixture Non-admin','adult',true) returning id into mc;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(aa,ua,ma),(ab,ub,mb),(ac,ua,mc);
 insert into public.user_roles(profile_id,unit_id,role_code) values(aa,ua,'unit_admin'),(ab,ub,'unit_admin');
 perform set_config('colors.unit_a',ua::text,true);perform set_config('colors.unit_b',ub::text,true);
 perform set_config('colors.actor_a',aa::text,true);perform set_config('colors.actor_b',ab::text,true);perform set_config('colors.actor_c',ac::text,true);
end $$;
set local role authenticated;
do $$
declare ua uuid:=current_setting('colors.unit_a')::uuid; ub uuid:=current_setting('colors.unit_b')::uuid; actor uuid:=current_setting('colors.actor_a')::uuid;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform public.save_toolbox_unit_theme(ua,'cedar');
 if (select show_pdf_navigation from public.toolbox_unit_theme where unit_id=ua) is distinct from false then raise exception 'PDF controls must default off';end if;
 perform public.save_toolbox_unit_pdf_navigation(ua,true);
 perform public.save_toolbox_unit_section_background(ua,'sage-green');
 if (select show_pdf_navigation from public.toolbox_unit_theme where unit_id=ua) is distinct from true then raise exception 'PDF setting overwritten';end if;
 if (select theme from public.toolbox_unit_theme where unit_id=ua) is distinct from 'cedar' then raise exception 'Theme overwritten';end if;
 begin perform public.save_toolbox_unit_pdf_navigation(ub,true);raise exception 'Cross-unit write accepted';exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;end;
 if exists(select 1 from public.toolbox_unit_theme where unit_id=ub) then raise exception 'Cross-unit read accepted';end if;
 begin perform public.save_toolbox_unit_pdf_navigation(ua,null);raise exception 'Null accepted';exception when raise_exception then if sqlerrm<>'Invalid PDF navigation setting' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('colors.actor_b'),true);
 perform public.save_toolbox_unit_pdf_navigation(ub,false);
 if (select show_pdf_navigation from public.toolbox_unit_theme where unit_id=ub) is distinct from false then raise exception 'Unit B setting incorrect';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if (select show_pdf_navigation from public.toolbox_unit_theme where unit_id=ua) is distinct from true then raise exception 'Unit A setting changed';end if;
 if exists(select 1 from public.toolbox_unit_theme where unit_id=ub) then raise exception 'Unit B setting exposed';end if;
end $$;
do $$
begin
 perform set_config('request.jwt.claim.sub',current_setting('colors.actor_c'),true);
 begin perform public.save_toolbox_unit_pdf_navigation(current_setting('colors.unit_a')::uuid,false);raise exception 'Non-admin write accepted';exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;end;
end $$;
reset role;
rollback;
