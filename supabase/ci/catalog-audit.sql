-- Compare application object definitions, not rows or secrets.
-- Called with public,pg_catalog search_path on both databases.
with relations as (
 select c.*,n.nspname as ns from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','toolbox_private') and c.relkind in ('r','p','v','m','S','f')
 and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
), functions as (
 select p.*,n.nspname as ns from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','toolbox_private') and p.prokind in ('f','p')
 and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
), roles(role_name) as (values ('anon'),('authenticated'),('service_role')),
objects as (
 select 'table:'||r.ns||'.'||r.relname as k,
 jsonb_build_array(r.relkind,r.relrowsecurity,r.relforcerowsecurity,pg_get_userbyid(r.relowner),
   (select jsonb_object_agg(role_name,jsonb_build_array(
     has_table_privilege(role_name,r.oid,'SELECT'),has_table_privilege(role_name,r.oid,'INSERT'),
     has_table_privilege(role_name,r.oid,'UPDATE'),has_table_privilege(role_name,r.oid,'DELETE'),
     has_table_privilege(role_name,r.oid,'TRUNCATE'),has_table_privilege(role_name,r.oid,'REFERENCES'),
     has_table_privilege(role_name,r.oid,'TRIGGER'))) from roles where role_name<>'service_role')
 ) as v from relations r where r.relkind in ('r','p','v','m','f')
 union all
 select 'column:'||r.ns||'.'||r.relname||'.'||a.attname,
 jsonb_build_array(format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,
   pg_get_expr(ad.adbin,ad.adrelid),
   (select jsonb_object_agg(role_name,jsonb_build_array(
      has_column_privilege(role_name,r.oid,a.attnum,'SELECT'),has_column_privilege(role_name,r.oid,a.attnum,'INSERT'),
      has_column_privilege(role_name,r.oid,a.attnum,'UPDATE'),has_column_privilege(role_name,r.oid,a.attnum,'REFERENCES')
   )) from roles where role_name<>'service_role'))
 from relations r join pg_attribute a on a.attrelid=r.oid
 left join pg_attrdef ad on ad.adrelid=a.attrelid and ad.adnum=a.attnum
 where a.attnum>0 and not a.attisdropped and r.relkind in ('r','p','v','m','f')
 union all
 select 'constraint:'||r.ns||'.'||r.relname||'.'||c.conname,
 jsonb_build_array(pg_get_constraintdef(c.oid),c.convalidated,c.condeferrable,c.condeferred)
 from pg_constraint c join relations r on r.oid=c.conrelid
 union all
 select 'index:'||r.ns||'.'||ic.relname,
 jsonb_build_array(pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready,i.indisunique)
 from pg_index i join relations r on r.oid=i.indrelid join pg_class ic on ic.oid=i.indexrelid
 union all
 select 'policy:'||r.ns||'.'||r.relname||'.'||p.polname,
 jsonb_build_array(p.polcmd,p.polpermissive,
   (select jsonb_agg(case when x=0 then 'PUBLIC' else pg_get_userbyid(x) end order by case when x=0 then 'PUBLIC' else pg_get_userbyid(x) end) from unnest(p.polroles) x),
   pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
 from pg_policy p join relations r on r.oid=p.polrelid
 union all
 -- The document source release owns only its seven explicitly named guards.
 -- Do not include unrelated managed Storage definitions or object metadata.
 select 'policy:storage.'||c.relname||'.'||p.polname,
 jsonb_build_array(p.polcmd,p.polpermissive,
   (select jsonb_agg(case when x=0 then 'PUBLIC' else pg_get_userbyid(x) end order by case when x=0 then 'PUBLIC' else pg_get_userbyid(x) end) from unnest(p.polroles) x),
   pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
 from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='storage' and c.relname in ('objects','buckets') and p.polname like 'resource_files_%'
 union all
 select 'storage-rls:storage.'||c.relname, to_jsonb(c.relrowsecurity)
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='storage' and c.relname in ('objects','buckets') and c.relkind='r'
 union all
 select 'trigger:'||r.ns||'.'||r.relname||'.'||t.tgname,
 jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled)
 from pg_trigger t join relations r on r.oid=t.tgrelid where not t.tgisinternal
 union all
 select 'trigger:auth.users.'||t.tgname,jsonb_build_array(pg_get_triggerdef(t.oid),t.tgenabled)
 from pg_trigger t where t.tgrelid='auth.users'::regclass and t.tgname='chat_verification_email_eligibility'
 union all
 select 'publication:public.toolbox_communication_signal',
   jsonb_build_object('insert',p.pubinsert,'update',p.pubupdate)
 from pg_publication p join pg_publication_tables t on t.pubname=p.pubname
 where p.pubname='supabase_realtime' and t.schemaname='public' and t.tablename='toolbox_communication_signal'
 union all
 select 'function:'||f.ns||'.'||f.proname||'('||pg_get_function_identity_arguments(f.oid)||')',
 jsonb_build_object('definition',pg_get_functiondef(f.oid),'body',f.prosrc,
   'security_definer',f.prosecdef,'volatility',f.provolatile,'parallel',f.proparallel,
   'strict',f.proisstrict,'owner',pg_get_userbyid(f.proowner),'settings',f.proconfig,
   'execute_privileges',(select jsonb_object_agg(role_name,has_function_privilege(role_name,f.oid,'EXECUTE')) from roles where role_name<>'service_role'))
 from functions f
 union all
 select 'schema:toolbox_private',
 jsonb_build_array(pg_get_userbyid(n.nspowner),
   (select jsonb_object_agg(role_name,jsonb_build_array(has_schema_privilege(role_name,n.oid,'USAGE'),has_schema_privilege(role_name,n.oid,'CREATE'))) from roles where role_name<>'service_role'))
 from pg_namespace n where n.nspname='toolbox_private'
)
select coalesce(jsonb_object_agg(k,v),'{}'::jsonb)::text from objects;
