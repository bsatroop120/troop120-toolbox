-- 126: Lazy automatic refresh and conservative rollover archive.
begin;
-- Automatic requests select at most one due, authorized source. No source IDs
-- or credentials are ever returned to the initiating member by the Edge API.
create function public.claim_toolbox_supplemental_calendar_auto(p_unit_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.supplemental_calendar_sources%rowtype; r jsonb; t timestamptz; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,false) then return jsonb_build_object('status','denied');end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,false) then return jsonb_build_object('status','denied');end if;
 t:=clock_timestamp();
 staff:=exists(select 1 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
 join public.user_roles ur on ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id
 where ma.unit_id=p_unit_id and ma.profile_id=p_actor_id and m.active and m.member_type='adult' and ur.role_code in ('admin','leader'));
 select src.* into s from toolbox_private.supplemental_calendar_sources src
 left join toolbox_private.supplemental_calendar_sync st on st.source_id=src.id
 where src.unit_id=p_unit_id and src.enabled
 and toolbox_private.band_actor_allowed(p_unit_id,src.owner_profile_id,true)
 and (src.visibility='everyone' or (src.visibility='adult_leaders' and staff) or (src.visibility='only_me' and src.owner_profile_id=p_actor_id))
 and (st.last_attempt_at is null or st.last_attempt_at<=t-interval '6 hours')
 and (st.lease_expires_at is null or st.lease_expires_at<=t)
 order by st.last_attempt_at nulls first,src.id limit 1;
 if not found then return jsonb_build_object('status','cached');end if;
 r:=public.claim_toolbox_supplemental_calendar_refresh(p_unit_id,s.id,s.owner_profile_id);
 if r->>'status'='claimed' then
  return r||jsonb_build_object('source_id',s.id,'owner_profile_id',s.owner_profile_id);
 end if;
 return jsonb_build_object('status','cached');
end;$$;

-- Preserve events that were last seen completed and genuinely leave the
-- importer's known rolling window. Missing events *inside* the window are
-- not archived; the upstream provider's history coverage is not guaranteed.
create table toolbox_private.supplemental_calendar_history(
 source_id uuid not null references toolbox_private.supplemental_calendar_sync(source_id) on delete cascade,
 event_key text not null check(event_key ~ '^google:[a-f0-9]{64}$'),
 starts_at timestamptz not null,
 ends_at timestamptz not null check(ends_at>=starts_at),
 event jsonb not null check(jsonb_typeof(event)='object' and octet_length(event::text)<=4096),
 last_seen_at timestamptz not null,
 primary key(source_id,event_key)
);
create index supplemental_calendar_history_dates_idx on toolbox_private.supplemental_calendar_history(source_id,starts_at,ends_at);
alter table toolbox_private.supplemental_calendar_history enable row level security;
revoke all on toolbox_private.supplemental_calendar_history from public,anon,authenticated,service_role;

create function toolbox_private.capture_supplemental_calendar_history()
returns trigger language plpgsql security definer set search_path='' as $$
declare u uuid; cutoff timestamptz; boundary timestamptz;
begin
 if new.events is null or new.refreshed_at is null then return new;end if;
 select unit_id into strict u from toolbox_private.supplemental_calendar_sources where id=new.source_id;
 cutoff:=make_date(toolbox_private.annual_scouting_year(new.refreshed_at)-toolbox_private.annual_retention_years(u),8,1)::timestamp at time zone 'America/New_York';
 boundary:=new.window_start::timestamp at time zone 'America/New_York';
 if old.events is not null and new.window_start>old.window_start then
  insert into toolbox_private.supplemental_calendar_history(source_id,event_key,starts_at,ends_at,event,last_seen_at)
  select new.source_id,e->>'event_key',(e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz,e,old.refreshed_at
  from jsonb_array_elements(old.events) e
  where (e->>'ends_at')::timestamptz<=old.refreshed_at
  and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz-interval '1 microsecond')<boundary
  and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz-interval '1 microsecond')>=cutoff
  and not exists(select 1 from jsonb_array_elements(new.events) fresh where fresh->>'event_key'=e->>'event_key')
  on conflict(source_id,event_key) do update set starts_at=excluded.starts_at,ends_at=excluded.ends_at,event=excluded.event,last_seen_at=excluded.last_seen_at;
 end if;
 -- A rescheduled or reappearing event has one live occurrence, not two copies.
 delete from toolbox_private.supplemental_calendar_history h where h.source_id=new.source_id
 and (greatest(h.starts_at,h.ends_at-interval '1 microsecond')<cutoff
 or exists(select 1 from jsonb_array_elements(new.events) e where e->>'event_key'=h.event_key));
 return new;
