begin;
do $$
declare ua uuid; ub uuid; aa uuid; ab uuid; ma uuid; mb uuid; stored text; fixture jsonb;
begin
 insert into public.units(name,slug) values('Color Fixture A','fixture-color-a-'||gen_random_uuid()) returning id into ua;
 insert into public.units(name,slug) values('Color Fixture B','fixture-color-b-'||gen_random_uuid()) returning id into ub;
 aa:=gen_random_uuid();ab:=gen_random_uuid();
 insert into auth.users(id,email,email_confirmed_at) values(aa,aa::text||'@example.invalid',now()),(ab,ab::text||'@example.invalid',now());
 insert into public.profiles(id,display_name) values(aa,'Fixture Color Admin A'),(ab,'Fixture Color Admin B');
 insert into public.members(unit_id,display_name,member_type,active) values(ua,'Fixture Color Admin A','adult',true) returning id into ma;
 insert into public.members(unit_id,display_name,member_type,active) values(ub,'Fixture Color Admin B','adult',true) returning id into mb;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(aa,ua,ma),(ab,ub,mb);
 insert into public.user_roles(profile_id,unit_id,role_code) values(aa,ua,'unit_admin'),(ab,ub,'unit_admin');
 perform set_config('colors.unit_a',ua::text,true);perform set_config('colors.unit_b',ub::text,true);
 perform set_config('colors.actor_a',aa::text,true);perform set_config('colors.actor_b',ab::text,true);
 fixture:='{"id":"10000000-0000-4000-8000-000000000001","label":"Section","hidden":false,"buttons":[],"background":"sage-green"}'::jsonb;
 if toolbox_private.admin_layout_entry_valid(fixture,array['id','label','hidden','buttons']) then raise exception 'Per-section background remains valid'; end if;
end $$;
set local role authenticated;
do $$
declare ua uuid:=current_setting('colors.unit_a')::uuid; ub uuid:=current_setting('colors.unit_b')::uuid; actor uuid:=current_setting('colors.actor_a')::uuid; stored text;
begin
 perform set_config('request.jwt.claim.sub',actor::text,true);
 perform public.save_toolbox_unit_section_background(ua,'sage-green');
 select section_background into stored from public.toolbox_unit_theme where unit_id=ua;
 if stored is distinct from 'sage-green' then raise exception 'Unit A section color did not persist';end if;
 perform public.save_toolbox_unit_theme(ua,'cedar');
 select section_background into stored from public.toolbox_unit_theme where unit_id=ua;
 if stored is distinct from 'sage-green' then raise exception 'Existing Color Scheme save overwrote section background';end if;
 begin perform public.save_toolbox_unit_section_background(ua,'invalid');raise exception 'Invalid background accepted';exception when raise_exception then if sqlerrm<>'Invalid section background color' then raise;end if;end;
 begin perform public.save_toolbox_unit_section_background(ub,'none');raise exception 'Cross-unit background write accepted';exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;end;
 if exists(select 1 from public.toolbox_unit_theme where unit_id=ub) then raise exception 'Unit A can read Unit B color setting';end if;
 perform set_config('request.jwt.claim.sub',current_setting('colors.actor_b'),true);
 perform public.save_toolbox_unit_section_background(ub,'none');
 select section_background into stored from public.toolbox_unit_theme where unit_id=ub;
 if stored is distinct from 'none' then raise exception 'Unit B None choice did not persist';end if;
 if (select theme from public.toolbox_unit_theme where unit_id=ub) is distinct from 'denim-linen' then raise exception 'Background setting did not preserve existing theme defaults';end if;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if (select section_background from public.toolbox_unit_theme where unit_id=ua) is distinct from 'sage-green' then raise exception 'Unit A setting changed while Unit B saved';end if;
end $$;
reset role;
rollback;
