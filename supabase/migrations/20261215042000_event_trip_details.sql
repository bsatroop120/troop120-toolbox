-- Event-linked Trip Details. Existing Trip Planner records are retained during rollout.
create table toolbox_private.trip_details (
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 overrides jsonb not null default '{}'::jsonb
   check (jsonb_typeof(overrides)='object' and octet_length(overrides::text)<=65000),
 version integer not null default 1 check (version>0),
 unique (unit_id,id)
);
create table toolbox_private.trip_details_aliases (
 unit_id uuid not null,
 event_key text not null check (char_length(event_key) between 1 and 2000),
 trip_id uuid not null,
 primary key (unit_id,event_key),
 foreign key (unit_id,trip_id) references toolbox_private.trip_details(unit_id,id) on delete cascade
);
alter table toolbox_private.trip_details enable row level security;
alter table toolbox_private.trip_details_aliases enable row level security;
revoke all on toolbox_private.trip_details, toolbox_private.trip_details_aliases from public,anon,authenticated,service_role;

create function toolbox_private.trip_details_catalog(p_unit_id uuid)
returns table(event_key text,source text,title text,starts_at timestamptz,ends_at timestamptz,signature jsonb)
language sql stable security definer set search_path='' as $$
 with raw as (
  select 'band'::text as src,e from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id
  union all select 'google',e from public.toolbox_google_calendar_events g cross join lateral jsonb_array_elements(g.events) e where g.unit_id=p_unit_id and g.enabled
  union all select 'scoutbook',e from public.toolbox_scoutbook_calendar_events s cross join lateral jsonb_array_elements(s.events) e where s.unit_id=p_unit_id and s.enabled
 ), parsed as (
  select case when src='band' then 'band:'||coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title')) else e->>'event_key' end as k,
   src,e->>'title' as t,(e->>'starts_at')::timestamptz as st,(e->>'ends_at')::timestamptz as en,coalesce((e->>'all_day')::boolean,false) as ad
  from raw where lower(coalesce(e->>'status','')) not in ('cancelled','canceled')
  and coalesce(e->>'cancelled','false')<>'true' and coalesce(e->>'canceled','false')<>'true' and jsonb_typeof(e->'title')='string' and jsonb_typeof(e->'starts_at')='string' and jsonb_typeof(e->'ends_at')='string'
 ), valid as (
  select distinct k,src,t,st,en,ad from parsed where char_length(k) between 1 and 2000 and en>=st
   and (src='band' or k~('^'||src||':[a-f0-9]{64}$'))
 ), unique_keys as (select k from valid group by k having count(*)=1)
 select v.k,v.src,v.t,v.st,v.en,jsonb_build_array(lower(btrim(regexp_replace(v.t,'[[:space:]]+',' ','g'))),extract(epoch from v.st),extract(epoch from v.en),v.ad)
 from valid v join unique_keys u on u.k=v.k;
$$;
-- Only exact matches across different sources, and never ambiguous same-source duplicates.
create function toolbox_private.trip_details_groups(p_unit_id uuid)
returns table(event_key text,title text,starts_at timestamptz,ends_at timestamptz,keys text[])
language sql stable security definer set search_path='' as $$
 with c as materialized (select * from toolbox_private.trip_details_catalog(p_unit_id)),
 g as (select signature,array_agg(event_key order by event_key) as ks,count(*)=count(distinct source) as unambiguous from c group by signature)
 select c.event_key,c.title,c.starts_at,c.ends_at,case when g.unambiguous then g.ks else array[c.event_key] end
 from c join g on g.signature=c.signature;
$$;