end;$$;
create trigger supplemental_calendar_capture_history after update of events,window_start,window_end on toolbox_private.supplemental_calendar_sync
 for each row execute function toolbox_private.capture_supplemental_calendar_history();

-- URL replacement/deletion already cascades through the sync row. A sharing
-- change also clears archived copies; old private history must not be widened.
create function toolbox_private.clear_supplemental_history_on_sharing()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.visibility is distinct from new.visibility then
  delete from toolbox_private.supplemental_calendar_history where source_id=new.id;
 end if;
 return new;
end;$$;
create trigger supplemental_calendar_clear_shared_history after update of visibility on toolbox_private.supplemental_calendar_sources
 for each row execute function toolbox_private.clear_supplemental_history_on_sharing();

create function toolbox_private.prune_supplemental_history_on_retention()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from toolbox_private.supplemental_calendar_history h using toolbox_private.supplemental_calendar_sources s
 where s.unit_id=new.unit_id and s.id=h.source_id
 and greatest(h.starts_at,h.ends_at-interval '1 microsecond')<
 (make_date(toolbox_private.annual_scouting_year(clock_timestamp())-new.completed_years,8,1)::timestamp at time zone 'America/New_York');
 return new;
end;$$;
create trigger annual_calendar_retention_prune_supplemental after insert or update on toolbox_private.annual_calendar_retention
 for each row execute function toolbox_private.prune_supplemental_history_on_retention();

-- Reuse existing membership, enabled source, year and public-only checks.
create function public.get_toolbox_supplemental_calendar_retained_year(p_unit_id uuid,p_year integer,p_public_only boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare current_rows jsonb; result jsonb; lo timestamptz; hi timestamptz;
begin
 current_rows:=public.get_toolbox_supplemental_calendar_year(p_unit_id,p_year,p_public_only);
 lo:=make_date(p_year,8,1)::timestamp at time zone 'America/New_York';hi:=make_date(p_year+1,8,1)::timestamp at time zone 'America/New_York';
 select coalesce(jsonb_agg((r.item-'events')||jsonb_build_object('events',c.items,'archive_count',c.n) order by r.ord),'[]'::jsonb)
 into result from jsonb_array_elements(current_rows) with ordinality r(item,ord)
 cross join lateral (
  select coalesce(jsonb_agg(x.item order by (x.item->>'starts_at')::timestamptz,x.item->>'event_key'),'[]'::jsonb) items,count(*) filter(where x.archived) n
  from (
   select e as item,false as archived from jsonb_array_elements(r.item->'events') e
   union all
   select (h.event-'source'-'event_key')||jsonb_build_object('source','supplemental:'||h.source_id::text,
    'event_key','supplemental:'||h.source_id::text||':'||split_part(h.event_key,':',2),'default_type',r.item->>'default_type','archived',true),true
   from toolbox_private.supplemental_calendar_history h where h.source_id=(r.item->>'id')::uuid
   and h.starts_at<hi and greatest(h.starts_at,h.ends_at-interval '1 microsecond')>=lo
   and not exists(select 1 from jsonb_array_elements(r.item->'events') e where e->>'event_key'='supplemental:'||h.source_id::text||':'||split_part(h.event_key,':',2))
  ) x
 ) c;
 return result;
end;$$;

create function public.remove_toolbox_supplemental_history_event(p_unit_id uuid,p_source_id uuid,p_event_key text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_event_key is null or p_event_key !~ ('^supplemental:'||p_source_id::text||':[a-f0-9]{64}$') then return false;end if;
 delete from toolbox_private.supplemental_calendar_history h using toolbox_private.supplemental_calendar_sources s
 where s.id=p_source_id and s.unit_id=p_unit_id and s.owner_profile_id=auth.uid() and s.enabled and h.source_id=s.id
 and h.event_key='google:'||split_part(p_event_key,':',3);
 return found;
end;$$;
revoke all on function public.claim_toolbox_supplemental_calendar_auto(uuid,uuid),toolbox_private.capture_supplemental_calendar_history(),toolbox_private.clear_supplemental_history_on_sharing(),toolbox_private.prune_supplemental_history_on_retention(),public.get_toolbox_supplemental_calendar_retained_year(uuid,integer,boolean),public.remove_toolbox_supplemental_history_event(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_toolbox_supplemental_calendar_auto(uuid,uuid) to service_role;
grant execute on function public.get_toolbox_supplemental_calendar_retained_year(uuid,integer,boolean),public.remove_toolbox_supplemental_history_event(uuid,uuid,text) to authenticated;
commit;
