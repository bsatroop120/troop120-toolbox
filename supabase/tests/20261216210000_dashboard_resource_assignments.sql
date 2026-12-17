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
  assignment:=public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',(written->>'id')::uuid,0);
  if assignment->>'slot'<>'meeting-plans' or assignment->>'resource_id'<>written->>'id' or assignment->>'version'<>'1' then raise exception 'Dashboard assignment did not save';end if;
  begin
    perform public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',(written->>'id')::uuid,0);
    raise exception 'Stale dashboard insert accepted';
  exception when raise_exception then
    if sqlerrm not like 'Dashboard assignment changed%' then raise;end if;
  end;
  begin
    perform public.save_toolbox_dashboard_resource_assignment(u,'not-a-card',(written->>'id')::uuid,1);
    raise exception 'Invalid Dashboard slot accepted';
  exception when raise_exception then
    if sqlerrm not like 'Invalid dashboard assignment%' then raise;end if;
  end;
  begin
    perform public.save_toolbox_dashboard_resource_assignment(u,'plc-agenda',gen_random_uuid(),0);
    raise exception 'Foreign Dashboard resource accepted';
  exception when raise_exception then
    if sqlerrm not like 'Resource is not compatible%' then raise;end if;
  end;
  perform set_config('request.jwt.claim.sub',current_setting('dashboard.parent'),true);
  rows:=public.get_toolbox_dashboard_resource_assignments(u);
  if rows<>jsonb_build_array(jsonb_build_object('slot','meeting-plans','resource_id',(written->>'id')::uuid,'version',1)) then raise exception 'Visible assignment missing for member';end if;
  begin
    perform public.save_toolbox_dashboard_resource_assignment(u,'meeting-plans',null,1);
    raise exception 'Parent Dashboard write accepted';
  exception when raise_exception then
    if sqlerrm not like 'Unit administration permission required%' then raise;end if;
  end;
  perform set_config('request.jwt.claim.sub',current_setting('dashboard.other_admin'),true);
  begin
    perform public.get_toolbox_dashboard_resource_assignments(u);
    raise exception 'Cross-unit Dashboard read accepted';
  exception when insufficient_privilege then null;end;
  begin
    perform public.save_toolbox_dashboard_resource_assignment(other_u,'meeting-plans',(written->>'id')::uuid,0);
    raise exception 'Cross-unit Dashboard resource accepted';
  exception when raise_exception then
    if sqlerrm not like 'Resource is not compatible%' then raise;end if;
  end;
end $$;
rollback;
