-- Disposable regression test for the retired legacy logo API.
begin;
do $$
declare role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,'public.get_toolbox_troop_logo()','EXECUTE')
   or has_function_privilege(role_name,'public.save_toolbox_troop_logo(uuid,integer,text)','EXECUTE')
   or has_table_privilege(role_name,'toolbox_private.troop_branding','SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'FAIL: retired logo access for %',role_name;end if;
 end loop;
 if not has_function_privilege('anon','public.get_toolbox_unit_display_name()','EXECUTE')
  or not has_function_privilege('authenticated','public.save_toolbox_unit_display_name(uuid,integer,text)','EXECUTE')
 then raise exception 'FAIL: troop number permissions changed';end if;
end;$$;
set local role anon;
do $$ begin
 if public.get_toolbox_unit_display_name() is null then raise exception 'FAIL: public troop name unavailable';end if;
end;$$;
rollback;