create table toolbox_private.trip_details_archive (
 unit_id uuid not null,
 trip_id uuid not null,
 completed_at timestamptz not null,
 captured_at timestamptz not null default clock_timestamp(),
 layout jsonb not null,
 document_values jsonb not null,
 correction_version integer not null default 0,
 corrections jsonb not null default '{}'::jsonb,
 primary key (unit_id,trip_id),
 foreign key (unit_id,trip_id) references toolbox_private.trip_details(unit_id,id) on delete restrict
);
alter table toolbox_private.trip_details_archive enable row level security;
revoke all on toolbox_private.trip_details_archive from public,anon,authenticated,service_role;
create function toolbox_private.resolve_trip_details(p_unit_id uuid,p_event_key text,p_background boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 event_row record;
 ids uuid[];
 trip toolbox_private.trip_details%rowtype;
 automatic jsonb;
 attendance jsonb;
 destination text;
 can_edit boolean;
 shared_overrides jsonb;
 selection text;
 selected jsonb;
 directory jsonb;
 through_date date;
 settings jsonb;
begin
 if not p_background and not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 if not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false) then return null; end if;
 select * into event_row from toolbox_private.trip_details_groups(p_unit_id) where event_key=p_event_key;
 if not found then return null; end if;
 select array_agg(distinct trip_id) into ids from toolbox_private.trip_details_aliases
 where unit_id=p_unit_id and event_key=any(event_row.keys);
 if cardinality(ids)>1 then raise exception 'Conflicting Trip Details records'; end if;
 select * into trip from toolbox_private.trip_details where unit_id=p_unit_id and id=ids[1];
 can_edit:=not p_background and coalesce(toolbox_private.event_position_staff(p_unit_id,2),false);
 if trip.id is null then return jsonb_build_object('can_create',can_edit and event_row.ends_at>now()); end if;

 with source_events as (
  select e, 'band:'||coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title')) as key
  from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id
  union all
  select e,e->>'event_key' from public.toolbox_google_calendar_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id and b.enabled
  union all
  select e,e->>'event_key' from public.toolbox_scoutbook_calendar_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id and b.enabled
 )
 select nullif(btrim(e->>'location'),'') into destination from source_events
 where key=any(event_row.keys) and nullif(btrim(e->>'location'),'') is not null
 and toolbox_private.rsvp_setup_visible(p_unit_id,split_part(key,':',1))
 order by key limit 1;

 select array_agg(distinct event_id) into ids from toolbox_private.rsvp_aliases
 where unit_id=p_unit_id and event_key=any(event_row.keys);
 if cardinality(ids)>1 then raise exception 'Conflicting RSVP histories'; end if;
 select jsonb_build_object(
  'scouts',coalesce(jsonb_agg(jsonb_build_object('name',m.display_name) order by lower(m.display_name),m.id) filter(where m.member_type='youth'),'[]'::jsonb),
  'adults',coalesce(jsonb_agg(jsonb_build_object('name',m.display_name) order by lower(m.display_name),m.id) filter(where m.member_type='adult'),'[]'::jsonb),
  'scout_count',count(*) filter(where m.member_type='youth'),
  'adult_count',count(*) filter(where m.member_type='adult'),
  'attendee_count',count(*)
 ) into attendance
 from toolbox_private.rsvp_responses r
 join public.members m on m.unit_id=r.unit_id and m.id=r.member_id
 where r.unit_id=p_unit_id and r.event_id=ids[1] and r.status='going' and m.active
 and m.member_type in ('adult','youth') and not toolbox_private.is_system_member(m.unit_id,m.id);
 through_date:=coalesce(event_row.ends_at,event_row.starts_at)::date;
 select coalesce(jsonb_agg(toolbox_private.trip_adult_projection(p_unit_id,m.id,through_date) order by lower(m.display_name),m.id),'[]')
 into selected from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id
 where r.unit_id=p_unit_id and r.event_id=ids[1] and r.status='going' and m.active
 and m.member_type='adult' and not toolbox_private.is_system_member(m.unit_id,m.id);
 attendance:=jsonb_set(attendance,'{adults}',selected);
 shared_overrides:=trip.overrides-'coordinator'-'emergency_contact'-'drivers';
 foreach selection in array array['coordinator','emergency_contact'] loop
  if trip.overrides ? selection then
   selected:=trip.overrides->selection;
   if selected ? 'id' then
    selected:=toolbox_private.trip_adult_projection(p_unit_id,(selected->>'id')::uuid,through_date);
   end if;
   shared_overrides:=jsonb_set(shared_overrides,array[selection],coalesce(selected,'null'));
  end if;
 end loop;
 if trip.overrides ? 'drivers' then
  select coalesce(jsonb_agg(projected.person order by chosen.position),'[]') into selected
  from jsonb_array_elements_text(trip.overrides->'drivers') with ordinality chosen(member_id,position)
  cross join lateral (select toolbox_private.trip_adult_projection(p_unit_id,chosen.member_id::uuid,through_date) as person) projected
  where projected.person ? 'passenger_capacity';
  shared_overrides:=jsonb_set(shared_overrides,'{drivers}',selected);
 end if;
 if can_edit then
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.display_name,
   'passenger_capacity',case when d.driver_eligible then d.passenger_capacity end)) order by lower(m.display_name),m.id),'[]')
  into directory from public.members m left join toolbox_private.adult_trip_details d on d.unit_id=m.unit_id and d.member_id=m.id
  where m.unit_id=p_unit_id and m.active and m.member_type='adult' and not toolbox_private.is_system_member(m.unit_id,m.id);
 end if;
 if p_background then
  select jsonb_build_object('layout',coalesce(t.layout,toolbox_private.default_trip_details_layout()),
   'travel_defaults',coalesce(t.travel_defaults,'{}')) into settings
  from public.units u left join toolbox_private.trip_details_settings t on t.unit_id=u.id where u.id=p_unit_id;
 else
  settings:=public.get_toolbox_trip_details_settings(p_unit_id);
 end if;
 automatic:=(settings->'travel_defaults')||attendance||jsonb_build_object(
  'title',event_row.title,'starts_at',event_row.starts_at,'ends_at',event_row.ends_at,'location',destination);
 can_edit:=can_edit and event_row.ends_at>now();
 return jsonb_build_object('id',trip.id,'version',trip.version,'overrides',shared_overrides,'automatic',automatic,'settings',settings,
  'directory',directory,'selections',case when can_edit then trip.overrides-coalesce((select array_agg(k) from jsonb_object_keys(trip.overrides) k where k not in ('coordinator','emergency_contact','drivers')),array[]::text[]) end,
  'archive_pending',event_row.ends_at<=now(),'can_edit',can_edit,'can_delete',can_edit and coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'events'),false));
