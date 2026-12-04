-- 134B: Only approved unit members may retrieve the contribution link.
begin;
do $$
declare u uuid; other_unit uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 insert into public.units(name,slug) values('Fictional other unit','photo-test-'||gen_random_uuid()::text) returning id into other_unit;
 perform set_config('photo_test.unit',u::text,true);
 perform set_config('photo_test.other',other_unit::text,true);
 foreach mode in array array['admin','leader','parent','scout','pending','inactive','outsider'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,'photo-test-'||mode||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional '||mode,case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   if mode<>'pending' then
    insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'parent' else mode end);
   end if;
  end if;
  perform set_config('photo_test.'||mode,actor::text,true);
 end loop;
 insert into toolbox_private.photo_upload_settings(unit_id,album_url) values(other_unit,'https://photos.app.goo.gl/FictionalOther');
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('photo_test.unit')::uuid; other_unit uuid:=current_setting('photo_test.other')::uuid; mode text; denied boolean; test_url text:='https://photos.app.goo.gl/FictionalContribution';
begin
 if has_table_privilege('authenticated','toolbox_private.photo_upload_settings','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.get_toolbox_photo_upload_url(uuid)','EXECUTE') or has_function_privilege('anon','public.save_toolbox_photo_upload_url(uuid,text)','EXECUTE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('photo_test.admin'),true);
 if public.get_toolbox_photo_upload_url(u) is not null then raise exception 'FAIL: initial configuration';end if;
 perform public.save_toolbox_photo_upload_url(u,test_url);
 if public.get_toolbox_photo_upload_url(u) is distinct from test_url then raise exception 'FAIL: admin save';end if;
 denied:=false;begin perform public.save_toolbox_photo_upload_url(u,'https://example.invalid/not-photos');exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid link';end if;
 foreach mode in array array['admin','leader','parent','scout','pending','inactive','outsider'] loop
  perform set_config('request.jwt.claim.sub',current_setting('photo_test.'||mode),true);
  if mode in ('admin','leader','parent','scout') then
   if public.get_toolbox_photo_upload_url(u) is distinct from test_url then raise exception 'FAIL: member read %',mode;end if;
  else
   denied:=false;begin perform public.get_toolbox_photo_upload_url(u);exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized read %',mode;end if;
  end if;
  if mode<>'admin' then
   denied:=false;begin perform public.save_toolbox_photo_upload_url(u,'https://photos.app.goo.gl/FictionalChange');exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write %',mode;end if;
  end if;
  denied:=false;begin perform public.get_toolbox_photo_upload_url(other_unit);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: cross-unit read %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('photo_test.admin'),true);
 perform public.save_toolbox_photo_upload_url(u,null);
 if public.get_toolbox_photo_upload_url(u) is not null then raise exception 'FAIL: clearing configuration';end if;
end;$$;
reset role;
rollback;
