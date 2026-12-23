begin;

do $$
declare rls_enabled boolean;
begin
  select c.relrowsecurity into rls_enabled
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname='toolbox_drive_credentials' and c.relkind='r';
  if rls_enabled is distinct from true then raise exception 'FAIL: credential storage must have RLS enabled'; end if;
  if has_table_privilege('anon','public.toolbox_drive_credentials','select')
     or has_table_privilege('anon','public.toolbox_drive_credentials','insert')
     or has_table_privilege('authenticated','public.toolbox_drive_credentials','select')
     or has_table_privilege('authenticated','public.toolbox_drive_credentials','insert')
     or has_table_privilege('authenticated','public.toolbox_drive_credentials','update')
     or has_table_privilege('authenticated','public.toolbox_drive_credentials','delete') then
    raise exception 'FAIL: client roles must not access encrypted credential rows';
  end if;
  if not has_table_privilege('service_role','public.toolbox_drive_credentials','select')
     or not has_table_privilege('service_role','public.toolbox_drive_credentials','insert')
     or not has_table_privilege('service_role','public.toolbox_drive_credentials','update')
     or not has_table_privilege('service_role','public.toolbox_drive_credentials','delete') then
    raise exception 'FAIL: Edge Function service role must access encrypted credential rows';
  end if;
  if exists(select 1 from pg_policies where schemaname='public' and tablename='toolbox_drive_credentials') then
    raise exception 'FAIL: credential storage must not expose client policies';
  end if;
end;
$$;

rollback;
