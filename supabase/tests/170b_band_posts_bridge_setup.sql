-- BAND bridge setup is admin-only; ordinary communications remain native.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('bridge_test.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','outsider','inactive'] loop
  a:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(a,'Fictional bridge account '||mode);
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional bridge member '||mode,'adult',mode<>'inactive') returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='inactive' then 'parent' else mode end);
  end if;
  perform set_config('bridge_test.'||mode,a::text,true);
 end loop;
end;$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('bridge_test.unit')::uuid; mode text; sig text; denied boolean; p bigint; c bigint; v jsonb;
begin
 foreach mode in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(mode,'toolbox_private.band_posts_bridge_setup','SELECT,INSERT,UPDATE,DELETE') then raise exception 'FAIL: bridge table exposed';end if;
 end loop;
 foreach sig in array array['public.get_toolbox_band_posts_bridge_setup(uuid)','public.save_toolbox_band_posts_bridge_setup(uuid,text,boolean)'] loop
  if not has_function_privilege('authenticated',sig,'EXECUTE') or has_function_privilege('anon',sig,'EXECUTE') or has_function_privilege('service_role',sig,'EXECUTE') then raise exception 'FAIL: setup RPC grants';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('bridge_test.admin'),true);
 v:=public.get_toolbox_band_posts_bridge_setup(u);
 if v->>'connected' is distinct from 'false' then raise exception 'FAIL: bridge defaults to connected';end if;
 v:=public.save_toolbox_band_posts_bridge_setup(u,'fixture-only',true);
 if v->>'band_key' is distinct from 'fixture-only' or v->>'audience_verified' is distinct from 'true' or v->>'connected' is distinct from 'false' then raise exception 'FAIL: setup state';end if;
 foreach mode in array array['leader','parent','outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('bridge_test.'||mode),true);
  denied:=false;
  begin perform public.get_toolbox_band_posts_bridge_setup(u);
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized bridge read %',mode;end if;
  denied:=false;
  begin perform public.save_toolbox_band_posts_bridge_setup(u,'wrong',true);
  exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized bridge write %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('bridge_test.parent'),true);
 p:=public.send_toolbox_troop_posts(u,'post','Native fixture post',gen_random_uuid());
 c:=public.send_toolbox_troop_posts(u,'comment','Native fixture comment',gen_random_uuid(),p);
 v:=public.sync_toolbox_troop_posts(u,array[p])->0;
 if v->>'source' is distinct from 'campfire' or v->>'mine' is distinct from 'true' or v->>'can_manage' is distinct from 'true' or v->>'comments' is distinct from '1' then raise exception 'FAIL: native post flags';end if;
 v:=public.sync_toolbox_troop_posts(u,array[c])->0;
 if v->>'source' is distinct from 'campfire' or v->>'mine' is distinct from 'true' then raise exception 'FAIL: native comment flags';end if;
 perform set_config('request.jwt.claim.sub',current_setting('bridge_test.admin'),true);
 v:=public.get_toolbox_band_posts_bridge_setup(u);
 if v->>'band_key' is distinct from 'fixture-only' then raise exception 'FAIL: unauthorized change';end if;
 denied:=false;
 begin perform public.get_toolbox_band_posts_bridge_setup(gen_random_uuid());
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: cross-unit setup access';end if;
 v:=public.save_toolbox_band_posts_bridge_setup(u,'',false);
 if v->>'band_key' is distinct from '' or v->>'connected' is distinct from 'false' then raise exception 'FAIL: clearing pilot setup';end if;
end;$$;
reset role;
rollback;
