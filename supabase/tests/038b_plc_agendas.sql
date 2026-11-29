-- 038B: fictional source and access regression; no real Drive IDs.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional PLC Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional PLC Member','adult',mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('plc.test.'||mode,actor::text,true);
 end loop;
 perform set_config('plc.test.unit',u::text,true);
end;
$$;

set local role authenticated;
do $$
declare u uuid:=current_setting('plc.test.unit')::uuid; m text; denied boolean;
begin
 if has_function_privilege('anon','public.can_read_toolbox_plc_agendas(uuid)','EXECUTE') or
 has_function_privilege('anon','public.set_toolbox_plc_agenda_source(uuid,text,text)','EXECUTE') or
 has_table_privilege('anon','public.toolbox_plc_agenda_source','SELECT') or
 has_table_privilege('authenticated','public.toolbox_plc_agenda_source','INSERT,UPDATE,DELETE') then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('plc.test.admin'),true);
 if not public.set_toolbox_plc_agenda_source(u,'fictional_plc_folder','fictional_key') then raise exception 'FAIL: save source';end if;
 if not exists(select 1 from public.toolbox_plc_agenda_source where unit_id=u and folder_id='fictional_plc_folder') then raise exception 'FAIL: admin source read';end if;
 foreach m in array array['admin','leader','parent','outsider','inactive'] loop
  perform set_config('request.jwt.claim.sub',current_setting('plc.test.'||m),true);
  if public.can_read_toolbox_plc_agendas(u) is distinct from (m in ('admin','leader','parent')) then raise exception 'FAIL: read eligibility %',m;end if;
  if m<>'admin' then
   if exists(select 1 from public.toolbox_plc_agenda_source where unit_id=u) then raise exception 'FAIL: source leak %',m;end if;
   denied:=false;
   begin perform public.set_toolbox_plc_agenda_source(u,'fictional_other_folder',null);
   exception when raise_exception then denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized source change %',m;end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('plc.test.admin'),true);
 if public.can_read_toolbox_plc_agendas(gen_random_uuid()) then raise exception 'FAIL: wrong unit';end if;
 if not public.set_toolbox_plc_agenda_source(u,'fictional_new_folder',null) then raise exception 'FAIL: source update';end if;
 if not exists(select 1 from public.toolbox_plc_agenda_source where unit_id=u and folder_id='fictional_new_folder' and resource_key is null) then raise exception 'FAIL: source update persisted';end if;
end;
$$;
reset role;
set local role service_role;
do $$ begin
 if not exists(select 1 from public.toolbox_plc_agenda_source where unit_id=current_setting('plc.test.unit')::uuid) then raise exception 'FAIL: server source read';end if;
end; $$;
reset role;
rollback;
