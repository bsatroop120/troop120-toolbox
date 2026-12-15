-- Unit-scoped snoozes for individually verified, unrelated Cloudflare advisories.
-- The collector remains authoritative. No credential, user token, or provider
-- payload is accepted from the browser. Only private storage is modified.
create table toolbox_private.health_advisory_snoozes(
 unit_id uuid not null references public.units(id) on delete cascade,
 provider text not null check(provider='cloudflare'),
 incident_id text not null check(incident_id ~ '^[a-z0-9]{12}$'),
 episode_id text not null check(length(episode_id) between 14 and 128),
 impact text not null check(impact in ('minor','maintenance')),
 title text not null check(length(title) between 1 and 160),
 snoozed_by uuid not null,
 snoozed_by_label text not null check(length(snoozed_by_label) between 1 and 120),
 snoozed_at timestamptz not null,
 expires_at timestamptz not null,
 revoked_at timestamptz,
 revoked_by uuid,
 primary key(unit_id,provider,incident_id,episode_id),
 check(isfinite(snoozed_at) and isfinite(expires_at) and expires_at>snoozed_at and expires_at<=snoozed_at+interval '720 hours'),
 check(revoked_at is null or (isfinite(revoked_at) and revoked_at>=snoozed_at)),
 check(revoked_by is null or revoked_at is not null)
);
alter table toolbox_private.health_advisory_snoozes enable row level security;
revoke all on toolbox_private.health_advisory_snoozes from public,anon,authenticated,service_role;

-- Only the first approved, verified provider has an incident adapter. A six-hour
-- collector cadence permits at most twelve hours of age for snooze eligibility.
-- Every direct production hosting check must still be healthy. Any ambiguous
-- advisory identity or component scope fails open to displaying the advisory.
create function toolbox_private.snoozable_cloudflare_advisories(p_metrics jsonb,p_measured_at timestamptz,p_now timestamptz)
returns setof jsonb language sql stable security invoker set search_path='' as $$
 with rows as (
  select a from jsonb_array_elements(case when jsonb_typeof(p_metrics->'advisories')='array'
   then case when jsonb_array_length(p_metrics->'advisories')<=12 then p_metrics->'advisories' else '[]'::jsonb end
   else '[]'::jsonb end) as item(a)
 ), valid as (
  select a from rows where jsonb_typeof(a)='object'
   and jsonb_typeof(a->'incident_id')='string' and a->>'incident_id' ~ '^[a-z0-9]{12}$'
   and jsonb_typeof(a->'episode_id')='string'
   and jsonb_typeof(a->'updated_at')='string' and a->>'updated_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$'
   and a->>'episode_id'=(a->>'incident_id')||':'||(a->>'updated_at')
   and a->>'impact' in ('none','minor','major','critical','maintenance')
   and jsonb_typeof(a->'affects_monitored_service') in ('boolean','null')
   and jsonb_typeof(a->'title')='string' and a->>'title' ~ '^[ -~]{1,160}$' and a->>'title' !~ '[<>]'
 )
 select a from valid where a->>'impact' in ('minor','maintenance')
  and a->'affects_monitored_service'='false'::jsonb
  and (select count(*) from valid)=(select count(*) from rows)
  and (select count(distinct a->>'incident_id') from rows)=(select count(*) from rows)
  and p_measured_at between p_now-interval '12 hours' and p_now+interval '5 minutes'
  and p_metrics->'http_status'='200'::jsonb and p_metrics->'dns_ok'='true'::jsonb
  and p_metrics->'tls_ok'='true'::jsonb and p_metrics->'domain_configured'='true'::jsonb
  and p_metrics->>'deploy_status'='success' and p_metrics->>'deploy_sync'='in_sync'
  and p_metrics->>'pages_status'='operational' and p_metrics->>'cdn_status'='operational'
  and p_metrics->>'service_status' in ('minor','maintenance');
$$;
revoke all on function toolbox_private.snoozable_cloudflare_advisories(jsonb,timestamptz,timestamptz) from public,anon,authenticated,service_role;

