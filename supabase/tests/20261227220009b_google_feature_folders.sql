begin;
do $$
begin
 if has_table_privilege('anon','public.toolbox_google_feature_folders','SELECT')
  or has_table_privilege('authenticated','public.toolbox_google_feature_folders','SELECT')
  or has_table_privilege('authenticated','public.toolbox_google_feature_folders','INSERT')
  or has_table_privilege('authenticated','public.toolbox_google_feature_folders','UPDATE')
  or has_table_privilege('authenticated','public.toolbox_google_feature_folders','DELETE')
  or not has_table_privilege('service_role','public.toolbox_google_feature_folders','SELECT')
  or not has_table_privilege('service_role','public.toolbox_google_feature_folders','INSERT')
  or not has_table_privilege('service_role','public.toolbox_google_feature_folders','UPDATE')
  or has_table_privilege('service_role','public.toolbox_google_feature_folders','DELETE')
  or not (select relrowsecurity from pg_class where oid='public.toolbox_google_feature_folders'::regclass)
 then raise exception 'Google feature-folder grants are unsafe'; end if;
end;
$$;
rollback;
