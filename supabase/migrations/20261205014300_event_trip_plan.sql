-- Record unambiguous legacy date-and-title links without altering saved plans.
create table toolbox_private.trip_legacy_event_links(
  trip_id uuid primary key references toolbox_private.trip_plans(id) on delete cascade,
  legacy_reference text not null,
  event_key text not null
);
alter table toolbox_private.trip_legacy_event_links enable row level security;
revoke all on toolbox_private.trip_legacy_event_links from public,anon,authenticated,service_role;

with band_refs as (
  select b.unit_id,left((e->>'starts_at')||'|'||(e->>'title'),500) as legacy_reference,
    'band:'||nullif(e->>'event_url','') as event_key
  from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e
), unique_refs as (
  select unit_id,legacy_reference,min(event_key) as event_key from band_refs
  group by unit_id,legacy_reference having count(distinct event_key)=1 and count(event_key)=count(*)
)
insert into toolbox_private.trip_legacy_event_links(trip_id,legacy_reference,event_key)
select p.id,r.legacy_reference,r.event_key from toolbox_private.trip_plans p
join unique_refs r on r.unit_id=p.unit_id and r.legacy_reference=p.general->>'band_event';

-- Use the same calendar and Trip Planner access checks as their normal routes.
create function public.get_toolbox_event_trip_plan(
  p_unit_id uuid,p_event_key text,p_include_plan boolean default false,p_annual_year integer default null
)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  source text:=split_part(p_event_key,':',1);
  event_keys text[];
  annual_snapshot jsonb;
  trip_id uuid;
begin
  if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
    or not coalesce(toolbox_private.trip_access(p_unit_id),false)
    or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,source),false)
  then return null; end if;

  select array(select k from unnest(g.keys) k
    where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(k,':',1)))
  into event_keys from toolbox_private.rsvp_groups(p_unit_id) g where g.event_key=p_event_key;
  if event_keys is null and p_annual_year is not null and source in ('scoutbook','google') then
    annual_snapshot:=public.get_toolbox_annual_calendar_year(p_unit_id,source,p_annual_year);
    if exists(select 1 from jsonb_array_elements(annual_snapshot->'events') e where e->>'event_key'=p_event_key)
    then event_keys:=array[p_event_key]; end if;
  end if;
  if event_keys is null then return null; end if;

  select p.id into trip_id
  from toolbox_private.trip_plans p where p.unit_id=p_unit_id
    and (p.general->>'band_event'=any(event_keys)
      or ('band:'||(p.general->>'band_event'))=any(event_keys)
      or exists(select 1 from toolbox_private.trip_legacy_event_links legacy
        where legacy.trip_id=p.id and legacy.legacy_reference=p.general->>'band_event'
          and legacy.event_key=any(event_keys)))
  order by p.updated_at desc,p.id limit 1;
  if trip_id is null then return null; end if;
  if p_include_plan is true then return public.get_toolbox_trip_plan(p_unit_id,trip_id); end if;
  return jsonb_build_object('linked',true);
end;
$$;
revoke all on function public.get_toolbox_event_trip_plan(uuid,text,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_event_trip_plan(uuid,text,boolean,integer) to authenticated;
