-- Fictional authorization and optimistic-write coverage for Dashboard cards.
begin;
do $$
declare u uuid; other_u uuid; actor uuid; member_id uuid; kind text; target_unit uuid;
begin
  insert into public.units(name,slug) values('Fictional Dashboard Unit','fictional-dashboard') returning id into u;
  insert into public.units(name,slug) values('Fictional Other Dashboard Unit','fictional-dashboard-other') returning id into other_u;
  perform set_config('dashboard.unit',u::text,true);perform set_config('dashboard.other_unit',other_u::text,true);
  foreach kind in array array['admin','parent','other_admin'] loop
    target_unit:=case when kind='other_admin' then other_u else u end;actor:=gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
    insert into public.profiles(id,display_name) values(actor,'Fictional dashboard actor');
    insert into public.members(unit_id,display_name,member_type,active) values(target_unit,'Fictional dashboard member','adult',true) returning id into member_id;
    insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,target_unit,member_id);
    insert into public.user_roles(profile_id,unit_id,role_code) values(actor,target_unit,case when kind='parent' then 'leader' else 'admin' end);
    perform set_config('dashboard.'||kind,actor::text,true);
  end loop;
end $$;

set local role authenticated;
do $$
declare u uuid:=current_setting('dashboard.unit')::uuid; other_u uuid:=current_setting('dashboard.other_unit')::uuid;
        written jsonb; assignment jsonb; rows jsonb;
begin
  if has_table_privilege('anon','public.toolbox_dashboard_resource_assignments','SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.toolbox_dashboard_resource_assignments','SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('anon','public.get_toolbox_dashboard_resource_assignments(uuid)','EXECUTE')
     or has_function_privilege('anon','public.save_toolbox_dashboard_resource_assignment(uuid,text,uuid,integer)','EXECUTE')
  then raise exception 'Unexpected direct Dashboard assignment access';end if;
  perform set_config('request.jwt.claim.sub',current_setting('dashboard.admin'),true);
  written:=public.save_toolbox_resource(u,null,0,'advancement-resources','Fictional Dashboard Plan',null,'Fictional written plan');
  perform public.save_toolbox_admin_navigation_layout(u,0,jsonb_build_array(jsonb_build_object(
   'id',gen_random_uuid(),'label','Documents','icon','book','hidden',false,'roles',array['everyone'],
   'sections',jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'label','Plans','hidden',false,'buttons',jsonb_build_array(
    jsonb_build_object('id','11111111-1111-4111-8111-111111111111','label','Plan','hidden',false,'roles',array['everyone'],'icon','book','kind','resource','structured',true,'target',written->>'id'),
    jsonb_build_object('id','22222222-2222-4222-8222-222222222222','label','Folder','hidden',true,'roles',array['everyone'],'icon','book','kind','google-folder','target','https://drive.google.com/drive/folders/example')
   ))))));
  perform public.save_toolbox_dashboard_button_assignment(u,'meeting-plans','11111111-1111-4111-8111-111111111111',0);
  perform public.save_toolbox_dashboard_button_assignment(u,'plc-minutes','22222222-2222-4222-8222-222222222222',0);
  rows:=public.get_toolbox_dashboard_resource_assignments(u);
  if rows#>>'{0,button,label}' is distinct from 'Plan' or rows#>>'{1,button,label}' is not null then raise exception 'Incorrect button visibility';end if;
  perform public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',null,1);
  if public.get_toolbox_dashboard_resource_assignments(u)#>>'{0,button_id}' is not null then raise exception 'Button reference left behind';end if;
  perform set_config('request.jwt.claim.sub',current_setting('dashboard.other_admin'),true);
  begin
    perform public.save_toolbox_dashboard_button_assignment(other_u,'meeting-plans','11111111-1111-4111-8111-111111111111',0);
    raise exception 'Cross-unit assignment accepted';
  exception when raise_exception then
    if sqlerrm not like 'Incompatible document button%' then raise;end if;
  end;
end $$;
rollback;
