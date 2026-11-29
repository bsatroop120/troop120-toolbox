-- 034B: fictional fixtures, disposable database only.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Packing Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Packing Member','adult',mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('packing.test.'||mode,actor::text,true);
 end loop;
 perform set_config('packing.test.unit',u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid;
begin
 if has_table_privilege('anon','public.toolbox_packing_lists','SELECT')
 or has_table_privilege('anon','public.toolbox_packing_source','SELECT')
 or has_table_privilege('authenticated','public.toolbox_packing_lists','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_table_privilege('authenticated','public.toolbox_packing_source','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('authenticated','public.save_toolbox_packing_snapshot(uuid,uuid,text,text,text,text,text,timestamptz,integer)','EXECUTE')
 or has_function_privilege('anon','public.save_toolbox_packing_snapshot(uuid,uuid,text,text,text,text,text,timestamptz,integer)','EXECUTE')
 or has_function_privilege('anon','public.set_toolbox_packing_source(uuid,text,text)','EXECUTE')
 or has_function_privilege('anon','public.remove_toolbox_packing_list(uuid,uuid,integer)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 if not public.set_toolbox_packing_source(u,'fictional_folder_123','fictional_key') then raise exception 'FAIL: configure';end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; a uuid:=current_setting('packing.test.admin')::uuid;
 r jsonb; denied boolean; mode text;
begin
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','backpacking','Fictional checklist','Fictional gear',now(),0);
 if (r->>'version')::int<>1 then raise exception 'FAIL: insert';end if;
 perform set_config('packing.test.row',r->>'id',true);
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','truck-camping','Fictional checklist','Updated fictional gear',now(),1);
 if (r->>'version')::int<>2 or r->>'category'<>'truck-camping' then raise exception 'FAIL: update';end if;
 denied:=false;
 begin perform public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','backpacking','Stale','Stale gear',now(),1);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;
 begin perform public.save_toolbox_packing_snapshot(u,a,'fictional_folder_456','fictional_document_456','backpacking','Wrong source','Wrong source',now(),0);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: wrong source';end if;
 foreach mode in array array['leader','parent','outsider','inactive'] loop
   denied:=false;
   begin perform public.save_toolbox_packing_snapshot(u,current_setting('packing.test.'||mode)::uuid,'fictional_folder_123','fictional_document_456','backpacking','Denied','Denied',now(),0);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized snapshot';end if;
 end loop;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; rid uuid:=current_setting('packing.test.row')::uuid; mode text; denied boolean;c integer;
begin
 foreach mode in array array['leader','parent','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('packing.test.'||mode),true);
   select count(*) into c from public.toolbox_packing_lists where id=rid;
   if c<>(case when mode in ('leader','parent') then 1 else 0 end) then raise exception 'FAIL: member read scope';end if;
   if exists(select 1 from public.toolbox_packing_source where unit_id=u) then raise exception 'FAIL: private folder key visible';end if;
   denied:=false;
   begin perform public.remove_toolbox_packing_list(u,rid,2);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized removal';end if;
   denied:=false;
   begin perform public.set_toolbox_packing_source(u,'fictional_folder_456',null);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized config';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 denied:=false;
 begin perform public.set_toolbox_packing_source(u,'fictional_folder_456',null);
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: change source with imported lists';end if;
 if not public.remove_toolbox_packing_list(u,rid,2) then raise exception 'FAIL: remove';end if;
 if exists(select 1 from public.toolbox_packing_lists where id=rid) then raise exception 'FAIL: removed list visible';end if;
end;
$$;
reset role;
rollback;