end;
$$;



-- Capture titles and their access identifiers. The archive projection applies
-- the original role/patrol gates before returning any of these titles.
create function toolbox_private.capture_trip_references(p_unit_id uuid,p_key text)
returns jsonb language sql stable security definer set search_path='' as $$
 with keys as (select g.keys from toolbox_private.trip_details_groups(p_unit_id) g where g.event_key=p_key),
 information as (
  select distinct a.information_id from keys k
  join toolbox_private.event_information_aliases a on a.unit_id=p_unit_id and a.event_key=any(k.keys)
 ), packing as (
  select jsonb_build_object('title',p.title,'roles',p.visible_roles,'section_roles',p.section_roles) as item
  from toolbox_private.resource_event_packing_lists p join information i on i.information_id=p.information_id
  where p.unit_id=p_unit_id
  union all
  select jsonb_build_object('title',coalesce(l.display_title,l.title),'imported',true)
  from toolbox_private.event_information r join information i on i.information_id=r.id
  join public.toolbox_packing_lists l on l.unit_id=r.unit_id and l.id=r.packing_list_id
  where r.unit_id=p_unit_id
 ), meals as (
  select jsonb_build_object('title',m.patrol_name,'patrol_id',m.patrol_id) as item
  from public.toolbox_meal_plans m where m.unit_id=p_unit_id and exists(
   select 1 from keys k cross join lateral unnest(k.keys) as v(key)
   where m.event_key=case when v.key like 'band:%' then substr(v.key,6) else v.key end)
 )
 select jsonb_strip_nulls(jsonb_build_object(
  'packing_list',(select jsonb_agg(item order by item->>'title') from packing),
  'meal_plan',(select jsonb_agg(item order by item->>'title') from meals)
 ))
$$;

