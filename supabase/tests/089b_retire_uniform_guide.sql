-- 089B: rollback-only regression; the retired category/shortcut cannot be recreated.
begin;
do $$
declare u uuid; actor uuid:=gen_random_uuid(); member uuid; r jsonb; k text;
begin
 select id into strict u from public.units where slug='troop-120';
 if exists(select 1 from public.toolbox_resources where category='uniform-guide')
  or exists(select 1 from public.toolbox_personal_quick_access where 'uniform'=any(shortcuts))
 then raise exception 'FAIL: retired data remains';end if;
 insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
 insert into public.profiles(id,display_name) values(actor,'Fictional Resource Administrator');
 insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Resource Administrator','adult',true) returning id into member;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
 insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,'admin');
 perform set_config('resource.test.unit',u::text,true);
 perform set_config('resource.test.actor',actor::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('resource.test.unit')::uuid; r jsonb; k text; denied boolean;
begin
 perform set_config('request.jwt.claim.sub',current_setting('resource.test.actor'),true);
 foreach k in array array['camping-gear','electronic-use-policy','eagle-source','leadership-resources','advancement-resources','new-scouts-parents'] loop
  r:=public.save_toolbox_resource(u,null,0,k,'Fictional Resource',null,'Fictional guidance');
  if r->>'category' is distinct from k then raise exception 'FAIL: remaining category';end if;
 end loop;
 denied:=false;
 begin perform public.save_toolbox_resource(u,null,0,'uniform-guide','Retired',null,'Retired');
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: retired category accepted';end if;
 perform public.save_toolbox_personal_quick_access(u,array['band','resources','camping-gear']);
 if not exists(select 1 from public.toolbox_personal_quick_access where unit_id=u and profile_id=auth.uid() and shortcuts=array['band','resources','camping-gear']) then raise exception 'FAIL: preserved shortcut choices';end if;
 denied:=false;
 begin perform public.save_toolbox_personal_quick_access(u,array['uniform']);
 exception when raise_exception then if sqlerrm<>'Invalid Quick Access shortcuts' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: retired shortcut accepted';end if;
end;
$$;
reset role;
rollback;
