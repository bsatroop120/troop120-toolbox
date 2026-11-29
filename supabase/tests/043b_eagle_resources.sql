-- 043B: fictional direct document metadata, disposable database only.
begin;
do $$
declare u uuid; a uuid; m uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   a:=gen_random_uuid();
   insert into auth.users(id,email) values(a,a::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(a,'Fictional Eagle Resource Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active) values(u,'Fictional Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into m;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(a,u,m);
     insert into public.user_roles(profile_id,unit_id,role_code) values(a,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('eagle_test.'||mode,a::text,true);
 end loop;
 perform set_config('eagle_test.unit',u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('eagle_test.unit')::uuid;
begin
 if has_table_privilege('anon','public.toolbox_eagle_resources','SELECT')
 or has_table_privilege('authenticated','public.toolbox_eagle_resources','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated','public.toolbox_eagle_resource_source','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('authenticated','public.save_toolbox_eagle_resource_snapshot(uuid,uuid,text,text,text,text,text,timestamptz,integer)','EXECUTE')
 or has_function_privilege('anon','public.set_toolbox_eagle_resource_source(uuid,text,text)','EXECUTE')
 then raise exception 'FAIL: privileges';end if;
 perform set_config('request.jwt.claim.sub',current_setting('eagle_test.admin'),true);
 if not public.set_toolbox_eagle_resource_source(u,'fictional_eagle_folder','fictional_key') then raise exception 'FAIL: source config';end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('eagle_test.unit')::uuid; a uuid:=current_setting('eagle_test.admin')::uuid;
 r jsonb; denied boolean; mode text;
begin
 r:=public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','fictional_key','fictional_eagle_pdf','application/pdf','Fictional Eagle Resource','2026-01-01',0);
 if r->>'mime_type'<>'application/pdf' or (r->>'version')::int<>1 then raise exception 'FAIL: publish PDF';end if;
 perform set_config('eagle_test.row',r->>'id',true);
 r:=public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','fictional_key','fictional_eagle_doc','application/vnd.google-apps.document','Fictional Guide','2026-01-01',0);
 if r->>'mime_type'<>'application/vnd.google-apps.document' then raise exception 'FAIL: publish Doc';end if;
 denied:=false;
 begin perform public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','fictional_key','fictional_eagle_folder2','application/vnd.google-apps.folder','Fictional Private Folder','2026-01-01',0);
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: publish folder';end if;
 denied:=false;
 begin perform public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','wrong_key','fictional_eagle_doc2','application/pdf','Wrong source','2026-01-01',0);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: wrong source key';end if;
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
   denied:=false;
   begin perform public.save_toolbox_eagle_resource_snapshot(u,current_setting('eagle_test.'||mode)::uuid,'fictional_eagle_folder','fictional_key','fictional_eagle_doc2','application/pdf','Denied','2026-01-01',0);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized sync';end if;
 end loop;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('eagle_test.unit')::uuid; rid uuid:=current_setting('eagle_test.row')::uuid; mode text; denied boolean; r jsonb;
begin
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('eagle_test.'||mode),true);
   if exists(select 1 from public.toolbox_eagle_resources where id=rid) is distinct from (mode in ('leader','parent','scout')) then raise exception 'FAIL: member scope';end if;
   if exists(select 1 from public.toolbox_eagle_resource_source where unit_id=u) then raise exception 'FAIL: source config leak';end if;
   denied:=false;
   begin perform public.rename_toolbox_eagle_resource(u,rid,1,'Unauthorized');
   exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized rename';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('eagle_test.admin'),true);
 r:=public.rename_toolbox_eagle_resource(u,rid,1,'Fictional Display Name');
 if r->>'display_title'<>'Fictional Display Name' or r->>'title'<>'Fictional Eagle Resource' or (r->>'version')::int<>2 then raise exception 'FAIL: display-only name';end if;
 denied:=false;
 begin perform public.set_toolbox_eagle_resource_source(u,'fictional_other_folder',null);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: replace source with published resources';end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('eagle_test.unit')::uuid; a uuid:=current_setting('eagle_test.admin')::uuid; r jsonb; denied boolean:=false;
begin
 r:=public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','fictional_key','fictional_eagle_pdf','application/pdf','Renamed Original','2026-02-01',2);
 if r->>'display_title'<>'Fictional Display Name' or (r->>'version')::int<>3 then raise exception 'FAIL: sync preserves display name';end if;
 begin perform public.save_toolbox_eagle_resource_snapshot(u,a,'fictional_eagle_folder','fictional_key','fictional_eagle_pdf','application/pdf','Stale','2026-03-01',2);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale sync';end if;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('eagle_test.unit')::uuid; rid uuid:=current_setting('eagle_test.row')::uuid; r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('eagle_test.admin'),true);
 r:=public.rename_toolbox_eagle_resource(u,rid,3,'');
 if r->>'display_title' is not null then raise exception 'FAIL: restore original name';end if;
 if not public.remove_toolbox_eagle_resource(u,rid,4) then raise exception 'FAIL: remove';end if;
 if exists(select 1 from public.toolbox_eagle_resources where id=rid) then raise exception 'FAIL: removed resource still visible';end if;
end;
$$;
reset role;
rollback;