create function toolbox_private.visible_trip_archive_values(p_unit_id uuid,p_values jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select (p_values-'packing_list'-'meal_plan')||jsonb_strip_nulls(jsonb_build_object(
 'packing_list',(select jsonb_agg(p->'title') from jsonb_array_elements(p_values->'packing_list') p
  where case when p->'imported'='true' then toolbox_private.can_read_album_archive(p_unit_id)
   else toolbox_private.resource_audience_matches(p_unit_id,array(select jsonb_array_elements_text(p->'roles')))
    and toolbox_private.resource_audience_matches(p_unit_id,array(select jsonb_array_elements_text(p->'section_roles'))) end),
 'meal_plan',(select jsonb_agg(m->'title') from jsonb_array_elements(p_values->'meal_plan') m
  where toolbox_private.can_read_meal_patrol(p_unit_id,(m->>'patrol_id')::uuid))
 ))
$$;


create function toolbox_private.archive_trip_details()
returns integer language plpgsql security definer set search_path='' as $$
declare row record; g record; data jsonb; count_inserted integer:=0;
begin
 for row in
  select t.id,t.unit_id from toolbox_private.trip_details t
  where not exists(select 1 from toolbox_private.trip_details_archive h where h.unit_id=t.unit_id and h.trip_id=t.id)
  order by t.unit_id,t.id
 loop
  perform 1 from public.units where id=row.unit_id for no key update;
  -- Conflicting source dates require review. Only archive when the latest
  -- known occurrence has ended and none of its aliases indicate a reschedule.
  select min(c.event_key) as key,min(c.ends_at) as first_end,max(c.ends_at) as last_end
  into g from toolbox_private.trip_details_catalog(row.unit_id) c
  join toolbox_private.trip_details_aliases a on a.unit_id=row.unit_id and a.event_key=c.event_key
  where a.trip_id=row.id and toolbox_private.rsvp_setup_visible(row.unit_id,split_part(c.event_key,':',1));
  if g.key is null or g.first_end<>g.last_end or g.last_end>clock_timestamp() then continue; end if;
  begin
   data:=toolbox_private.resolve_trip_details(row.unit_id,g.key,true);
   if data->>'id' is distinct from row.id::text then continue; end if;
   insert into toolbox_private.trip_details_archive(unit_id,trip_id,completed_at,layout,document_values)
   values(row.unit_id,row.id,g.last_end,data#>'{settings,layout}',(data->'automatic')||(data->'overrides')||toolbox_private.capture_trip_references(row.unit_id,g.key))
   on conflict do nothing;
   if found then count_inserted:=count_inserted+1; end if;
  exception when others then
   raise warning 'Trip Details archive skipped trip % (%).',row.id,sqlstate;
  end;
 end loop;
 return count_inserted;
end
$$;

create function public.get_toolbox_trip_details(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare history toolbox_private.trip_details_archive%rowtype;
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 if not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false) then return null; end if;
 select h.* into history from toolbox_private.trip_details_archive h
 join toolbox_private.trip_details_aliases a on a.unit_id=h.unit_id and a.trip_id=h.trip_id
 where a.unit_id=p_unit_id and a.event_key=p_event_key;
 if found then
  return jsonb_build_object('id',history.trip_id,'archived',true,'can_edit',false,'can_delete',false,
   'settings',jsonb_build_object('layout',history.layout),'captured_at',history.captured_at,'completed_at',history.completed_at,'automatic',toolbox_private.visible_trip_archive_values(p_unit_id,history.document_values)||history.corrections,'overrides','{}'::jsonb);
 end if;
 return toolbox_private.resolve_trip_details(p_unit_id,p_event_key,false);
end
$$;

create function public.list_toolbox_trip_details_archive(p_unit_id uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false) then
  raise exception 'Troop membership required' using errcode='42501';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('id',h.trip_id,'completed_at',h.completed_at,'captured_at',h.captured_at,
   'layout',h.layout,'values',toolbox_private.visible_trip_archive_values(p_unit_id,h.document_values)||h.corrections,'correction_version',h.correction_version,
   'can_correct',toolbox_private.can_manage_unit_permission(p_unit_id,'events')) order by h.completed_at desc,h.trip_id desc)
  from (select h.* from toolbox_private.trip_details_archive h where h.unit_id=p_unit_id
   and exists(select 1 from toolbox_private.trip_details_aliases a where a.unit_id=h.unit_id and a.trip_id=h.trip_id
    and toolbox_private.rsvp_setup_visible(h.unit_id,split_part(a.event_key,':',1)))
   and (p_before is null or (h.completed_at,h.trip_id)<(p_before,p_before_id))
   order by h.completed_at desc,h.trip_id desc limit 100) h
 ),'[]');
end
$$;

