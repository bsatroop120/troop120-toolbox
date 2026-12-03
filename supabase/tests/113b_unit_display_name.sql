-- 113B: Fixture-only display name, permission, version and identity regression.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('name.test.unit',u::text,true);
 perform set_config('name.test.original',(select name from public.units where id=u),true);
 foreach mode in array array['admin','leader','parent','scout','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Name '||mode);
  perform set_config('name.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Name '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='inactive' then 'admin' else mode end);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('name.test.unit')::uuid; r jsonb; logo jsonb; mode text; denied boolean; bad text;
begin
 if has_table_privilege('anon','toolbox_private.unit_display_names','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','toolbox_private.unit_display_names','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.save_toolbox_unit_display_name(uuid,integer,text)','EXECUTE')
 or not has_function_privilege('anon','public.get_toolbox_unit_display_name()','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 if public.get_toolbox_unit_display_name() is distinct from '{"display_name":"Troop 120","version":0}'::jsonb then raise exception 'FAIL: default name';end if;
 logo:=public.get_toolbox_troop_logo();
 perform set_config('request.jwt.claim.sub',current_setting('name.test.admin'),true);
 r:=public.save_toolbox_unit_display_name(u,0,'  Troop 456  ');
 if r is distinct from '{"display_name":"Troop 456","version":1}'::jsonb or public.get_toolbox_unit_display_name() is distinct from r then raise exception 'FAIL: save';end if;
 foreach mode in array array['leader','parent','scout','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('name.test.'||mode),true);
  if public.get_toolbox_unit_display_name() is distinct from r then raise exception 'FAIL: public branding read';end if;
  denied:=false;begin perform public.save_toolbox_unit_display_name(u,1,'Other');
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized edit %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('name.test.admin'),true);
 foreach bad in array array[null,'','   ',repeat('X',61),E'Bad\nName']::text[] loop
  denied:=false;begin perform public.save_toolbox_unit_display_name(u,1,bad);
  exception when raise_exception then if sqlerrm<>'Enter a unit name of 1 to 60 characters' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: invalid name';end if;
 end loop;
 denied:=false;begin perform public.save_toolbox_unit_display_name(u,0,'Stale');
 exception when raise_exception then if sqlerrm<>'Unit name changed; reload before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;begin perform public.save_toolbox_unit_display_name(gen_random_uuid(),0,'Other troop');
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: other troop';end if;
 if public.get_toolbox_unit_display_name() is distinct from r or public.get_toolbox_troop_logo() is distinct from logo then raise exception 'FAIL: unrelated branding changed';end if;
 r:=public.save_toolbox_unit_display_name(u,1,'Troop 789');
 if r is distinct from '{"display_name":"Troop 789","version":2}'::jsonb then raise exception 'FAIL: second save';end if;
end;$$;
reset role;
set local role anon;
do $$ begin
 if public.get_toolbox_unit_display_name() is distinct from '{"display_name":"Troop 789","version":2}'::jsonb then raise exception 'FAIL: public sign-in branding';end if;
end;$$;
reset role;
do $$ begin
 if not exists(select 1 from public.units where id=current_setting('name.test.unit')::uuid and slug='troop-120' and name=current_setting('name.test.original')) then raise exception 'FAIL: underlying unit renamed';end if;
end;$$;
rollback;
