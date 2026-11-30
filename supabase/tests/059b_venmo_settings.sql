-- 059B: fictional payment settings and permission checks; all changes rolled back.
begin;
do $$
declare u uuid; actor uuid; member uuid; mode text;
begin
 select id into strict u from public.units where slug='troop-120';
 foreach mode in array array['admin','leader','parent','scout','outsider','inactive'] loop
   actor:=gen_random_uuid();
   insert into auth.users(id,email) values(actor,actor::text||'@example.invalid');
   insert into public.profiles(id,display_name) values(actor,'Fictional Venmo Account');
   if mode<>'outsider' then
     insert into public.members(unit_id,display_name,member_type,active)
       values(u,'Fictional Venmo Member',case when mode='scout' then 'youth' else 'adult' end,mode<>'inactive') returning id into member;
     insert into public.member_accounts(profile_id,unit_id,member_id) values(actor,u,member);
     insert into public.user_roles(profile_id,unit_id,role_code)
       values(actor,u,case when mode='inactive' then 'admin' else mode end);
   end if;
   perform set_config('venmo_test.'||mode,actor::text,true);
 end loop;
 perform set_config('venmo_test.unit',u::text,true);
end;
$$;
set local role authenticated;
do $$
declare u uuid:=current_setting('venmo_test.unit')::uuid; mode text; r jsonb; denied boolean;
 png text:='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRuoAAAAASUVORK5CYII=';
begin
 if has_table_privilege('anon','public.toolbox_venmo_settings','SELECT')
 or has_table_privilege('authenticated','public.toolbox_venmo_settings','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_venmo_settings(uuid,integer,text,text,text)','EXECUTE')
 then raise exception 'FAIL: grants';end if;
 perform set_config('request.jwt.claim.sub',current_setting('venmo_test.admin'),true);
 r:=public.save_toolbox_venmo_settings(u,0,'fictional-troop','Fictional instructions',png);
 if (r->>'version')::integer<>1 or r->>'qr_png'<>png then raise exception 'FAIL: create';end if;
 foreach mode in array array['leader','parent','scout','outsider','inactive'] loop
   perform set_config('request.jwt.claim.sub',current_setting('venmo_test.'||mode),true);
   if exists(select 1 from public.toolbox_venmo_settings where unit_id=u) is distinct from (mode in ('leader','parent','scout')) then raise exception 'FAIL: reader scope %',mode;end if;
   denied:=false;
   begin perform public.save_toolbox_venmo_settings(u,1,'wrong','',null);
   exception when raise_exception then if sqlerrm<>'Administrator access required' then raise;end if;denied:=true;end;
   if not denied then raise exception 'FAIL: unauthorized save %',mode;end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('venmo_test.admin'),true);
 denied:=false;
 begin perform public.save_toolbox_venmo_settings(u,0,'wrong','',null);
 exception when raise_exception then if sqlerrm<>'Venmo settings changed; refresh before saving' then raise;end if;denied:=true;end;
 if not denied then raise exception 'FAIL: stale write';end if;
 denied:=false;
 begin perform public.save_toolbox_venmo_settings(u,1,'https://evil.invalid','',null);
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid username';end if;
 denied:=false;
 begin perform public.save_toolbox_venmo_settings(u,1,'fictional-troop','','invalid QR');
 exception when check_violation then denied:=true;end;
 if not denied then raise exception 'FAIL: invalid image';end if;
 if not exists(select 1 from public.toolbox_venmo_settings where unit_id=u and version=1 and qr_png=png) then raise exception 'FAIL: prior settings lost';end if;
 r:=public.save_toolbox_venmo_settings(u,1,'fictional-troop','Updated',null);
 if (r->>'version')::integer<>2 or r->>'instructions'<>'Updated' or r->>'qr_png' is not null then raise exception 'FAIL: update and QR removal';end if;
end;
$$;
reset role;
rollback;
