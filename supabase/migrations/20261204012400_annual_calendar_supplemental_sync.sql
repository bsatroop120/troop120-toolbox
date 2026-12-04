-- 124: Isolated, bounded supplemental calendar refresh and authorized annual reads.
begin;
create table toolbox_private.supplemental_calendar_sync(
 source_id uuid primary key references toolbox_private.supplemental_calendar_sources(id) on delete cascade,
 lease_id uuid,
 lease_expires_at timestamptz,
 last_attempt_at timestamptz,
 last_status text not null default 'never' check(last_status in ('never','updated','failed')),
 refreshed_at timestamptz,
 window_start date,
 window_end date,
 events jsonb,
 check((lease_id is null)=(lease_expires_at is null)),
 check((events is null and refreshed_at is null and window_start is null and window_end is null)
 or (events is not null and refreshed_at is not null and window_start is not null and window_end is not null
 and jsonb_typeof(events)='array' and jsonb_array_length(events)<=1000 and octet_length(events::text)<=1000000
 and extract(month from window_start)=8 and extract(day from window_start)=1 and window_end=(window_start+interval '3 years')::date))
);
alter table toolbox_private.supplemental_calendar_sync enable row level security;
revoke all on toolbox_private.supplemental_calendar_sync from public,anon,authenticated,service_role;

-- Settings changes and refreshes share the existing unit lock. A replaced feed
-- immediately loses its snapshot and lease; a disabled or reshared source
-- invalidates in-flight refreshes but retains the previous successful snapshot.
create function toolbox_private.invalidate_supplemental_calendar_sync()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.feed_url is distinct from new.feed_url then
  delete from toolbox_private.supplemental_calendar_sync where source_id=new.id;
 elsif old.enabled is distinct from new.enabled or old.visibility is distinct from new.visibility then
  update toolbox_private.supplemental_calendar_sync set lease_id=null,lease_expires_at=null where source_id=new.id;
 end if;
 return new;
end;$$;
create trigger supplemental_calendar_invalidate_sync after update of feed_url,enabled,visibility on toolbox_private.supplemental_calendar_sources
for each row execute function toolbox_private.invalidate_supplemental_calendar_sync();

-- The Edge Function authenticates the caller before invoking this service-only
-- RPC. Only the owning active administrator may request a manual sync.
create function public.claim_toolbox_supplemental_calendar_refresh(p_unit_id uuid,p_source_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.supplemental_calendar_sources%rowtype; st toolbox_private.supplemental_calendar_sync%rowtype; t timestamptz; lease uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,true) then return jsonb_build_object('status','denied');end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,true) then return jsonb_build_object('status','denied');end if;
 select * into s from toolbox_private.supplemental_calendar_sources where unit_id=p_unit_id and id=p_source_id and owner_profile_id=p_actor_id;
 if not found then return jsonb_build_object('status','denied');end if;
 if not s.enabled then return jsonb_build_object('status','disabled');end if;
 t:=clock_timestamp();
 select * into st from toolbox_private.supplemental_calendar_sync where source_id=s.id;
 if st.lease_expires_at>t then return jsonb_build_object('status','busy');end if;
 if st.last_attempt_at>t-(case when st.last_status='failed' or st.lease_id is not null then interval '5 minutes' else interval '2 minutes' end)
 then return jsonb_build_object('status','backoff','refreshed_at',st.refreshed_at);end if;
 lease:=gen_random_uuid();
 insert into toolbox_private.supplemental_calendar_sync(source_id,lease_id,lease_expires_at,last_attempt_at)
 values(s.id,lease,t+interval '2 minutes',t)
 on conflict(source_id) do update set lease_id=excluded.lease_id,lease_expires_at=excluded.lease_expires_at,last_attempt_at=excluded.last_attempt_at;
 return jsonb_build_object('status','claimed','lease_id',lease,'feed_url',s.feed_url);
end;$$;

