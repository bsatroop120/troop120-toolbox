begin;
do $$
declare unit_a uuid; unit_b uuid; actor uuid; member_id uuid; kind text; subject_unit uuid;
begin
  insert into public.units(name,slug) values('Layout fixture A','fictional-layout-a') returning id into unit_a;
  insert into public.units(name,slug) values('Layout fixture B','fictional-layout-b') returning id into unit_b;
  perform set_config('layout.a',unit_a::text,true);
  perform set_config('layout.b',unit_b::text,true);
  perform set_config('layout.visual_editor',(strpos(pg_get_functiondef('toolbox_private.validate_admin_layout(uuid,jsonb)'::regprocedure),'Protected native tool cannot be deleted')>0)::text,true);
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
declare unit_a uuid:=current_setting('layout.a')::uuid;
  items jsonb:='[{
    "id":"00000000-0000-4000-8000-000000000001","anchor":"dashboard","label":"Dashboard","icon":"home","hidden":false,"roles":["everyone"],
    "sections":[
      {"id":"00000000-0000-4000-8000-000000000002","builtin":"announcements","display":"both","label":"Announcements","hidden":false,
        "buttons":[{"id":"00000000-0000-4000-8000-000000000003","label":"Link","icon":"link","hidden":false,"roles":["everyone"],"kind":"website","target":"https://example.invalid"}]},
      {"id":"00000000-0000-4000-8000-000000000004","label":"For parents","hidden":false,"roles":["parent"],
        "buttons":[{"id":"00000000-0000-4000-8000-000000000005","label":"Parent link","icon":"link","hidden":false,"roles":["everyone"],"kind":"website","target":"https://example.invalid"}]}
    ]}]';
  revision integer; result jsonb; candidate jsonb;
  visual_editor boolean:=current_setting('layout.visual_editor')::boolean;
begin
  perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
  result:=public.save_toolbox_admin_navigation_layout(unit_a,0,items);
  revision:=(result->>'revision')::integer;
  if result->'items'<>items then raise exception 'The layout changed on save';end if;
  foreach candidate in array array[
    jsonb_set(items,'{0,sections,0,label}','"Altered"'),
    jsonb_set(items,'{0,sections,0,builtin}','"unknown"'),
    jsonb_set(items,'{0,sections,0,hidden}','true'),
    jsonb_set(items,'{0,anchor}','"upcoming"'),
    jsonb_set(items,'{0,sections,1,roles}','["unknown"]')
  ] loop
    -- The visual editor intentionally permits renaming/hiding protected sections.
    -- Earlier schemas still reject both; all schemas must reject invalid attachments/audiences.
    if visual_editor and (candidate#>>'{0,sections,0,label}'='Altered' or candidate#>>'{0,sections,0,hidden}'='true') then
      result:=public.save_toolbox_admin_navigation_layout(unit_a,revision,candidate);
      if result->'items'<>candidate then raise exception 'Protected section settings not persisted'; end if;
      revision:=(result->>'revision')::integer;
      result:=public.save_toolbox_admin_navigation_layout(unit_a,revision,items);
      revision:=(result->>'revision')::integer;
      continue;
    end if;
    begin
      perform public.save_toolbox_admin_navigation_layout(unit_a,revision,candidate);
      raise exception 'Invalid page attachment or audience accepted';
    exception when invalid_parameter_value then null;end;
  end loop;
  begin
    perform public.save_toolbox_admin_navigation_layout(unit_a,0,items);
    raise exception 'A stale editor overwrote the layout';
  exception when serialization_failure then null;end;
  perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections}')<>2 then raise exception 'Parent sections missing';end if;
  perform set_config('request.jwt.claim.sub',current_setting('layout.leader_a'),true);
  result:=public.get_toolbox_admin_navigation_layout(unit_a,false);
  if jsonb_array_length(result#>'{items,0,sections}')<>1 then raise exception 'Parent section exposed to a leader';end if;
end;
$test$;
rollback;
