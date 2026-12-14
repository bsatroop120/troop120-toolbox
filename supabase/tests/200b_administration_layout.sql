begin;
do $$
declare unit_a uuid; unit_b uuid; actor uuid; member_id uuid; kind text; subject_unit uuid;
begin
  insert into public.units(name,slug) values('Layout fixture A','fictional-layout-a') returning id into unit_a;
  insert into public.units(name,slug) values('Layout fixture B','fictional-layout-b') returning id into unit_b;
  perform set_config('layout.a',unit_a::text,true);
  perform set_config('layout.b',unit_b::text,true);
  foreach kind in array array['admin_a','admin_b','parent_a','leader_a'] loop
    subject_unit:=case when kind='admin_b' then unit_b else unit_a end;
    actor:=gen_random_uuid();
    insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
    insert into public.profiles(id,display_name) values(actor,'Layout fixture');
    insert into public.members(unit_id,display_name,member_type,active)
      values(subject_unit,'Layout fixture','adult',true) returning id into member_id;
    insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,subject_unit,member_id);
    insert into public.user_roles(profile_id,unit_id,role_code)
      values(actor,subject_unit,case kind when 'parent_a' then 'parent' when 'leader_a' then 'leader' else 'admin' end);
    perform set_config('layout.'||kind,actor::text,true);
  end loop;
end;
$$;

set local role authenticated;
do $$
declare unit_a uuid:=current_setting('layout.a')::uuid;
        unit_b uuid:=current_setting('layout.b')::uuid;
        resource_a jsonb; resource_b jsonb; result jsonb; layout jsonb; forged jsonb;
        resource_path text[]:=array['0','sections','0','buttons','1','target'];
begin
  if has_table_privilege('authenticated','toolbox_private.admin_navigation_layout','SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('anon','public.get_toolbox_admin_navigation_layout(uuid,boolean)','EXECUTE')
     or has_function_privilege('anon','public.save_toolbox_admin_navigation_layout(uuid,integer,jsonb)','EXECUTE')
  then raise exception 'Unexpected direct access'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_b'),true);
  resource_b:=public.save_toolbox_resource(unit_b,null,0,'advancement-resources','Other unit fixture',null,'Fictional');
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
  resource_a:=public.save_toolbox_resource_with_visibility(unit_a,null,0,'advancement-resources','Parent fixture',null,'Fictional',array['parent'],false);
  layout:='[{"id":"00000000-0000-4000-8000-000000000001","label":"Fixture Nav Item","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","label":"Fixture Section","hidden":false,"buttons":[{"id":"00000000-0000-4000-8000-000000000003","label":"Fixture Website","icon":"link","hidden":false,"roles":["everyone"],"kind":"website","target":"https://example.invalid/info"},{"id":"00000000-0000-4000-8000-000000000004","label":"Fixture Parent Resource","icon":"file","hidden":false,"roles":["everyone"],"kind":"resource","target":""}]}]}]';
  layout:=jsonb_set(layout,resource_path,resource_a->'id');
  forged:=jsonb_set(layout,resource_path,resource_b->'id');
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,0,forged);
    raise exception 'Accepted cross-unit resource';
  exception when invalid_parameter_value then null; end;
  forged:=jsonb_set(layout,array['0','sections','0','buttons','0','target'],'"javascript:alert(1)"');
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,0,forged);
    raise exception 'Accepted unsafe URL';
  exception when invalid_parameter_value then null; end;
  result:=public.save_toolbox_admin_navigation_layout(unit_a,0,layout);
  if result->>'revision'<>'1' or result->'items'<>layout
  then raise exception 'Layout did not round trip'; end if;
  forged:=jsonb_set(layout,array['0','anchor'],'"admin"');
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,1,forged);
    raise exception 'Accepted a protected anchor';
  exception when invalid_parameter_value then null; end;
  forged:=jsonb_set(jsonb_set(layout,array['0','anchor'],'"patrols"'),array['0','hidden'],'true');
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,1,forged);
    raise exception 'Allowed a protected Nav Item to be hidden';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,0,layout);
    raise exception 'Accepted stale revision';
  exception when serialization_failure then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections,0,buttons}')<>2
  then raise exception 'Expected both Buttons for a parent'; end if;
  begin
    perform public.get_toolbox_admin_navigation_layout(unit_a,true);
    raise exception 'Allowed parent to use the editor API';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.leader_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections,0,buttons}')<>1
  then raise exception 'Exposed the restricted resource Button'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_b'),true);
  if public.get_toolbox_admin_navigation_layout(unit_b,false)<>'{"revision":0,"items":[],"suppressed":[]}'
  then raise exception 'Layout leaked to another unit'; end if;
  if public.initialize_toolbox_resource_starters(unit_b)<>2
     or public.initialize_toolbox_resource_starters(unit_b)<>0
     or exists(select 1 from public.toolbox_resources where unit_id=unit_b and category in ('builtin-plc','builtin-program-planning'))
  then raise exception 'Unexpected new-unit starter resources'; end if;
  begin
    perform public.get_toolbox_admin_navigation_layout(unit_a,false);
    raise exception 'Allowed cross-unit read';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