create function public.correct_toolbox_trip_details_archive(p_unit_id uuid,p_trip_id uuid,p_expected_version integer,p_field text,p_value text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare h toolbox_private.trip_details_archive%rowtype;
begin
 if not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
  or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'events'),false) then
  raise exception 'Event management access required' using errcode='42501';
 end if;
 select * into h from toolbox_private.trip_details_archive where unit_id=p_unit_id and trip_id=p_trip_id for update;
 if not found or h.correction_version is distinct from p_expected_version then
  raise exception 'Archived Trip Details changed. Refresh before correcting.' using errcode='40001';
 end if;
 if p_value is null or char_length(p_value)>6000 or p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000
  or not exists(select 1 from jsonb_array_elements(h.layout->'sections') s,
   lateral jsonb_array_elements(s->'fields') f where f->>'id'=p_field and f->>'type' in ('text','textarea','datetime','link')) then
  raise exception 'Enter a valid correction and reason';
 end if;
 update toolbox_private.trip_details_archive
 set corrections=jsonb_set(corrections,array[p_field],to_jsonb(p_value)),correction_version=correction_version+1
 where unit_id=p_unit_id and trip_id=p_trip_id;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'trip_details.archive_corrected','trip_details',p_trip_id,
  jsonb_build_object('field',p_field,'previous',(h.document_values||h.corrections)->p_field,'value',p_value,'reason',btrim(p_reason)));
end
$$;

revoke all on function toolbox_private.trip_details_catalog(uuid),toolbox_private.trip_details_groups(uuid),
 toolbox_private.resolve_trip_details(uuid,text,boolean),toolbox_private.archive_trip_details(),
 toolbox_private.capture_trip_references(uuid,text),toolbox_private.visible_trip_archive_values(uuid,jsonb),
 public.list_toolbox_trip_details_archive(uuid,timestamptz,uuid),
 public.correct_toolbox_trip_details_archive(uuid,uuid,integer,text,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_trip_details_archive(uuid,timestamptz,uuid),
 public.correct_toolbox_trip_details_archive(uuid,uuid,integer,text,text,text) to authenticated;


create function public.write_toolbox_trip_details(
 p_unit_id uuid,p_event_key text,p_operation text,p_expected_version integer,p_changes jsonb
)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 state jsonb;
 trip_id uuid;
 event_keys text[];
 next_overrides jsonb;
 change jsonb;
 field text;
 selected jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false),false)
  or not coalesce(toolbox_private.event_position_staff(p_unit_id,2),false) then
  raise exception 'Event editing access required' using errcode='42501';
 end if;
 state:=public.get_toolbox_trip_details(p_unit_id,p_event_key);
 if state is null then raise exception 'Calendar event unavailable'; end if;
 trip_id:=(state->>'id')::uuid;
 if state->>'archived'='true' or (trip_id is null and state->>'can_create' is distinct from 'true')
  or (trip_id is not null and state->>'can_edit' is distinct from 'true') then
  raise exception 'This trip is closed for editing' using errcode='42501';
 end if;
 if p_operation='create' then
  if trip_id is not null then return state; end if;
  select keys into strict event_keys from toolbox_private.trip_details_groups(p_unit_id) where event_key=p_event_key;
  insert into toolbox_private.trip_details(unit_id) values(p_unit_id) returning id into trip_id;
  insert into toolbox_private.trip_details_aliases(unit_id,event_key,trip_id)
  select p_unit_id,key,trip_id from unnest(event_keys) as k(key);
 elsif p_operation in ('save','delete') then
  if trip_id is null or (state->>'version')::integer is distinct from p_expected_version then
   raise exception 'Trip Details changed. Reload before saving.' using errcode='40001';
  end if;
  if p_operation='delete' then
   if not coalesce((state->>'can_delete')::boolean,false) then raise exception 'Event management access required' using errcode='42501'; end if;
   delete from toolbox_private.trip_details where unit_id=p_unit_id and id=trip_id;
  else
   if p_changes is null or jsonb_typeof(p_changes)<>'array' or octet_length(p_changes::text)>65000 then
    raise exception 'Invalid Trip Details changes';
   end if;
   select overrides into next_overrides from toolbox_private.trip_details where unit_id=p_unit_id and id=trip_id;
   for change in select value from jsonb_array_elements(p_changes) loop
    field:=change->>'field';
    if field is null or (field not in ('title','starts_at','ends_at','location','location_url','departure_location',
      'departure_time','pickup_location','pickup_time','medical_facility','medical_phone','medical_address','medical_url','weather','notes','coordinator','emergency_contact','drivers')
      and not (field like 'custom-%' and exists(select 1 from jsonb_array_elements(state#>'{settings,layout,sections}') s,
       lateral jsonb_array_elements(s->'fields') f where f->>'id'=field)))
      or jsonb_typeof(change->'reset') is distinct from 'boolean' then raise exception 'Invalid Trip Details field'; end if;
    if (change->>'reset')::boolean then
     next_overrides:=next_overrides-field;
    elsif field in ('coordinator','emergency_contact','drivers') then
     selected:=change->'value';
     if field='drivers' and jsonb_typeof(selected)='array' then
      if jsonb_array_length(selected)>50 or exists(
       select 1 from jsonb_array_elements_text(selected) x
       where not exists(select 1 from jsonb_array_elements(state->'directory') d where d->>'id'=x and d ? 'passenger_capacity')
      ) or (select count(distinct x) from jsonb_array_elements_text(selected) x)<>jsonb_array_length(selected)
      then raise exception 'Select eligible drivers from this troop'; end if;
     elsif field<>'drivers' and jsonb_typeof(selected)='object' and selected ? 'id' then
      if not exists(select 1 from jsonb_array_elements(state->'directory') d where d->>'id'=selected->>'id')
      then raise exception 'Select an adult from this troop'; end if;
      selected:=jsonb_build_object('id',selected->'id');
     elsif field<>'drivers' and selected='null'::jsonb then
      null;
     elsif field<>'drivers' and jsonb_typeof(selected)='object' and jsonb_typeof(selected->'name')='string'
       and char_length(btrim(selected->>'name')) between 1 and 120
       and (not selected ? 'phone' or (jsonb_typeof(selected->'phone')='string' and char_length(selected->>'phone')<=80)) then
      selected:=jsonb_strip_nulls(jsonb_build_object('name',btrim(selected->>'name'),
       'phone',case when selected->'share_phone'='true' then nullif(btrim(selected->>'phone'),'') end));
     else raise exception 'Invalid Trip Details selection';
     end if;
     next_overrides:=jsonb_set(next_overrides,array[field],selected);
    elsif jsonb_typeof(change->'value')='string' and char_length(change->>'value')<=6000 then
     next_overrides:=jsonb_set(next_overrides,array[field],change->'value');
    else raise exception 'Invalid Trip Details value';
    end if;
   end loop;
   update toolbox_private.trip_details set overrides=next_overrides,version=version+1 where unit_id=p_unit_id and id=trip_id;
  end if;
 else raise exception 'Invalid Trip Details operation';
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'trip_details.'||p_operation,'trip_details',trip_id);
 return public.get_toolbox_trip_details(p_unit_id,p_event_key);
