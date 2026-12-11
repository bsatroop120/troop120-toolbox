-- All changes in this test are rolled back; use only fictional accounts.
begin;
do $$
declare u uuid; a uuid; m uuid; p uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('patchcrop.unit',u::text,true);
 insert into public.patrols(unit_id,name) values(u,'Fictional crop patrol '||gen_random_uuid()) returning id into p;
 perform set_config('patchcrop.patrol',p::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email) values(a,a::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(a,'Fictional patch crop account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
    values(u,'Fictional patch crop member',case when mode='scout' then 'youth' else 'adult' end,true) returning id into m;
   insert into public.member_accounts(unit_id,profile_id,member_id) values(u,a,m);
   insert into public.user_roles(unit_id,profile_id,role_code) values(u,a,mode);
   if mode='parent' then perform set_config('patchcrop.parent_member',m::text,true);
   elsif mode='scout' then
    insert into public.patrol_members(unit_id,patrol_id,member_id) values(u,p,m);
    insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type)
    values(u,current_setting('patchcrop.parent_member')::uuid,m,'parent');
   end if;
  end if;
  perform set_config('patchcrop.'||mode,a::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('patchcrop.unit')::uuid;
 p uuid:=current_setting('patchcrop.patrol')::uuid;
 img text:='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=';
 mode text; denied boolean; n integer; created uuid;
begin
 if has_function_privilege('anon','public.save_toolbox_patrol_with_patch_crop(uuid,uuid,text,boolean,text,text,numeric,numeric,numeric)','EXECUTE') then raise exception 'FAIL anonymous crop grant';end if;
 perform set_config('request.jwt.claim.sub',current_setting('patchcrop.admin'),true);
 perform public.save_toolbox_patrol_with_patch(u,p,'Fictional default crop '||p,true,img);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p and crop_shape='circle' and crop_x=0.5 and crop_y=0.5 and crop_scale=1 and patch_data=img) then raise exception 'FAIL default crop';end if;
 perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional custom crop '||p,true,img,'circle',0.25,0.75,1.5);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p and crop_shape='circle' and crop_x=0.25 and crop_y=0.75 and crop_scale=1.5 and patch_data=img) then raise exception 'FAIL saved crop/source';end if;
 perform public.save_toolbox_patrol(u,p,'Fictional renamed crop '||p,false);
 perform public.save_toolbox_patrol(u,p,'Fictional renamed crop '||p,true);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p and crop_scale=1.5 and patch_data=img) then raise exception 'FAIL archive/rename preservation';end if;
 denied:=false;
 begin perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional invalid crop '||p,true,img,'square',0.5,0.5,1);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL invalid shape';end if;
 denied:=false;
 begin perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional invalid zoom '||p,true,img,'circle',0.5,0.5,4);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL invalid zoom';end if;
 denied:=false;
 begin update public.toolbox_patrol_patches set crop_x=-1 where unit_id=u and patrol_id=p;
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL invalid position';end if;
 foreach mode in array array['leader','parent','scout','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('patchcrop.'||mode),true);
  select count(*) into n from public.toolbox_patrol_patches where unit_id=u and patrol_id=p and crop_scale=1.5;
  if n<>(case when mode='outsider' then 0 else 1 end) then raise exception 'FAIL crop read scope %',mode;end if;
  denied:=false;
  begin perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional unauthorized crop',true,img,'original',0.5,0.5,1);
  exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL unauthorized crop RPC %',mode;end if;
  update public.toolbox_patrol_patches set crop_scale=2 where unit_id=u and patrol_id=p;
  get diagnostics n=row_count;
  if n<>0 then raise exception 'FAIL unauthorized crop update %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('patchcrop.admin'),true);
 perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional original crop '||p,true,img,'original',0.25,0.75,1.5);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p and crop_shape='original' and patch_data=img) then raise exception 'FAIL original shape';end if;
 created:=public.save_toolbox_patrol_with_patch_crop(u,null,'Fictional new crop '||gen_random_uuid(),true,img,'circle',0.6,0.4,2);
 if not exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=created and crop_scale=2) then raise exception 'FAIL create patrol/crop';end if;
 perform public.save_toolbox_patrol_with_patch_crop(u,p,'Fictional removed crop '||p,true,null,'circle',0.5,0.5,1);
 if exists(select 1 from public.toolbox_patrol_patches where unit_id=u and patrol_id=p) then raise exception 'FAIL remove crop';end if;
end $$;
reset role;
rollback;
