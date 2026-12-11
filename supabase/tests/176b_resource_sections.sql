-- Fictional resource section accounts; disposable reference database only.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 perform set_config('rs.unit',u::text,true);
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
  insert into public.profiles(id,display_name) values(actor,'Fictional Resource Section Account');
  if mode<>'outsider' then
   insert into public.members(unit_id,display_name,member_type,active)
   values(u,'Fictional Resource Section Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
   insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
   insert into public.user_roles(profile_id,unit_id,role_code) values(actor,u,case when mode='inactive' then 'admin' else mode end);
  end if;
  perform set_config('rs.'||mode,actor::text,true);
 end loop;
end;$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('rs.unit')::uuid; mode text; a jsonb; b jsonb; r jsonb; rid uuid; services uuid; sid uuid; denied boolean;
begin
 if has_table_privilege('anon','public.toolbox_resource_sections','SELECT')
 or has_table_privilege('authenticated','public.toolbox_resource_sections','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.add_toolbox_resource_section(uuid,text,text)','EXECUTE')
 or has_function_privilege('anon','public.remove_toolbox_resource_section(uuid,uuid)','EXECUTE')
 then raise exception 'FAIL: section grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('rs.admin'),true);
 a:=public.add_toolbox_resource_section(u,'advancement','Fictional Skill Practice');
 b:=public.add_toolbox_resource_section(u,'troop-desk','Fictional Forms');
 sid:=(a->>'id')::uuid;
 r:=public.save_toolbox_resource(u,null,0,'custom-'||sid::text,'Fictional link','https://example.invalid/guide','');
 rid:=(r->>'id')::uuid;
 r:=public.save_toolbox_resource(u,null,0,'troop-services','Fictional services','https://example.invalid/services','');
 services:=(r->>'id')::uuid;
 if not exists(select 1 from public.toolbox_resources where id=rid and custom_section_id=sid) then raise exception 'FAIL: custom placement';end if;
 denied:=false;
 begin perform public.remove_toolbox_resource_section(u,sid);exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: nonempty removal';end if;
 denied:=false;
 begin perform public.add_toolbox_resource_section(u,'advancement','Playbook');exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: built-in name';end if;
 denied:=false;
 begin perform public.add_toolbox_resource_section(u,'advancement','fictional skill practice');exception when unique_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: duplicate section name';end if;
 denied:=false;
 begin perform public.save_toolbox_resource(u,null,0,'custom-'||gen_random_uuid()::text,'Invalid',null,'Invalid');exception when foreign_key_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: missing section';end if;
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('rs.'||mode),true);
  if (exists(select 1 from public.toolbox_resource_sections where id=sid)) is distinct from (mode in ('leader','parent','scout')) then raise exception 'FAIL: section visibility %',mode;end if;
  denied:=false;begin perform public.add_toolbox_resource_section(u,'advancement','Unauthorized');exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized section create %',mode;end if;
  denied:=false;begin perform public.remove_toolbox_resource_section(u,(b->>'id')::uuid);exception when raise_exception then denied:=true;end;
  if not denied then raise exception 'FAIL: unauthorized section removal %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('rs.admin'),true);
 r:=public.save_toolbox_resource(u,rid,1,'troop-services','Moved',null,'Moved safely');
 if not public.remove_toolbox_resource_section(u,sid) then raise exception 'FAIL: empty section removal';end if;
 if not exists(select 1 from public.toolbox_resources where id=rid and category='troop-services' and custom_section_id is null) then raise exception 'FAIL: move preserved resource';end if;
 if not public.remove_toolbox_resource_section(u,(b->>'id')::uuid) then raise exception 'FAIL: second section removal';end if;
 perform public.remove_toolbox_resource(u,rid,2);
 perform public.remove_toolbox_resource(u,services,1);
end;$$;
reset role;
rollback;
