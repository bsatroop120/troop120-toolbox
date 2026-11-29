-- 042B: fictional policy snapshot; all fixtures rolled back.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Policy Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Policy Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('policy_test.'||mode,actor::text,true);
 end loop;
 perform set_config('policy_test.unit',u::text,true);
end;
$$;
set local role service_role;
do $$
declare u uuid:=current_setting('policy_test.unit')::uuid;
 a uuid:=current_setting('policy_test.admin')::uuid;
 url text:='https://docs.google.com/document/d/fictional_policy_123/edit';
 body text:='Fictional Electronic Device Usage Policy for Scouts'||chr(10)||repeat('Fictional text. ',20);
 v timestamptz; mode text; denied boolean;
begin
 if has_function_privilege('authenticated','public.save_toolbox_electronic_policy_snapshot(uuid,uuid,text,text,text,timestamptz,timestamptz)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_electronic_policy_snapshot(uuid,uuid,text,text,text,timestamptz,timestamptz)','EXECUTE')
 or has_table_privilege('authenticated','public.toolbox_electronic_policy','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('anon','public.toolbox_electronic_policy','SELECT')
 then raise exception 'FAIL: snapshot privileges';end if;
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
   denied:=false;
   begin perform public.save_toolbox_electronic_policy_snapshot(u,current_setting('policy_test.'||mode)::uuid,url,'Fictional Electronic Use Policy',body,'2026-01-01',null);
   exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized import %',mode;end if;
 end loop;
 v:=public.save_toolbox_electronic_policy_snapshot(u,a,url,'Fictional Electronic Use Policy',body,'2026-01-01',null);
 if v is null then raise exception 'FAIL: initial import';end if;
 denied:=false;
 begin perform public.save_toolbox_electronic_policy_snapshot(u,a,url,'Fictional Electronic Use Policy',body,'2025-01-01',v);
 exception when raise_exception then if sqlerrm<>'A newer document has already been imported' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: older source';end if;
 denied:=false;
 begin perform public.save_toolbox_electronic_policy_snapshot(u,a,url,'Fictional Electronic Use Policy',body,'2026-02-01',null);
 exception when raise_exception then if sqlerrm<>'Policy changed; refresh before syncing' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: concurrent overwrite';end if;
 denied:=false;
 begin perform public.save_toolbox_electronic_policy_snapshot(u,a,url,'Fictional unrelated document',body,'2026-02-01',v);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: unrelated document';end if;
 if not exists(select 1 from public.toolbox_electronic_policy where unit_id=u and source_modified_at='2026-01-01' and refreshed_at=v and body_text=body) then raise exception 'FAIL: failed import lost snapshot';end if;
 v:=public.save_toolbox_electronic_policy_snapshot(u,a,url,'Fictional Electronic Use Policy',body||'Updated fictional text.','2026-02-01',v);
 if not exists(select 1 from public.toolbox_electronic_policy where unit_id=u and source_modified_at='2026-02-01') then raise exception 'FAIL: refresh';end if;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('policy_test.unit')::uuid; mode text;
begin
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('policy_test.'||mode),true);
   if public.can_refresh_toolbox_electronic_policy(u) is distinct from (mode='admin') then raise exception 'FAIL: sync authorization %',mode;end if;
   if exists(select 1 from public.toolbox_electronic_policy where unit_id=u) is distinct from (mode in ('admin','leader','parent','scout')) then raise exception 'FAIL: reader scope %',mode;end if;
 end loop;
end;
$$;
reset role;
rollback;
