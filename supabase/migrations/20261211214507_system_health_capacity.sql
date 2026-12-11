-- Phase 1: project-wide capacity telemetry, never member record contents.
-- Decimal byte references are the published free-plan allowances, not billing API data.
create table toolbox_private.system_health_capacity_settings(
 singleton boolean primary key default true check(singleton),
 warning_percent integer not null default 75,
 critical_percent integer not null default 90,
 revision integer not null default 0 check(revision>=0),
 check(warning_percent between 1 and 99 and critical_percent between 2 and 100 and warning_percent<critical_percent)
);
create table toolbox_private.system_health_daily(
 day date primary key,
 measured_at timestamptz not null,
 database_bytes bigint not null check(database_bytes>=0),
 storage_bytes bigint check(storage_bytes>=0),
 breakdown jsonb not null check(jsonb_typeof(breakdown)='object')
);
alter table toolbox_private.system_health_capacity_settings enable row level security;
alter table toolbox_private.system_health_daily enable row level security;
revoke all on toolbox_private.system_health_capacity_settings,toolbox_private.system_health_daily from public,anon,authenticated,service_role;
insert into toolbox_private.system_health_capacity_settings(singleton) values(true);

-- Existing physical table sizes include indexes and TOAST; assign each heap
-- to exactly one coarse feature category. Other schemas are the residual.
-- No table names, storage object names or record contents leave the database.
create function toolbox_private.measure_system_health_capacity()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_now timestamptz:=clock_timestamp(); v_db bigint; v_app bigint; v_breakdown jsonb; v_storage bigint;
begin
 select coalesce(sum(bytes),0)::bigint,coalesce(jsonb_object_agg(category,bytes),'{}'::jsonb)
 into v_app,v_breakdown from (
  select category,sum(bytes)::bigint as bytes from (
   select case
    when c.relname='audit_logs' or c.relname like '%permission%' or c.relname like '%consent%' then 'security'
    when c.relname like '%packing%' or c.relname like '%resource%' or c.relname in ('toolbox_bylaws','toolbox_parent_handbook','toolbox_electronic_policy') then 'resources'
    when c.relname ~ '(advancement|merit_badge|scoutbook_(mb_)?reports|scoutbook_verified)' then 'advancement'
    when c.relname ~ '(plc_|leadership_report|meeting_plan)' then 'leadership'
    when c.relname ~ '(calendar|rsvp_|event_information|event_doc|trip_|band_events|band_refresh|meal_plan|meal_edit)' then 'activities'
    when c.relname ~ '(attendance|login_race)' then 'attendance'
    when c.relname ~ '(quartermaster|^qm_)' then 'equipment'
    when c.relname ~ '(chat|message|post_|posts_|announcement|notification|mail_|issue_)' then 'communications'
    when c.relname ~ '(album|photo_upload|patrol_patches)' then 'media'
    when c.relname in ('members','member_accounts','profiles','user_roles','roles','units','family_relationships','access_requests','patrols','patrol_members','toolbox_adult_positions','toolbox_scout_responsibilities','permanent_administrator') then 'membership'
    else 'other_application' end as category,pg_total_relation_size(c.oid) as bytes
   from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
   where n.nspname in ('public','toolbox_private') and c.relkind='r'
  ) t group by category
 ) grouped;
 v_db:=pg_database_size(current_database());
 v_breakdown:=v_breakdown||jsonb_build_object('system_other',greatest(0,v_db-v_app));
 -- Logical object sizes are a project estimate; an unknown/malformed size
 -- must not masquerade as zero. Local schema replay may lack Storage.
 if to_regclass('storage.objects') is not null then
  begin
   execute $q$select case when count(*) filter(where not coalesce(metadata->>'size' ~ '^[0-9]{1,18}$',false))>0 then null
     else coalesce(sum((metadata->>'size')::bigint),0)::bigint end from storage.objects$q$ into v_storage;
  exception when undefined_column or undefined_table or insufficient_privilege or numeric_value_out_of_range or invalid_text_representation then v_storage:=null;
  end;
 end if;
 return jsonb_build_object('day',(v_now at time zone 'UTC')::date,'measured_at',v_now,'database_bytes',v_db,'storage_bytes',v_storage,'breakdown',v_breakdown);
end;$$;
revoke all on function toolbox_private.measure_system_health_capacity() from public,anon,authenticated,service_role;

create function toolbox_private.capture_system_health_capacity()
returns void language plpgsql security invoker set search_path='' as $$
declare s jsonb;
begin
 s:=toolbox_private.measure_system_health_capacity();
 insert into toolbox_private.system_health_daily(day,measured_at,database_bytes,storage_bytes,breakdown)
 values((s->>'day')::date,(s->>'measured_at')::timestamptz,(s->>'database_bytes')::bigint,(s->>'storage_bytes')::bigint,s->'breakdown')
 on conflict(day) do nothing;
 -- Bounded telemetry only: 400 UTC dates, not operational or archive records.
 delete from toolbox_private.system_health_daily where day<(clock_timestamp() at time zone 'UTC')::date-399;