create function public.finish_toolbox_supplemental_calendar_refresh(p_unit_id uuid,p_source_id uuid,p_actor_id uuid,p_lease_id uuid,p_annual jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.supplemental_calendar_sources%rowtype; st toolbox_private.supplemental_calendar_sync%rowtype; t timestamptz; lo date; hi date; items jsonb; ev jsonb; c jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,true) then return jsonb_build_object('status','denied');end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,p_actor_id,true) then return jsonb_build_object('status','denied');end if;
 select * into s from toolbox_private.supplemental_calendar_sources where unit_id=p_unit_id and id=p_source_id and owner_profile_id=p_actor_id;
 if not found or not s.enabled then return jsonb_build_object('status','stale');end if;
 select * into st from toolbox_private.supplemental_calendar_sync where source_id=s.id;
 t:=clock_timestamp();
 if not found or p_lease_id is null or st.lease_id is distinct from p_lease_id or st.lease_expires_at<=t then return jsonb_build_object('status','stale');end if;
 if p_annual is null then
  update toolbox_private.supplemental_calendar_sync set lease_id=null,lease_expires_at=null,last_status='failed' where source_id=s.id;
  return jsonb_build_object('status','failed','refreshed_at',st.refreshed_at);
 end if;
 if jsonb_typeof(p_annual) is distinct from 'object' or (p_annual-array['window_start','window_end','events'])<>'{}'::jsonb then raise exception 'Invalid annual snapshot';end if;
 lo:=(p_annual->>'window_start')::date;hi:=(p_annual->>'window_end')::date;items:=p_annual->'events';
 if lo is null or hi is null or lo<>make_date(toolbox_private.annual_scouting_year(t)-1,8,1) or hi<>(lo+interval '3 years')::date
 or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>1000 or octet_length(items::text)>1000000 then raise exception 'Invalid annual window';end if;
 for ev in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(ev) is distinct from 'object' or (ev-array['title','starts_at','ends_at','all_day','source','event_key','categories'])<>'{}'::jsonb
   or not(ev ?& array['title','starts_at','ends_at','all_day','source','event_key'])
   or ev->>'source' is distinct from 'google' or coalesce(ev->>'event_key','') !~ '^google:[a-f0-9]{64}$'
   or jsonb_typeof(ev->'title') is distinct from 'string' or length(ev->>'title') not between 1 and 240
   or jsonb_typeof(ev->'all_day') is distinct from 'boolean' or jsonb_typeof(ev->'starts_at') is distinct from 'string' or jsonb_typeof(ev->'ends_at') is distinct from 'string'
   or (ev->>'ends_at')::timestamptz < (ev->>'starts_at')::timestamptz
   or (ev->>'starts_at')::timestamptz >= (hi::timestamp at time zone 'America/New_York')
   or (ev->>'ends_at')::timestamptz < (lo::timestamp at time zone 'America/New_York')
  then raise exception 'Invalid annual event';end if;
  if ev?'categories' then
   if jsonb_typeof(ev->'categories') is distinct from 'array' or jsonb_array_length(ev->'categories')>4 then raise exception 'Invalid categories';end if;
   for c in select value from jsonb_array_elements(ev->'categories') loop
    if jsonb_typeof(c) is distinct from 'string' or length(c#>>'{}') not between 1 and 60 then raise exception 'Invalid category';end if;
   end loop;
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(items) e group by e->>'event_key' having count(*)>1) then raise exception 'Duplicate event key';end if;
 update toolbox_private.supplemental_calendar_sync set lease_id=null,lease_expires_at=null,last_status='updated',
 refreshed_at=t,window_start=lo,window_end=hi,events=items where source_id=s.id;
 return jsonb_build_object('status','updated','refreshed_at',t,'event_count',jsonb_array_length(items));
end;$$;

-- Neither status nor event reads expose the subscription address, owner ID or
-- raw snapshot from an unauthorized calendar. Never return a private source
-- when public-only printing is requested.
create function toolbox_private.supplemental_calendar_sync_metadata(p_id uuid)
returns jsonb language sql stable set search_path='' as $$
 select coalesce((select jsonb_build_object('sync_status',
 case when lease_expires_at>now() then 'syncing' when lease_id is not null then 'interrupted' else last_status end,
 'refreshed_at',refreshed_at,'last_attempt_at',last_attempt_at,'event_count',coalesce(jsonb_array_length(events),0))
 from toolbox_private.supplemental_calendar_sync where source_id=p_id),
 jsonb_build_object('sync_status','never','refreshed_at',null,'last_attempt_at',null,'event_count',0));
$$;
create function public.get_toolbox_calendar_sources_sync_status(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id)||toolbox_private.supplemental_calendar_sync_metadata(s.id) order by s.id)
 from toolbox_private.supplemental_calendar_sources s where s.unit_id=p_unit_id
 and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility)),'[]'::jsonb);
end;$$;
create function public.get_toolbox_supplemental_calendar_year(p_unit_id uuid,p_year integer,p_public_only boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare y integer; lo timestamptz; hi timestamptz; result jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 y:=toolbox_private.annual_scouting_year(now());
 if p_public_only is null or p_year is null or p_year<y-toolbox_private.annual_retention_years(p_unit_id) or p_year>y+1 then raise exception 'Invalid calendar year or visibility';end if;
 lo:=make_date(p_year,8,1)::timestamp at time zone 'America/New_York';hi:=make_date(p_year+1,8,1)::timestamp at time zone 'America/New_York';
 select coalesce(jsonb_agg(toolbox_private.supplemental_calendar_metadata(s)||toolbox_private.supplemental_calendar_sync_metadata(s.id)
 ||jsonb_build_object('window_start',st.window_start,'window_end',st.window_end,'events',coalesce((
 select jsonb_agg((e-'source'-'event_key')||jsonb_build_object('source','supplemental:'||s.id::text,
 'event_key','supplemental:'||s.id::text||':'||split_part(e->>'event_key',':',2),'default_type',s.default_type)
 order by (e->>'starts_at')::timestamptz,e->>'event_key')
 from jsonb_array_elements(st.events) e
 where (e->>'starts_at')::timestamptz<hi and greatest((e->>'starts_at')::timestamptz,(e->>'ends_at')::timestamptz-interval '1 microsecond')>=lo
 ),'[]'::jsonb)) order by lower(s.name),s.id),'[]'::jsonb)
 into result from toolbox_private.supplemental_calendar_sources s left join toolbox_private.supplemental_calendar_sync st on st.source_id=s.id
 where s.unit_id=p_unit_id and s.enabled and (not p_public_only or s.visibility='everyone')
 and toolbox_private.supplemental_calendar_visible(s.unit_id,s.owner_profile_id,s.visibility);
 return result;
end;$$;
revoke all on function toolbox_private.invalidate_supplemental_calendar_sync(),toolbox_private.supplemental_calendar_sync_metadata(uuid),public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid),public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb),public.get_toolbox_calendar_sources_sync_status(uuid),public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.claim_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid),public.finish_toolbox_supplemental_calendar_refresh(uuid,uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.get_toolbox_calendar_sources_sync_status(uuid),public.get_toolbox_supplemental_calendar_year(uuid,integer,boolean) to authenticated;
commit;
