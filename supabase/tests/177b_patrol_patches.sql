-- Rollback-only test, fictional accounts and images.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; p2 uuid; p3 uuid; role_name text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('patch_test.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional patch patrol '||gen_random_uuid()) returning id into p;
 insert into public.patrols(unit_id,name) values(u,'Fictional other patrol '||gen_random_uuid()) returning id into p2;
 insert into public.patrols(unit_id,name) values(u,'Fictional empty patrol '||gen_random_uuid()) returning id into p3;
 perform set_config('patch_test.patrol',p::text,true);
 perform set_config('patch_test.other',p2::text,true);
 perform set_config('patch_test.empty',p3::text,true);
 foreach role_name in array array['admin','leader','parent','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional patch account');
  if role_name<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional patch member',case when role_name='scout' then 'youth' else 'adult' end,true) returning id into m;
   insert into public.member_accounts(unit_id,profile_id,member_id) values(u,a,m);
   insert into public.user_roles(unit_id,profile_id,role_code) values(u,a,role_name);
   if role_name='scout' then
    insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);
    insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
    values(u,current_setting('patch_test.parent_member')::uuid,m,'parent');
   elsif role_name='parent' then perform set_config('patch_test.parent_member',m::text,true);
   end if;
  end if;
  perform set_config('patch_test.'||role_name,a::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('patch_test.unit')::uuid;
 p uuid:=current_setting('patch_test.patrol')::uuid; p2 uuid:=current_setting('patch_test.other')::uuid;
 p3 uuid:=current_setting('patch_test.empty')::uuid;
 img text:='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=';
 img2 text:='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNg+A8AAQUBAScY42YAAAAASUVORK5CYII=';
 mode text; denied boolean; created uuid; n integer;
begin
 if has_table_privilege('anon','public.toolbox_patrol_patches','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.save_toolbox_patrol_with_patch(uuid,uuid,text,boolean,text)','EXECUTE')
 then raise exception 'FAIL: anonymous grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('patch_test.admin'),true);
 perform public.save_toolbox_patrol_with_patch(u,p,'Fictional renamed patch '||p,true,img);
 perform public.save_toolbox_patrol_with_patch(u,p2,'Fictional other patch '||p2,true,img);
 if (select patch_data from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) is distinct from img then raise exception 'FAIL: upload';end if;
 perform public.save_toolbox_patrol_with_patch(u,p,'Fictional renamed patch '||p,true,img2);
 if (select patch_data from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) is distinct from img2 then raise exception 'FAIL: replacement';end if;
 perform public.save_toolbox_patrol(u,p,'Fictional renamed patch again '||p,false);
 if (select patch_data from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) is distinct from img2 then raise exception 'FAIL: archive lost patch';end if;
 perform public.save_toolbox_patrol(u,p,'Fictional renamed patch again '||p,true);
 denied:=false;
 begin perform public.save_toolbox_patrol_with_patch(u,p,'Fictional invalid patch '||p,true,'data:image/svg+xml;base64,AAAA');
 exception when check_violation then denied:=true;end;
 if not denied or (select patch_data from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) is distinct from img2
 then raise exception 'FAIL: invalid image changed patch';end if;
 denied:=false;
 begin perform public.save_toolbox_patrol_with_patch(u,p,'Fictional oversized patch '||p,true,'data:image/png;base64,'||repeat('A',100000));
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: oversized image';end if;
 foreach mode in array array['leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('patch_test.'||mode),true);
  select count(*) into n from public.toolbox_patrol_patches where unit_id=u and patrol_id in (p,p2);
  if n<>(case when mode='leader' then 2 when mode='outsider' then 0 else 1 end) then raise exception 'FAIL: read scope % (% rows)',mode,n;end if;
  denied:=false;
  begin perform public.save_toolbox_patrol_with_patch(u,p,'Fictional unauthorized rename',true,null);
  exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized RPC %',mode;end if;
  update public.toolbox_patrol_patches set patch_data=img where unit_id=u and patrol_id=p;
  get diagnostics n=row_count;if n<>0 then raise exception 'FAIL: unauthorized update %',mode;end if;
  delete from public.toolbox_patrol_patches where unit_id=u and patrol_id=p;
  get diagnostics n=row_count;if n<>0 then raise exception 'FAIL: unauthorized delete %',mode;end if;
  denied:=false;
  begin insert into public.toolbox_patrol_patches(unit_id,patrol_id,patch_data) values(u,p3,img);
  exception when insufficient_privilege then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized insert %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('patch_test.admin'),true);
 if (select patch_data from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) is distinct from img2 then raise exception 'FAIL: unauthorized change';end if;
 perform public.save_toolbox_patrol_with_patch(u,p,'Fictional patch removed '||p,true,null);
 if exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) then raise exception 'FAIL: removal';end if;
 created:=public.save_toolbox_patrol_with_patch(u,null,'Fictional new patch '||gen_random_uuid(),true,img);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=created and patch_data=img) then raise exception 'FAIL: new patrol and patch';end if;
end $$;
reset role;
rollback;