end;$$;
revoke all on function toolbox_private.capture_system_health_capacity() from public,anon,authenticated,service_role;

create function public.get_toolbox_system_health(p_unit_id uuid,p_days integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s jsonb; latest jsonb; h jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or not toolbox_private.has_unit_admin_access(p_unit_id) then
  raise exception using errcode='42501',message='Administrator access required';
 end if;
 if p_days is null or p_days not in (0,30,90,365) then raise exception 'Invalid health history range';end if;
 select to_jsonb(t)-'singleton' into strict s from toolbox_private.system_health_capacity_settings t where singleton;
 select to_jsonb(d) into latest from toolbox_private.system_health_daily d order by day desc limit 1;
 if p_days>0 then
  select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'database_bytes',d.database_bytes,'storage_bytes',d.storage_bytes) order by d.day),'[]'::jsonb)
  into h from toolbox_private.system_health_daily d where d.day>=(now() at time zone 'UTC')::date-(p_days-1) and d.day<=(now() at time zone 'UTC')::date;
 end if;
 return jsonb_build_object('settings',s,'sample',latest,'history',h,'can_edit',toolbox_private.has_site_admin_access(p_unit_id),
  'database_limit_bytes',500000000,'storage_limit_bytes',1000000000,'server_time',now());
end;$$;
revoke all on function public.get_toolbox_system_health(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_system_health(uuid,integer) to authenticated;

create function public.save_toolbox_system_health_thresholds(p_unit_id uuid,p_expected_revision integer,p_warning_percent integer,p_critical_percent integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old_row toolbox_private.system_health_capacity_settings%rowtype; new_row toolbox_private.system_health_capacity_settings%rowtype;
begin
 if auth.uid() is null or not toolbox_private.has_site_admin_access(p_unit_id) then
  raise exception using errcode='42501',message='Site Admin access required';
 end if;
 if p_expected_revision is null or p_warning_percent is null or p_critical_percent is null
  or p_warning_percent not between 1 and 99 or p_critical_percent not between 2 and 100 or p_warning_percent>=p_critical_percent
 then raise exception 'Warning must be below critical; use whole percentages from 1 to 100';end if;
 select * into strict old_row from toolbox_private.system_health_capacity_settings where singleton for update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception using errcode='42501',message='Site Admin access required';end if;
 if old_row.revision<>p_expected_revision then raise exception 'Thresholds changed; refresh before saving';end if;
 if old_row.warning_percent<>p_warning_percent or old_row.critical_percent<>p_critical_percent then
  update toolbox_private.system_health_capacity_settings set warning_percent=p_warning_percent,critical_percent=p_critical_percent,revision=revision+1
   where singleton returning * into new_row;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
   values(p_unit_id,auth.uid(),'system_health.thresholds_updated','unit',p_unit_id,jsonb_build_object('previous',to_jsonb(old_row)-'singleton','current',to_jsonb(new_row)-'singleton'));
 else new_row:=old_row;end if;
 return to_jsonb(new_row)-'singleton';
end;$$;
revoke all on function public.save_toolbox_system_health_thresholds(uuid,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_system_health_thresholds(uuid,integer,integer,integer) to authenticated;

-- Use the existing hosted pg_cron worker. Do not require a new service,
-- external credential, or cron extension in portable database replay.
create function toolbox_private.install_system_health_capacity_cron()
returns bigint language plpgsql security invoker set search_path='' as $$
declare j bigint; cmd text:=$cmd$select toolbox_private.capture_system_health_capacity(); delete from cron.job_run_details where jobid=(select jobid from cron.job where jobname='basecamp-system-health-capacity') and end_time<now()-interval '7 days';$cmd$;
begin
 if current_user<>'postgres' or to_regclass('cron.job') is null or current_setting('cron.database_name',true) is distinct from current_database() then raise exception 'Capacity scheduler unavailable';end if;
 if exists(select 1 from cron.job where jobname='basecamp-system-health-capacity' and (username<>current_user or command<>cmd)) then raise exception 'Conflicting capacity scheduler';end if;
 select cron.schedule('basecamp-system-health-capacity','15 6 * * *',cmd) into j;
 if not exists(select 1 from cron.job where jobid=j and active and database=current_database() and username=current_user and schedule='15 6 * * *' and command=cmd) then raise exception 'Unable to verify capacity scheduler';end if;
 return j;
end;$$;
revoke all on function toolbox_private.install_system_health_capacity_cron() from public,anon,authenticated,service_role;
select toolbox_private.capture_system_health_capacity();
do $$ begin
 if exists(select 1 from pg_extension where extname='pg_cron') then perform toolbox_private.install_system_health_capacity_cron();end if;
end;$$;
