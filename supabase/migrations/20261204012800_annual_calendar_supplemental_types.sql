-- 128: Source-owner event classification, independent of feed contents.
begin;
create table toolbox_private.supplemental_calendar_event_types(
 source_id uuid not null references toolbox_private.supplemental_calendar_sync(source_id) on delete cascade,
 event_key text not null check(event_key ~ '^google:[a-f0-9]{64}$'),
 event_type text not null check(event_type in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other')),
 last_starts_at timestamptz not null,
 last_ends_at timestamptz not null check(last_ends_at>=last_starts_at),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(source_id,event_key)
);
alter table toolbox_private.supplemental_calendar_event_types enable row level security;
revoke all on toolbox_private.supplemental_calendar_event_types from public,anon,authenticated,service_role;

-- Join only events already authorized by the retained-year read. The viewer
-- receives no independent list of override keys, names, or source ownership.
create function public.get_toolbox_supplemental_calendar_classified_year(p_unit_id uuid,p_year integer,p_public_only boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rows jsonb; result jsonb;
begin
 rows:=public.get_toolbox_supplemental_calendar_retained_year(p_unit_id,p_year,p_public_only);
 select coalesce(jsonb_agg((r.item-'events')||jsonb_build_object('events',c.items,'can_manage_types',
  coalesce((r.item->>'can_manage')::boolean,false) and not p_public_only) order by r.ord),'[]'::jsonb)
 into result from jsonb_array_elements(rows) with ordinality r(item,ord)
 cross join lateral (
  select coalesce(jsonb_agg(case when o.event_type is null then e.item
   else e.item||jsonb_build_object('override_type',o.event_type) end order by e.ord),'[]'::jsonb) items
  from jsonb_array_elements(r.item->'events') with ordinality e(item,ord)
  left join toolbox_private.supplemental_calendar_event_types o
  on o.source_id=(r.item->>'id')::uuid and o.event_key='google:'||split_part(e.item->>'event_key',':',3)
 ) c;
 return result;
end;$$;

create function public.save_toolbox_supplemental_calendar_event_type(p_unit_id uuid,p_expected_actor uuid,p_source_id uuid,p_year integer,p_event_key text,p_event_type text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rows jsonb; item jsonb; k text;
begin
 if p_expected_actor is null or p_expected_actor is distinct from auth.uid()
 or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or p_expected_actor is distinct from auth.uid() or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source_id is null or p_event_key is null or p_event_key !~ ('^supplemental:'||p_source_id::text||':[a-f0-9]{64}$')
 or (p_event_type is not null and p_event_type not in ('meeting','noMeeting','holiday','school','leadership','council','district','outing','fundraising','other'))
 then raise exception 'Invalid event classification';end if;
 if not exists(select 1 from toolbox_private.supplemental_calendar_sources s
  where s.unit_id=p_unit_id and s.id=p_source_id and s.owner_profile_id=auth.uid() and s.enabled
  and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility))
 then raise exception 'Calendar event unavailable';end if;
 rows:=public.get_toolbox_supplemental_calendar_retained_year(p_unit_id,p_year,false);
 select e into item from jsonb_array_elements(rows) r cross join lateral jsonb_array_elements(r->'events') e
 where r->>'id'=p_source_id::text and e->>'event_key'=p_event_key limit 1;
 if item is null then raise exception 'Calendar event unavailable';end if;
 k:='google:'||split_part(p_event_key,':',3);
 if p_event_type is null then
  delete from toolbox_private.supplemental_calendar_event_types where source_id=p_source_id and event_key=k;
 else
  insert into toolbox_private.supplemental_calendar_event_types(source_id,event_key,event_type,last_starts_at,last_ends_at)
  values(p_source_id,k,p_event_type,(item->>'starts_at')::timestamptz,(item->>'ends_at')::timestamptz)
  on conflict(source_id,event_key) do update set event_type=excluded.event_type,last_starts_at=excluded.last_starts_at,
   last_ends_at=excluded.last_ends_at,updated_at=clock_timestamp();
 end if;
 -- Private calendar edits are intentionally not written to shared activity logs.
 return jsonb_build_object('event_key',p_event_key,'override_type',p_event_type);
end;$$;

create function toolbox_private.refresh_supplemental_event_types()
returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid; cutoff timestamptz;
begin
 if new.events is null or new.refreshed_at is null then return new;end if;
 select unit_id into strict u from toolbox_private.supplemental_calendar_sources where id=new.source_id;
 cutoff:=make_date(toolbox_private.annual_scouting_year(new.refreshed_at)-toolbox_private.annual_retention_years(u),8,1)::timestamp at time zone 'America/New_York';
 update toolbox_private.supplemental_calendar_event_types o set last_starts_at=(e->>'starts_at')::timestamptz,last_ends_at=(e->>'ends_at')::timestamptz
 from jsonb_array_elements(new.events) e where o.source_id=new.source_id and o.event_key=e->>'event_key';
 delete from toolbox_private.supplemental_calendar_event_types o where o.source_id=new.source_id
 and greatest(o.last_starts_at,o.last_ends_at-interval '1 microsecond')<cutoff;
 return new;
end;$$;
create trigger supplemental_calendar_refresh_event_types after update of events,window_start,window_end on toolbox_private.supplemental_calendar_sync
 for each row execute function toolbox_private.refresh_supplemental_event_types();

-- Sharing changes discard old classifications just as they discard archives.
-- URL replacement and source removal cascade via the sync row.
create function toolbox_private.clear_supplemental_event_types_on_sharing()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.visibility is distinct from new.visibility then
  delete from toolbox_private.supplemental_calendar_event_types where source_id=new.id;
 end if;
 return new;
end;$$;
create trigger supplemental_calendar_clear_shared_types after update of visibility on toolbox_private.supplemental_calendar_sources
 for each row execute function toolbox_private.clear_supplemental_event_types_on_sharing();

create function toolbox_private.prune_supplemental_types_on_retention()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from toolbox_private.supplemental_calendar_event_types o using toolbox_private.supplemental_calendar_sources s
 where s.id=o.source_id and s.unit_id=new.unit_id
 and greatest(o.last_starts_at,o.last_ends_at-interval '1 microsecond')<
 (make_date(toolbox_private.annual_scouting_year(clock_timestamp())-new.completed_years,8,1)::timestamp at time zone 'America/New_York');
 return new;
end;$$;
create trigger annual_calendar_retention_prune_supplemental_types after insert or update on toolbox_private.annual_calendar_retention
 for each row execute function toolbox_private.prune_supplemental_types_on_retention();

revoke all on function public.get_toolbox_supplemental_calendar_classified_year(uuid,integer,boolean),public.save_toolbox_supplemental_calendar_event_type(uuid,uuid,uuid,integer,text,text),toolbox_private.refresh_supplemental_event_types(),toolbox_private.clear_supplemental_event_types_on_sharing(),toolbox_private.prune_supplemental_types_on_retention() from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_supplemental_calendar_classified_year(uuid,integer,boolean),public.save_toolbox_supplemental_calendar_event_type(uuid,uuid,uuid,integer,text,text) to authenticated;
commit;
