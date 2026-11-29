-- 036B: disposable fictional fixtures; rollback every change.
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
 or has_table_privilege('authenticated','public.toolbox_packing_lists','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_column_privilege('authenticated','public.toolbox_packing_lists','category','UPDATE')
 or has_function_privilege('anon','public.move_toolbox_packing_list(uuid,uuid,integer,text)','EXECUTE')
 or not has_function_privilege('authenticated','public.move_toolbox_packing_list(uuid,uuid,integer,text)','EXECUTE')
 then raise exception 'FAIL: move grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 perform public.set_toolbox_packing_source(u,'fictional_folder_123','fictional_key');
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; a uuid:=current_setting('packing.test.admin')::uuid; r jsonb;
begin
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','backpacking','Fictional source title','Fictional gear',now(),0);
 perform set_config('packing.test.row',r->>'id',true);
 perform set_config('packing.test.synced',r->>'refreshed_at',true);
 perform set_config('packing.test.modified',r->>'source_modified_at',true);
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_456','backpacking','Other source title','Other gear',now(),0);
 perform set_config('packing.test.other',r->>'id',true);
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; rid uuid:=current_setting('packing.test.row')::uuid; mode text; denied boolean; r jsonb; v_category text;
begin
 foreach mode in array array['leader','parent','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('packing.test.'||mode),true);
   denied:=false;
   begin perform public.move_toolbox_packing_list(u,rid,1,'truck-camping');
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized move';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 r:=public.rename_toolbox_packing_list(u,rid,1,'Custom checklist');
 r:=public.move_toolbox_packing_list(u,rid,2,'day-hikes');
 if r->>'category' is distinct from 'day-hikes' or r->>'display_title' is distinct from 'Custom checklist'
 or r->>'title' is distinct from 'Fictional source title' or r->>'source_id' is distinct from 'fictional_document_123'
 or (r->>'version')::int<>3 or r ? 'body_text'
 or r->>'refreshed_at' is distinct from current_setting('packing.test.synced')
 or r->>'source_modified_at' is distinct from current_setting('packing.test.modified')
 or not exists(select 1 from public.toolbox_packing_lists where id=rid and category='day-hikes' and body_text='Fictional gear')
 or not exists(select 1 from public.toolbox_packing_lists where id=current_setting('packing.test.other')::uuid and category='backpacking' and version=1)
 then raise exception 'FAIL: independent category move';end if;
 r:=public.move_toolbox_packing_list(u,rid,3,'day-hikes');
 if (r->>'version')::int<>3 then raise exception 'FAIL: no-op';end if;
 denied:=false;
 begin perform public.move_toolbox_packing_list(u,rid,2,'truck-camping');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;
 begin perform public.move_toolbox_packing_list(u,gen_random_uuid(),3,'truck-camping');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: wrong row';end if;
 foreach v_category in array array[null::text,'','not-a-category'] loop
   denied:=false;
   begin perform public.move_toolbox_packing_list(u,rid,3,v_category);
   exception when raise_exception then if sqlerrm<>'Invalid packing list category' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: invalid category';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.parent'),true);
 if not exists(select 1 from public.toolbox_packing_lists where id=rid and category='day-hikes')
 or exists(select 1 from public.toolbox_packing_lists where id=rid and category='backpacking')
 then raise exception 'FAIL: member category reads';end if;
end;
$$;
reset role;
set local role service_role;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; a uuid:=current_setting('packing.test.admin')::uuid; r jsonb;
begin
 r:=public.save_toolbox_packing_snapshot(u,a,'fictional_folder_123','fictional_document_123','day-hikes','New Drive title','Updated gear',now(),3);
 if r->>'category' is distinct from 'day-hikes' or r->>'display_title' is distinct from 'Custom checklist' or (r->>'version')::int<>4
 then raise exception 'FAIL: sync retains selected category and custom name';end if;
end;
$$;
reset role;
set local role authenticated;
do $$
declare u uuid:=current_setting('packing.test.unit')::uuid; rid uuid:=current_setting('packing.test.row')::uuid;
begin
 perform set_config('request.jwt.claim.sub',current_setting('packing.test.admin'),true);
 if not public.remove_toolbox_packing_list(u,rid,4) then raise exception 'FAIL: remove after move';end if;
end;
$$;
reset role;
rollback;
