begin;
-- Run after the existing layout and button-destination migrations.
do $test$
declare section jsonb:='{"id":"00000000-0000-4000-8000-000000000001","label":"Example","hidden":false,"buttons":[]}'::jsonb;
        button jsonb:='{"id":"00000000-0000-4000-8000-000000000002","label":"Example","hidden":false,"kind":"website","target":"https://example.invalid","icon":"book","roles":["everyone"]}'::jsonb;
        s text[]:=array['id','label','hidden','buttons'];
        b text[]:=array['id','label','hidden','kind','target','icon','roles'];
        v text;
begin
  if not toolbox_private.admin_layout_entry_valid(section,s) then raise exception 'Legacy section rejected';end if;
  foreach v in array array['page','nav','both'] loop
    if not toolbox_private.admin_layout_entry_valid(section||jsonb_build_object('display',v),s)
       or not toolbox_private.admin_layout_entry_valid(button||jsonb_build_object('display',v),b)
    then raise exception 'Valid placement rejected: %',v;end if;
  end loop;
  if toolbox_private.admin_layout_entry_valid(section||'{"display":"unknown"}',s)
     or toolbox_private.admin_layout_entry_valid(button||'{"display":null}',b)
     or toolbox_private.admin_layout_entry_valid(section||'{"unexpected":true}',s)
  then raise exception 'Malformed placement accepted';end if;
end;
$test$;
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
do $test$
declare unit_a uuid:=current_setting('layout.a')::uuid; unit_b uuid:=current_setting('layout.b')::uuid;
  layout jsonb; result jsonb; candidate jsonb; loc text; b_loc text; rev integer:=0;
  s_path constant text[]:=array['0','sections','0','display'];
  b_path constant text[]:=array['0','sections','0','buttons','0','display'];
begin
  layout:='[{"id":"00000000-0000-4000-8000-000000000001","label":"Fixture","icon":"book","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","label":"Section","hidden":false,"buttons":[{"id":"00000000-0000-4000-8000-000000000003","label":"Site","icon":"link","hidden":false,"roles":["parent"],"kind":"website","target":"https://example.invalid"}]}]}]';
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
  result:=public.save_toolbox_admin_navigation_layout(unit_a,rev,layout);
  rev:=rev+1;
  if result->'items'<>layout then raise exception 'Legacy layout was modified';end if;
  foreach loc in array array['page','nav','both'] loop
    foreach b_loc in array array['page','nav','both'] loop
      candidate:=jsonb_set(jsonb_set(layout,s_path,to_jsonb(loc)),b_path,to_jsonb(b_loc));
      if loc='both' or loc=b_loc then
        result:=public.save_toolbox_admin_navigation_layout(unit_a,rev,candidate);
        rev:=rev+1;
        if result->'items'<>candidate then raise exception 'Placement not persisted';end if;
      else
        begin
          perform public.save_toolbox_admin_navigation_layout(unit_a,rev,candidate);
          raise exception 'Incompatible placement accepted';
        exception when invalid_parameter_value then null;end;
      end if;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if result#>>'{items,0,sections,0,buttons,0,display}' is distinct from 'both' then raise exception 'Member did not receive saved placement';end if;
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,rev,candidate);
    raise exception 'Parent saved placement';
  exception when insufficient_privilege then null;
    when raise_exception then if sqlerrm<>'Unit administration permission required' then raise;end if;
  end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.leader_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections}')<>0 then raise exception 'Unauthorized destination exposed';end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_b'),true);
  begin
    perform public.get_toolbox_admin_navigation_layout(unit_a,false);
    raise exception 'Cross-unit read accepted';
  exception when insufficient_privilege then null;end;
end;
$test$;
rollback;
