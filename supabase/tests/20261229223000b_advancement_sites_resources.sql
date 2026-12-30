begin;
do $$
declare unit_a uuid; unit_b uuid; actor uuid; member_id uuid; kind text; subject_unit uuid;
begin
  insert into public.units(name,slug) values('Layout fixture A','fictional-sites-a') returning id into unit_a;
  insert into public.units(name,slug) values('Layout fixture B','fictional-sites-b') returning id into unit_b;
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
declare u uuid:=current_setting('layout.a')::uuid; v uuid:=current_setting('layout.b')::uuid;
 layout jsonb:='[{"id":"00000000-0000-4000-8000-000000000001","anchor":"advancement","label":"My Advancement","icon":"award","hidden":false,"roles":["everyone"],"sections":[{"id":"00000000-0000-4000-8000-000000000002","builtin":"playbook","display":"both","label":"Trail Links","hidden":false,"buttons":[]}]}]';
 r jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
 perform public.save_toolbox_admin_navigation_layout(u,0,layout);
 perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
 r:=public.get_toolbox_admin_navigation_layout(u,false);
 if r#>>'{items,0,sections,0,label}' is distinct from 'Trail Links' or r#>'{items,0,sections,0,buttons}' is distinct from '[]'::jsonb then raise exception 'Empty configured section missing'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('layout.admin_a'),true);
 layout:=jsonb_set(layout,'{0,sections,0,hidden}','true');
 perform public.save_toolbox_admin_navigation_layout(u,1,layout);
 perform set_config('request.jwt.claim.sub',current_setting('layout.parent_a'),true);
 r:=public.get_toolbox_admin_navigation_layout(u,false);
 if not (r->'suppressed' ? 'advancement/playbook') or r#>'{items,0,sections}' is distinct from '[]'::jsonb then raise exception 'Hidden section disclosed'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('layout.admin_b'),true);
 r:=public.get_toolbox_admin_navigation_layout(v,false);
 if r->'suppressed' ? 'advancement/playbook' then raise exception 'Cross-unit suppression'; end if;
 begin
   perform public.get_toolbox_admin_navigation_layout(u,false);
   raise exception 'Cross-unit read accepted';
 exception when insufficient_privilege then null; end;
end;
$test$;
rollback;
