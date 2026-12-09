do $$
begin
 if has_table_privilege('anon','public.toolbox_personal_logo_preference','SELECT')
 or has_table_privilege('authenticated','public.toolbox_personal_logo_preference','INSERT,UPDATE,DELETE,TRUNCATE')
 or has_function_privilege('anon','public.save_toolbox_personal_logo_preference(uuid,text)','EXECUTE') then
   raise exception 'FAIL: personal logo preference grants';
 end if;
 if not exists(select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid where t.oid='public.toolbox_personal_logo_preference'::regclass and c.contype='p') then
   raise exception 'FAIL: account-scoped primary key';
 end if;
 if not exists(select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid where t.oid='public.toolbox_personal_logo_preference'::regclass and c.contype='c' and pg_get_constraintdef(c.oid) like '%campfire%') then
   raise exception 'FAIL: logo choices';
 end if;
end $$;
