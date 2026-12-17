-- Disposable fixtures; no production resources are touched.
begin;
do $$
declare u uuid; v uuid; a uuid; m uuid; k text; t uuid;
begin
 insert into public.units(name,slug) values('Fictional Cleanup Unit','fictional-cleanup') returning id into u;
 insert into public.units(name,slug) values('Fictional Other Cleanup Unit','fictional-cleanup-other') returning id into v;
 perform set_config('cleanup.unit',u::text,true);
 perform set_config('cleanup.other',v::text,true);
 foreach k in array array['admin','leader','other_admin'] loop
   t:=case when k='other_admin' then v else u end;
   a:=gen_random_uuid();
   insert into auth.users(id,email,email_confirmed_at) values(a,a::text||'@example.invalid',now());
   insert into public.profiles(id,display_name) values(a,'Fictional cleanup actor');
   insert into public.members(unit_id,display_name,member_type,active) values(t,'Fictional cleanup member','adult',true) returning id into m;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(a,t,m);
   insert into public.user_roles(profile_id,unit_id,role_code) values(a,t,case when k='leader' then 'leader' else 'admin' end);
   perform set_config('cleanup.'||k,a::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare u uuid:=current_setting('cleanup.unit')::uuid; c uuid; d uuid; v integer; x jsonb; items jsonb;
begin
 if has_function_privilege('anon','public.cleanup_toolbox_button_resource(uuid,uuid,integer,text)','EXECUTE')
   or has_table_privilege('authenticated','toolbox_private.button_resource_cleanup','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Cleanup access leak';end if;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.admin'),true);
 x:=public.save_toolbox_resource_card(u,null,0,'advancement-resources','Fictional written resource',null,'Fictional content',array['everyone'],false,'written','','book','[]');
 c:=(x->>'id')::uuid;v:=(x->>'version')::integer;
 items:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'label','Documents','icon','book','hidden',false,'roles',array['everyone'],
  'sections',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'label','Plans','hidden',false,'buttons',jsonb_build_array(
  jsonb_build_object('id',gen_random_uuid(),'label','Document','hidden',true,'roles',array['everyone'],'icon','book','kind','resource','structured',true,'target',c))))));
 perform public.save_toolbox_admin_navigation_layout(u,0,items);
 if public.cleanup_toolbox_button_resource(u,c,v,'begin')->>'reason' is distinct from 'shared' then raise exception 'Hidden button resource deleted';end if;
 perform public.save_toolbox_admin_navigation_layout(u,1,'[]');
 perform public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',c,0);
 if public.cleanup_toolbox_button_resource(u,c,v,'begin')->>'reason' is distinct from 'shared' then raise exception 'Dashboard resource deleted';end if;
 perform public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',null,1);
 if public.cleanup_toolbox_button_resource(u,c,v+1,'begin')->>'reason' is distinct from 'changed' then raise exception 'Stale cleanup accepted';end if;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.other_admin'),true);
 begin
   perform public.cleanup_toolbox_button_resource(u,c,v,'begin');
   raise exception 'Cross-unit cleanup accepted';
 exception when raise_exception then if sqlerrm not like 'Unit administration permission required%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.leader'),true);
 begin
   perform public.cleanup_toolbox_button_resource(u,c,v,'begin');
   raise exception 'Leader cleanup accepted';
 exception when raise_exception then if sqlerrm not like 'Unit administration permission required%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('cleanup.admin'),true);
 if public.cleanup_toolbox_button_resource(u,c,null,'inspect')->>'eligible' is distinct from 'true' then raise exception 'Orphan not offered';end if;
 if public.cleanup_toolbox_button_resource(u,c,v,'begin')->>'removed' is distinct from 'true' then raise exception 'Orphan not removed';end if;
 if exists(select 1 from public.toolbox_resources where id=c) then raise exception 'Orphan card remained';end if;
 x:=public.save_toolbox_resource_card(u,null,0,'advancement-resources','Fictional upload',null,'guide.txt',array['everyone'],false,'native-upload','','document','[]');
 perform set_config('cleanup.upload',x->>'id',true);perform set_config('cleanup.version',x->>'version',true);
end $$;
reset role;
-- Simulate a ready private file's metadata (there is no real Storage object).
insert into public.toolbox_resource_files(unit_id,resource_id,file_name,mime_type,size_bytes,state,created_by)
values(current_setting('cleanup.unit')::uuid,current_setting('cleanup.upload')::uuid,'guide.txt','text/plain',10,'ready',current_setting('cleanup.admin')::uuid);
set local role authenticated;
do $$
declare u uuid:=current_setting('cleanup.unit')::uuid; c uuid:=current_setting('cleanup.upload')::uuid; v integer:=current_setting('cleanup.version')::integer; f uuid; x jsonb;
begin
 x:=public.cleanup_toolbox_button_resource(u,c,v,'begin');
 if x->>'eligible' is distinct from 'true' or x->>'removed' is distinct from 'false' or jsonb_array_length(x->'files')<>1 then raise exception 'File cleanup not reserved';end if;
 f:=(x#>>'{files,0}')::uuid;
 begin
   perform public.save_toolbox_dashboard_resource_assignment(u,'plc-agenda',c,0);
   raise exception 'Cleanup race permitted';
 exception when raise_exception then if sqlerrm not like 'Resource cleanup in progress%' then raise;end if;end;
 if public.cleanup_toolbox_button_resource(u,c,v,'finish')->>'reason' is distinct from 'files_pending' then raise exception 'Premature cleanup accepted';end if;
 perform public.delete_toolbox_resource_file(u,f,false);
 perform public.delete_toolbox_resource_file(u,f,true);
 if public.cleanup_toolbox_button_resource(u,c,v,'finish')->>'removed' is distinct from 'true' then raise exception 'Upload orphan not removed';end if;
end $$;
rollback;

