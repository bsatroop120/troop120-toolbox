begin;
do $$
declare name text;
begin
 foreach name in array array['public.toolbox_packing_lists','public.toolbox_packing_source','toolbox_private.packing_list_pdfs','public.toolbox_personal_packing_checks'] loop
  if to_regclass(name) is not null then raise exception 'Retired relation remains: %', name; end if;
 end loop;
 if exists(select 1 from information_schema.columns where table_schema='toolbox_private' and table_name='event_information' and column_name='packing_list_id') then raise exception 'Retired event assignment column remains'; end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','toolbox_private') and p.proname=any(array['get_toolbox_packing_pdf','move_toolbox_packing_list','remove_toolbox_packing_list','rename_toolbox_packing_list','save_toolbox_packing_document','save_toolbox_packing_snapshot','set_toolbox_packing_source'])) then raise exception 'Retired RPC remains'; end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','toolbox_private') and p.prosrc ~ '(public\.toolbox_packing_lists|public\.toolbox_packing_source|toolbox_private\.packing_list_pdfs|public\.toolbox_personal_packing_checks|[.]packing_list_id)') then raise exception 'Retired database dependency remains'; end if;
 if to_regclass('toolbox_private.resource_event_packing_lists') is null or to_regprocedure('public.get_toolbox_event_packing_documents(uuid,text)') is null then raise exception 'Current packing infrastructure removed'; end if;
 if has_function_privilege('anon','public.get_toolbox_event_information(uuid,text)','EXECUTE') or has_function_privilege('anon','public.save_toolbox_event_information_with_document(uuid,text,text,integer,uuid,boolean,uuid,boolean)','EXECUTE') then raise exception 'Event RPC grants changed'; end if;
end $$;
rollback;