end;
$$;

revoke all on function public.get_toolbox_trip_details(uuid,text),public.write_toolbox_trip_details(uuid,text,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_trip_details(uuid,text),public.write_toolbox_trip_details(uuid,text,text,integer,jsonb) to authenticated;

-- Use the project's existing PostgreSQL scheduler. Reference databases without
-- pg_cron run the same capture routine directly in the transactional test.
create function toolbox_private.install_trip_details_archive_cron()
returns bigint language plpgsql security invoker set search_path='' as $$
declare job_id bigint;
 job_command text:=$cmd$select toolbox_private.archive_trip_details(); delete from cron.job_run_details where jobid=(select jobid from cron.job where jobname='basecamp-trip-details-archive') and end_time<now()-interval '7 days';$cmd$;
begin
 if current_user<>'postgres' or current_setting('cron.database_name',true) is distinct from current_database() then
  raise exception 'Trip Details archive requires the hosted scheduler';
 end if;
 if exists(select 1 from cron.job where jobname='basecamp-trip-details-archive' and (username<>current_user or command<>job_command)) then
  raise exception 'Conflicting Trip Details archive scheduler';
 end if;
 select cron.schedule('basecamp-trip-details-archive','* * * * *',job_command) into job_id;
 if not exists(select 1 from cron.job where jobid=job_id and active and database=current_database()
  and username=current_user and schedule='* * * * *' and command=job_command) then
  raise exception 'Trip Details archive scheduler verification failed';
 end if;
 return job_id;
end
$$;
revoke all on function toolbox_private.install_trip_details_archive_cron() from public,anon,authenticated,service_role;
do $$
begin
 if exists(select 1 from pg_extension where extname='pg_cron') then
  perform toolbox_private.install_trip_details_archive_cron();
 end if;
end
$$;