-- Revisions are intentionally conservative: even an update to an incident
-- invalidates an earlier snooze. A resolved, missing, unverified, escalated,
-- or interrupted reading cannot resurrect the old snooze on a later sample.
create function toolbox_private.invalidate_health_advisory_snoozes()
returns trigger language plpgsql security invoker set search_path='' as $$
declare previous_measurement timestamptz; v_now timestamptz; invalidated record;
begin
 perform pg_advisory_xact_lock(hashtextextended('basecamp-health-advisory:cloudflare',0));
 if exists(select 1 from toolbox_private.provider_health_daily where provider='cloudflare' and day>new.day) then return new; end if;
 if tg_op='UPDATE' then previous_measurement:=old.measured_at;
 else select measured_at into previous_measurement from toolbox_private.provider_health_daily where provider='cloudflare' and day<new.day order by day desc limit 1;
 end if;
 v_now:=clock_timestamp();
 for invalidated in
  update toolbox_private.health_advisory_snoozes s set revoked_at=v_now
   where s.provider='cloudflare' and s.revoked_at is null and s.expires_at>v_now
    and (previous_measurement is null or new.measured_at>previous_measurement+interval '12 hours'
      or not exists(select 1 from toolbox_private.snoozable_cloudflare_advisories(new.metrics,new.measured_at,v_now) a
       where a->>'incident_id'=s.incident_id and a->>'episode_id'=s.episode_id and a->>'impact'=s.impact))
   returning s.*
 loop
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,occurred_at,details)
   values(invalidated.unit_id,null,'system_health.advisory_invalidated','unit',invalidated.unit_id,v_now,
    jsonb_build_object('provider',invalidated.provider,'incident_id',invalidated.incident_id,'episode_id',invalidated.episode_id,
     'title',invalidated.title,'actor_label','System','expires_at',invalidated.expires_at));
 end loop;
 return new;
end;$$;
revoke all on function toolbox_private.invalidate_health_advisory_snoozes() from public,anon,authenticated,service_role;
create trigger health_advisory_snapshot_invalidation
 after insert or update on toolbox_private.provider_health_daily
 for each row when(new.provider='cloudflare')
 execute function toolbox_private.invalidate_health_advisory_snoozes();

