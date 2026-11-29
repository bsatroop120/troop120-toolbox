-- 037B: fictional PDF signature fixtures (not actual documents); rollback every change.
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
 if has_table_privilege('authenticated','toolbox_private.packing_list_pdfs','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','toolbox_private.packing_list_pdfs','SELECT')
 or has_function_privilege('authenticated','public.save_toolbox_packing_document(uuid,uuid,text,text,text,text,text,timestamptz,integer,text)','EXECUTE')
 or has_function_privilege('anon','public.get_toolbox_packing_pdf(uuid,uuid,timestamptz)','EXECUTE')
 or not has_function_privilege('authenticated','public.get_toolbox_packing_pdf(uuid,uuid,timestamptz)','EXECUTE')
 then raise exception 'FAIL: PDF grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 perform public.set_toolbox_packing_source(u,'fictional_folder_123','fictional_key');
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; a uuid:=current_setting('packing.test.admin')::uuid; r jsonb; denied boolean;
begin
 r:=public.save_toolbox_packing_document(u,a,'fictional_folder_123','fictional_document_123','backpacking','Fictional source','Gear',now(),0,'JVBERi0xLjQ=');
 if (r->>'version')::int<>1 or r->>'formatted' is distinct from 'true' or r ? 'body_text' then raise exception 'FAIL: PDF save metadata';end if;
 perform set_config('packing.test.row',r->>'id',true);
 perform set_config('packing.test.synced',r->>'refreshed_at',true);
 denied:=false;
 begin perform public.save_toolbox_packing_document(u,a,'fictional_folder_123','fictional_document_123','backpacking','Bad','Bad',now(),1,'YQ==');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid PDF';end if;
 denied:=false;
 begin perform public.save_toolbox_packing_document(u,current_setting('packing.test.parent')::uuid,'fictional_folder_123','fictional_document_123','backpacking','Bad','Bad',now(),1,'JVBERi0xLjQ=');
 exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: nonadmin publish';end if;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; rid uuid:=current_setting('packing.test.row')::uuid; synced timestamptz:=current_setting('packing.test.synced')::timestamptz; mode text; denied boolean; r jsonb;
begin
 foreach mode in array array['admin','leader','parent'] loop
   perform set_config('request.jwt.claim.sub',current_setting('packing.test.'||mode),true);
   if public.get_toolbox_packing_pdf(u,rid,synced) is distinct from 'JVBERi0xLjQ=' then raise exception 'FAIL: permitted PDF read';end if;
   if public.get_toolbox_packing_pdf(u,rid,synced+interval '1 second') is not null then raise exception 'FAIL: stale timestamp';end if;
 end loop;
 foreach mode in array array['outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('packing.test.'||mode),true);
   denied:=false;
   begin perform public.get_toolbox_packing_pdf(u,rid,synced);
   exception when raise_exception then if sqlerrm<>'Member access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized PDF read';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 r:=public.rename_toolbox_packing_list(u,rid,1,'Custom checklist');
 r:=public.move_toolbox_packing_list(u,rid,2,'day-hikes');
 if public.get_toolbox_packing_pdf(u,rid,synced) is distinct from 'JVBERi0xLjQ=' then raise exception 'FAIL: rename or move loses PDF';end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; a uuid:=current_setting('packing.test.admin')::uuid; r jsonb;
begin
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','day-hikes','Updated source','New gear',now(),3);
 if (r->>'version')::int<>4 then raise exception 'FAIL: legacy sync';end if;
 perform set_config('packing.test.new_synced',r->>'refreshed_at',true);
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; rid uuid:=current_setting('packing.test.row')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 if public.get_toolbox_packing_pdf(u,rid,current_setting('packing.test.new_synced')::timestamptz) is not null
 or public.get_toolbox_packing_pdf(u,rid,current_setting('packing.test.synced')::timestamptz) is not null then raise exception 'FAIL: stale PDF visible after text sync';end if;
 if not public.remove_toolbox_packing_list(u,rid,4) then raise exception 'FAIL: remove';end if;
end;
$$;
reset role;
do $$ begin
 if exists(select 1 from toolbox_private.packing_list_pdfs where list_id=current_setting('packing.test.row')::uuid) then raise exception 'FAIL: orphan PDF';end if;
end; $$;
rollback;
