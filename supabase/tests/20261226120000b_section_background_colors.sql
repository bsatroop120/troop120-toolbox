
begin;
do $$
declare ua uuid; ub uuid; actor uuid; member_id uuid; kind text; legacy uuid;
begin
 insert into public.units(name,slug) values('Color A','fictional-color-a-'||gen_random_uuid()) returning id into ua;
 insert into public.units(name,slug) values('Color B','fictional-color-b-'||gen_random_uuid()) returning id into ub;
 perform set_config('colors.a',ua::text,true);
 perform set_config('colors.b',ub::text,true);
 insert into public.toolbox_resource_sections(unit_id,area,title,visible_roles,hidden) values(ua,'troop-desk','Restricted legacy',array['leader'],false) returning id into legacy;
 perform set_config('colors.legacy',legacy::text,true);
 foreach kind in array array['admin','parent'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,email_confirmed_at) values(actor,actor::text||'@example.invalid',now());
  insert into public.profiles(id,display_name) values(actor,'Fictional color tester');
  insert into public.members(unit_id,display_name,member_type,active) values(ua,'Fictional color tester','adult',true) returning id into member_id;
  insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,ua,member_id);
  insert into public.user_roles(profile_id,unit_id,role_code) values(actor,ua,kind);
  perform set_config('colors.'||kind,actor::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare ua uuid:=current_setting('colors.a')::uuid; ub uuid:=current_setting('colors.b')::uuid;
 items jsonb:='[
 {"id":"10000000-0000-4000-8000-000000000001","anchor":"desk","label":"Troop Desk","icon":"book","hidden":false,"roles":["everyone"],"sections":[
 {"id":"10000000-0000-4000-8000-000000000002","builtin":"information","label":"Troop Information","hidden":false,"display":"both","background":"light-blue","buttons":[]},
 {"id":"10000000-0000-4000-8000-000000000003","label":"Custom","hidden":false,"background":"sage-green","buttons":[{"id":"10000000-0000-4000-8000-000000000004","label":"Site","icon":"link","hidden":false,"roles":["everyone"],"kind":"website","target":"https://example.invalid"}]},
 {"id":"10000000-0000-4000-8000-000000000005","builtin":"resource-placeholder","label":"Restricted legacy","hidden":false,"display":"both","background":"light-gray","buttons":[]}]},
 {"id":"10000000-0000-4000-8000-000000000006","anchor":"packing","label":"Packing Lists","icon":"pack","hidden":false,"roles":["everyone"],"sections":[
 {"id":"10000000-0000-4000-8000-000000000007","builtin":"packing-backpacking","label":"Backpacking","hidden":false,"display":"both","background":"linen","buttons":[]}]}]';
 result jsonb; candidate jsonb; rev integer; v jsonb;
begin
 items:=jsonb_set(items,'{0,sections,2,builtin}',to_jsonb('resource-'||current_setting('colors.legacy')));
 perform set_config('request.jwt.claim.sub',current_setting('colors.admin'),true);
 result:=public.save_toolbox_admin_navigation_layout(ua,0,items);
 rev:=(result->>'revision')::integer;
 if result->'items'<>items then raise exception 'Colors not preserved'; end if;
 if public.get_toolbox_admin_navigation_layout(ua,true)->'items'<>items then raise exception 'Colors not saved'; end if;
 foreach v in array array['"bogus"'::jsonb,'null'::jsonb,'4'::jsonb,'{}'::jsonb] loop
  candidate:=jsonb_set(items,'{0,sections,0,background}',v);
  begin perform public.save_toolbox_admin_navigation_layout(ua,rev,candidate); raise exception 'Invalid color accepted'; exception when invalid_parameter_value then null; end;
 end loop;
 candidate:=jsonb_set(items,'{0,sections,1,buttons,0,background}','"linen"');
 begin perform public.save_toolbox_admin_navigation_layout(ua,rev,candidate); raise exception 'Button background accepted'; exception when invalid_parameter_value then null; end;
 candidate:=jsonb_set(items,'{0,sections,2,builtin}','"resource-10000000-0000-4000-8000-000000009999"');
 begin perform public.save_toolbox_admin_navigation_layout(ua,rev,candidate); raise exception 'Unknown legacy section accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.save_toolbox_admin_navigation_layout(ub,0,items); raise exception 'Cross-unit write allowed'; exception when raise_exception then if sqlerrm<>'Unit administration permission required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',current_setting('colors.parent'),true);
 result:=public.get_toolbox_admin_navigation_layout(ua,false);
 if result#>>'{items,0,sections,0,background}' is distinct from 'light-blue'
    or result#>>'{items,0,sections,1,background}' is distinct from 'sage-green'
    or result#>>'{items,1,sections,0,background}' is distinct from 'linen'
    or jsonb_array_length(result#>'{items,0,sections}')<>2
 then raise exception 'Member colors or visibility incorrect';end if;
 begin perform public.get_toolbox_admin_navigation_layout(ub,false); raise exception 'Cross-unit read allowed'; exception when insufficient_privilege then null; end;
 begin perform public.save_toolbox_admin_navigation_layout(ua,rev,items); raise exception 'Parent write allowed'; exception when raise_exception then if sqlerrm<>'Unit administration permission required' then raise; end if; end;
end $$;
reset role;
rollback;