create function toolbox_private.get_health_advisory_snoozes(p_unit_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_now timestamptz:=clock_timestamp(); reading record; active_rows jsonb; history_rows jsonb;
begin
 if auth.uid() is null or not coalesce(toolbox_private.has_unit_admin_access(p_unit_id),false) then
  raise insufficient_privilege using message='Administrator access required';
 end if;
 select metrics,measured_at into reading from toolbox_private.provider_health_daily where provider='cloudflare' order by day desc limit 1;
 select coalesce(jsonb_agg(to_jsonb(s) order by s.expires_at),'[]'::jsonb) into active_rows
  from toolbox_private.health_advisory_snoozes s
  where s.unit_id=p_unit_id and s.provider='cloudflare' and s.revoked_at is null and s.snoozed_at<=v_now and s.expires_at>v_now
   and exists(select 1 from toolbox_private.snoozable_cloudflare_advisories(reading.metrics,reading.measured_at,v_now) a
    where a->>'incident_id'=s.incident_id and a->>'episode_id'=s.episode_id and a->>'impact'=s.impact);
 select coalesce(jsonb_agg(to_jsonb(h) order by h.occurred_at desc,h.id desc),'[]'::jsonb) into history_rows
 from (select l.id,l.action,l.occurred_at,l.details->>'actor_label' as actor_label,l.details->>'title' as title,l.details->>'expires_at' as expires_at
  from public.audit_logs l where l.unit_id=p_unit_id and l.action in ('system_health.advisory_snoozed','system_health.advisory_unsnoozed','system_health.advisory_invalidated')
  order by l.occurred_at desc,l.id desc limit 25) h;
 return jsonb_build_object('unit_id',p_unit_id,'server_time',v_now,'records',active_rows,'history',history_rows);
end;$$;
create function public.get_toolbox_health_advisory_snoozes(p_unit_id uuid)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select toolbox_private.get_health_advisory_snoozes(p_unit_id);
$$;

create function toolbox_private.save_health_advisory_snooze(p_unit_id uuid,p_provider text,p_incident_id text,p_episode_id text,
 p_action text,p_duration_minutes integer,p_custom_until timestamptz,p_expected_snoozed_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); actor_label text; v_now timestamptz; expiry timestamptz; reading record; advisory jsonb;
 previous_row toolbox_private.health_advisory_snoozes%rowtype; saved toolbox_private.health_advisory_snoozes%rowtype;
begin
 if actor is null or not coalesce(toolbox_private.has_unit_admin_access(p_unit_id),false) then
  raise insufficient_privilege using message='Administrator access required';
 end if;
 if p_provider is distinct from 'cloudflare' or p_incident_id is null or p_incident_id !~ '^[a-z0-9]{12}$'
  or p_episode_id is null or length(p_episode_id)>128 or p_action is null or p_action not in ('snooze','unsnooze') then
  raise invalid_parameter_value using message='Invalid advisory selection';
 end if;
 -- Serialize collector invalidation and changes by different administrators.
 -- Use the same unit lock as existing delegated-account management.
 perform pg_advisory_xact_lock(hashtextextended('basecamp-health-advisory:cloudflare',0));
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.has_unit_admin_access(p_unit_id),false) then
  raise insufficient_privilege using message='Administrator access required';
 end if;
 v_now:=clock_timestamp();
 select left(coalesce(nullif(btrim(m.display_name),''),'Administrator'),120) into actor_label
 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
 where ma.profile_id=actor and ma.unit_id=p_unit_id;
 actor_label:=coalesce(actor_label,'Administrator');
 select * into previous_row from toolbox_private.health_advisory_snoozes
  where unit_id=p_unit_id and provider=p_provider and incident_id=p_incident_id and episode_id=p_episode_id for update;
 if p_action='snooze' then
  if p_expected_snoozed_at is not null or (p_duration_minutes is null)=(p_custom_until is null) then
   raise invalid_parameter_value using message='Choose a single snooze duration';
  end if;
  if p_duration_minutes is not null then
   if p_duration_minutes not in (60,1440,10080,43200) then raise invalid_parameter_value using message='Invalid snooze duration'; end if;
   expiry:=v_now+p_duration_minutes*interval '1 minute';
  else expiry:=p_custom_until; end if;
  if expiry is null or not isfinite(expiry) or expiry<=v_now or expiry>v_now+interval '720 hours' then
   raise invalid_parameter_value using message='Expiration must be within the next 30 days';
  end if;
  select metrics,measured_at into reading from toolbox_private.provider_health_daily where provider='cloudflare' order by day desc limit 1;
  select a into advisory from toolbox_private.snoozable_cloudflare_advisories(reading.metrics,reading.measured_at,v_now) a
   where a->>'incident_id'=p_incident_id and a->>'episode_id'=p_episode_id;
  if advisory is null then raise invalid_parameter_value using message='Advisory is no longer eligible; refresh System Health'; end if;
  if previous_row.revoked_at is null and previous_row.expires_at>v_now then
   raise serialization_failure using message='Advisory already snoozed; refresh System Health';
  end if;
  insert into toolbox_private.health_advisory_snoozes(unit_id,provider,incident_id,episode_id,impact,title,snoozed_by,snoozed_by_label,snoozed_at,expires_at)
   values(p_unit_id,p_provider,p_incident_id,p_episode_id,advisory->>'impact',advisory->>'title',actor,actor_label,v_now,expiry)
   on conflict on constraint health_advisory_snoozes_pkey do update set impact=excluded.impact,title=excluded.title,snoozed_by=excluded.snoozed_by,
    snoozed_by_label=excluded.snoozed_by_label,snoozed_at=excluded.snoozed_at,expires_at=excluded.expires_at,revoked_at=null,revoked_by=null
   returning * into saved;
 else
  if p_duration_minutes is not null or p_custom_until is not null or p_expected_snoozed_at is null then
   raise invalid_parameter_value using message='Invalid unsnooze request';
  end if;
  if previous_row.snoozed_at is distinct from p_expected_snoozed_at or previous_row.revoked_at is not null or previous_row.expires_at<=v_now then
   raise serialization_failure using message='Advisory changed; refresh System Health';
  end if;
  update toolbox_private.health_advisory_snoozes set revoked_at=v_now,revoked_by=actor
   where unit_id=p_unit_id and provider=p_provider and incident_id=p_incident_id and episode_id=p_episode_id returning * into saved;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,occurred_at,details)
  values(p_unit_id,actor,case when p_action='snooze' then 'system_health.advisory_snoozed' else 'system_health.advisory_unsnoozed' end,
   'unit',p_unit_id,v_now,jsonb_build_object('provider',p_provider,'incident_id',p_incident_id,'episode_id',p_episode_id,
    'title',saved.title,'actor_label',actor_label,'expires_at',saved.expires_at));
 return jsonb_build_object('saved',true);
end;$$;
create function public.save_toolbox_health_advisory_snooze(p_unit_id uuid,p_provider text,p_incident_id text,p_episode_id text,
 p_action text,p_duration_minutes integer,p_custom_until timestamptz,p_expected_snoozed_at timestamptz)
returns jsonb language sql security invoker set search_path='' as $$
 select toolbox_private.save_health_advisory_snooze(p_unit_id,p_provider,p_incident_id,p_episode_id,p_action,p_duration_minutes,p_custom_until,p_expected_snoozed_at);
$$;
revoke all on function toolbox_private.get_health_advisory_snoozes(uuid),public.get_toolbox_health_advisory_snoozes(uuid),
 toolbox_private.save_health_advisory_snooze(uuid,text,text,text,text,integer,timestamptz,timestamptz),
 public.save_toolbox_health_advisory_snooze(uuid,text,text,text,text,integer,timestamptz,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_health_advisory_snoozes(uuid),public.get_toolbox_health_advisory_snoozes(uuid),
 toolbox_private.save_health_advisory_snooze(uuid,text,text,text,text,integer,timestamptz,timestamptz),
 public.save_toolbox_health_advisory_snooze(uuid,text,text,text,text,integer,timestamptz,timestamptz) to authenticated;
