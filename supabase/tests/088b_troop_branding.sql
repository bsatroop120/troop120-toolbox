-- 088B: Synthetic logo and accounts; rollback-only.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text; p uuid;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('brand.test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional Branding Patrol') returning id into p;
 foreach mode in array array['admin','leader','parent','quartermaster','spl','aspl','unassigned','inactive','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional Branding '||mode);
  perform set_config('brand.test.'||mode,a::text,true);
  if mode='outsider' then continue;end if;
  insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Branding '||mode,case when mode in ('admin','leader','parent','inactive') then 'adult' else 'youth' end,mode<>'inactive') returning id into m;
  perform set_config('brand.test.member_'||mode,m::text,true);
  insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
  insert into public.user_roles(profile_id,unit_id,role_code)
   values(a,u,case when mode='inactive' then 'admin' when mode in ('admin','leader','parent') then mode else 'scout' end);
  if mode in ('quartermaster','spl','aspl') then
   insert into public.toolbox_scout_responsibilities(unit_id,member_id,position_code)
   values(u,m,case mode when 'spl' then 'senior-patrol-leader' when 'aspl' then 'assistant-senior-patrol-leader' else 'quartermaster' end);
  end if;
  if mode='unassigned' then insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);end if;
 end loop;
end;$$;


set local role authenticated;
do $$
declare u uuid:=current_setting('brand.test.unit')::uuid; mode text; r jsonb; denied boolean; png text:='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=';
begin
 if has_table_privilege('anon','toolbox_private.troop_branding','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','toolbox_private.troop_branding','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.save_toolbox_troop_logo(uuid,integer,text)','EXECUTE')
 or not has_function_privilege('anon','public.get_toolbox_troop_logo()','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 if public.get_toolbox_troop_logo()<>jsonb_build_object('logo_png',null,'version',0) then raise exception 'FAIL: bundled fallback';end if;
 perform set_config('request.jwt.claim.sub',current_setting('brand.test.admin'),true);
 r:=public.save_toolbox_troop_logo(u,0,png);
 if r<>jsonb_build_object('logo_png',png,'version',1) then raise exception 'FAIL: upload';end if;
 foreach mode in array array['leader','parent','quartermaster','spl','aspl','unassigned','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('brand.test.'||mode),true);
  if public.get_toolbox_troop_logo()<>r then raise exception 'FAIL: public read %',mode;end if;
  denied:=false;
  begin perform public.save_toolbox_troop_logo(u,1,null);
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized save %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('brand.test.admin'),true);
 denied:=false;
 begin perform public.save_toolbox_troop_logo(gen_random_uuid(),0,png);
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: wrong troop';end if;
 denied:=false;
 begin perform public.save_toolbox_troop_logo(u,0,null);
 exception when raise_exception then if sqlerrm<>'Troop logo changed; reload before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale save';end if;
 denied:=false;
 begin perform public.save_toolbox_troop_logo(u,1,'data:image/svg+xml,<svg/>');
 exception when raise_exception then if sqlerrm<>'Invalid logo image' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: invalid image';end if;
 denied:=false;
 begin perform public.save_toolbox_troop_logo(u,1,repeat('A',400004));
 exception when raise_exception then if sqlerrm<>'Invalid logo image' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: oversized image';end if;
 if public.get_toolbox_troop_logo()<>r then raise exception 'FAIL: published logo changed after failed writes';end if;
end;$$;
reset role;
set local role anon;
do $$
declare r jsonb;
begin
 r:=public.get_toolbox_troop_logo();
 if r<>jsonb_build_object('logo_png','iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=','version',1) then raise exception 'FAIL: sign-in screen read';end if;
end;$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('brand.test.unit')::uuid; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('brand.test.admin'),true);
 r:=public.save_toolbox_troop_logo(u,1,null);
 if r<>jsonb_build_object('logo_png',null,'version',2) or public.get_toolbox_troop_logo()<>r then raise exception 'FAIL: restore default';end if;
end;$$;
reset role;
rollback;
