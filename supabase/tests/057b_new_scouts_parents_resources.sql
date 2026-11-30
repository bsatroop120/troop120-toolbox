-- 057B: run in disposable reference PostgreSQL, not production.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Resource Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Resource Member','adult',mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('resource.test.'||mode,actor::text,true);
 end loop;
 perform set_config('resource.test.unit',u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('resource.test.unit')::uuid; mode text; actor uuid; r jsonb; rid uuid; denied boolean; c integer;
begin
 if has_table_privilege('anon','public.toolbox_resources','SELECT')
 or has_table_privilege('authenticated','public.toolbox_resources','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_resource(uuid,uuid,integer,text,text,text,text)','EXECUTE')
 or has_function_privilege('anon','public.remove_toolbox_resource(uuid,uuid,integer)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 actor:=current_setting('resource.test.admin')::uuid;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 r:=public.save_toolbox_resource(u,null,0,'new-scouts-parents','Fictional resource','https://example.invalid/guide','Fictional text');
 rid:=(r->>'id')::uuid;
 if (r->>'version')::integer<>1 then raise exception 'FAIL: create';end if;
 r:=public.save_toolbox_resource(u,rid,1,'eagle-source','Fictional updated resource',null,'Fictional guidance');
 if (r->>'version')::integer<>2 or r->>'category'<>'eagle-source' then raise exception 'FAIL: update';end if;
 denied:=false;
 begin perform public.save_toolbox_resource(u,rid,1,'new-scouts-parents','Stale',null,'Stale');
 exception when raise_exception then denied:=true;end;
 if not denied then raise exception 'FAIL: stale version';end if;
 denied:=false;
 begin perform public.save_toolbox_resource(u,null,0,'new-scouts-parents','Invalid','javascript:alert(1)','');
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid URL';end if;
 foreach mode in array array['leader','parent','outsider','inactive'] loop
   actor:=current_setting('resource.test.'||mode)::uuid;
   perform set_config('request.jwt.claim.sub',actor::text,true);
   select count(*) into c from public.toolbox_resources where id=rid;
   if c<>(case when mode in ('leader','parent') then 1 else 0 end) then raise exception 'FAIL: read scope';end if;
   denied:=false;
   begin perform public.remove_toolbox_resource(u,rid,2);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized remove';end if;
   denied:=false;
   begin perform public.save_toolbox_resource(u,rid,2,'new-scouts-parents','Denied',null,'Denied');
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized write';end if;
 end loop;
 actor:=current_setting('resource.test.admin')::uuid;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 if not public.remove_toolbox_resource(u,rid,2) then raise exception 'FAIL: admin remove';end if;
 if exists(select 1 from public.toolbox_resources where id=rid) then raise exception 'FAIL: removal';end if;
end;
$$;
reset role;
rollback;
