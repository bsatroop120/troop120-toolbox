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

-- Fictional imported packing lists are exercised only before their retirement.
do $$ begin
if to_regclass('public.toolbox_packing_lists') is not null then
insert into public.toolbox_packing_lists(unit_id,source_id,category,title,body_text,source_modified_at)
values (current_setting('layout.a')::uuid,'fixture_pack_a','backpacking','Fixture A','- Water',now()),
       (current_setting('layout.b')::uuid,'fixture_pack_b','backpacking','Fixture B','- Food',now());
perform set_config('layout.pack_a',(select id::text from public.toolbox_packing_lists where source_id='fixture_pack_a'),true);
perform set_config('layout.pack_b',(select id::text from public.toolbox_packing_lists where source_id='fixture_pack_b'),true);
else
 perform set_config('layout.pack_a',gen_random_uuid()::text,true);
 perform set_config('layout.pack_b',gen_random_uuid()::text,true);
end if;
end $$;
set local role authenticated;
do $test$
declare unit_a uuid:=current_setting('layout.a')::uuid; unit_b uuid:=current_setting('layout.b')::uuid;
  layout jsonb; staged jsonb; saved jsonb; result jsonb; forged jsonb; new_id text; before_count integer;
  retired boolean:=to_regclass('public.toolbox_packing_lists') is null;
  draft_id constant text:='00000000-0000-4000-8000-000000000010';
  path_a constant text[]:=array['0','sections','0','buttons','0','target'];
  path_b constant text[]:=array['0','sections','0','buttons','1','target'];
  path_c constant text[]:=array['0','sections','0','buttons','2','target'];
begin
  if has_function_privilege('anon','public.save_toolbox_admin_navigation_layout_with_resources(uuid,integer,jsonb,jsonb)','EXECUTE')
  then raise exception 'Anonymous resource draft access';end if;
  layout:='[{"id":"00000000-0000-4000-8000-000000000001","label":"Fixture","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","label":"Packing","hidden":false,"buttons":[{"id":"00000000-0000-4000-8000-000000000003","label":"Native","icon":"list","hidden":false,"roles":["everyone"],"kind":"checklist","target":""},{"id":"00000000-0000-4000-8000-000000000004","label":"Same master","icon":"list","hidden":false,"roles":["everyone"],"kind":"checklist","target":""},{"id":"00000000-0000-4000-8000-000000000005","label":"Imported","icon":"list","hidden":false,"roles":["everyone"],"kind":"packing-list","target":""}]}]}]';
  layout:=jsonb_set(jsonb_set(jsonb_set(layout,path_a,to_jsonb(draft_id)),path_b,to_jsonb(draft_id)),path_c,to_jsonb(current_setting('layout.pack_a')));
  staged:='[{"id":"00000000-0000-4000-8000-000000000010","title":"Fixture master","description":"Instructions","body":"","category":"builtin-backpacking","visible_roles":["parent"],"hidden":false,"card_type":"checklist","checklist_items":[{"id":"00000000-0000-4000-8000-000000000011","label":"Water"}]}]';

  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
  result:=public.add_toolbox_resource_section(unit_a,'packing-lists','Fictional checklist section');
  staged:=jsonb_set(staged,'{0,category}',to_jsonb('custom-'||(result->>'id')));
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  begin
    perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,staged);
    raise exception 'Parent saved a resource draft';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_b'),true);
  begin
    perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,staged);
    raise exception 'Cross-unit admin saved a resource draft';
  exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
  select count(*) into before_count from public.toolbox_resources where unit_id=unit_a;
  forged:=jsonb_set(layout,path_c,to_jsonb(current_setting('layout.pack_b')));
  begin
    perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,forged,staged);
    raise exception 'Cross-unit imported destination accepted';
  exception when invalid_parameter_value then null;end;
  if (select count(*) from public.toolbox_resources where unit_id=unit_a)<>before_count then raise exception 'Resource orphan after rollback';end if;
  if retired then
    begin
      perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,staged);
      raise exception 'Retired imported destination accepted';
    exception when invalid_parameter_value then null;end;
    if (select count(*) from public.toolbox_resources where unit_id=unit_a)<>before_count then raise exception 'Resource orphan after retired destination rejection';end if;
    layout:=layout #- '{0,sections,0,buttons,2}';
  end if;
  begin
    perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,jsonb_set(staged,'{0,id}','"00000000-0000-4000-8000-000000000012"'));
    raise exception 'Unreferenced draft accepted';
  exception when invalid_parameter_value then null;end;
  saved:=public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,staged);
  new_id:=saved->'items'#>>path_a;
  if new_id is null or new_id=draft_id or new_id is distinct from saved->'items'#>>path_b
     or saved->>'revision'<>'1' or (select count(*) from public.toolbox_resources where unit_id=unit_a)<>before_count+1
  then raise exception 'Draft did not create exactly one shared master';end if;
  if not exists(select 1 from public.toolbox_resources where unit_id=unit_a and id::text=new_id and card_type='checklist' and checklist_items=staged#>'{0,checklist_items}')
  then raise exception 'Master not saved using existing storage';end if;
  begin
    perform public.save_toolbox_admin_navigation_layout_with_resources(unit_a,0,layout,staged);
    raise exception 'Stale retry accepted';
  exception when serialization_failure then null;end;
  if (select count(*) from public.toolbox_resources where unit_id=unit_a)<>before_count+1 then raise exception 'Duplicate after retry';end if;
  -- No duplication for imported lists; ordinary layout save can reference original.
  result:=public.save_toolbox_admin_navigation_layout(unit_a,1,saved->'items');
  if not retired and result->'items'#>>path_c is distinct from current_setting('layout.pack_a') then raise exception 'Imported ID changed';end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections,0,buttons}')<>(case when retired then 2 else 3 end) then raise exception 'Parent did not see permitted buttons';end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.leader_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if retired then
    if exists(select 1 from jsonb_array_elements(coalesce(result->'items','[]'::jsonb)) i cross join lateral jsonb_array_elements(coalesce(i->'sections','[]'::jsonb)) sec cross join lateral jsonb_array_elements(coalesce(sec->'buttons','[]'::jsonb)) b where b->>'kind' in ('checklist','packing-list')) then raise exception 'Resource visibility was bypassed';end if;
  elsif jsonb_array_length(result#>'{items,0,sections,0,buttons}')<>1 or result#>>'{items,0,sections,0,buttons,0,kind}'<>'packing-list'
  then raise exception 'Resource visibility was bypassed';end if;
end;
$test$;
reset role;
do $$ begin
if to_regclass('public.toolbox_packing_lists') is not null then
 delete from public.toolbox_packing_lists where id::text=current_setting('layout.pack_a');
end if;
end $$;
set local role authenticated;
do $test$
begin
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  if jsonb_array_length(public.get_toolbox_admin_navigation_layout(current_setting('layout.a')::uuid,false)#>'{items,0,sections,0,buttons}')<>2
  then raise exception 'Deleted imported list still visible';end if;
end;
$test$;
rollback;
