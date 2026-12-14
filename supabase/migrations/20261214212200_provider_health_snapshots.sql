-- Bounded, project-wide provider aggregates. No member data or provider credentials.
create table toolbox_private.provider_health_daily(
 provider text not null check(provider in ('github','cloudflare','brevo','supabase')),
 day date not null,
 measured_at timestamptz not null,
 metrics jsonb not null check(jsonb_typeof(metrics)='object' and octet_length(metrics::text)<=8192),
 primary key(provider,day),
 check(day=(measured_at at time zone 'UTC')::date),
 check(metrics->>'day'=day::text)
);
alter table toolbox_private.provider_health_daily enable row level security;
revoke all on toolbox_private.provider_health_daily from public,anon,authenticated,service_role;

-- Same active, verified, unit-scoped administrator boundary as capacity health.
create function toolbox_private.get_provider_health(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare gh jsonb; cf jsonb; mail jsonb; sb jsonb;
begin
 if auth.uid() is null or not toolbox_private.has_unit_admin_access(p_unit_id) then
  raise insufficient_privilege using message='Administrator access required';
 end if;
 select coalesce(jsonb_agg(metrics order by day),'[]'::jsonb) into gh
  from (select day,metrics from toolbox_private.provider_health_daily
        where provider='github' order by day desc limit 400) r;
 select metrics into cf from toolbox_private.provider_health_daily where provider='cloudflare' order by day desc limit 1;
 select metrics into mail from toolbox_private.provider_health_daily where provider='brevo' order by day desc limit 1;
 select metrics into sb from toolbox_private.provider_health_daily where provider='supabase' order by day desc limit 1;
 return jsonb_build_object('github',jsonb_build_object('version',1,'history',gh),
  'cloudflare',cf,'brevo',mail,'supabase',sb);
end;$$;

create function public.get_toolbox_provider_health(p_unit_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select toolbox_private.get_provider_health(p_unit_id);
$$;
revoke all on function toolbox_private.get_provider_health(uuid),public.get_toolbox_provider_health(uuid)
 from public,anon,authenticated,service_role;
grant execute on function toolbox_private.get_provider_health(uuid),public.get_toolbox_provider_health(uuid) to authenticated;
