-- 104: Member-only RSVP for the combined calendar. No changes to actual attendance.
begin;
create table toolbox_private.rsvp_events(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 enabled boolean not null default true,
 deadline_date date,
 title text not null,
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 unique(unit_id,id),
 check(ends_at>=starts_at),
 check(deadline_date is null or deadline_date between date '2000-01-01' and date '2200-12-31')
);
create table toolbox_private.rsvp_aliases(
 unit_id uuid not null,
 event_key text not null check(char_length(event_key) between 1 and 2000),
 event_id uuid not null,
 primary key(unit_id,event_key),
 foreign key(unit_id,event_id) references toolbox_private.rsvp_events(unit_id,id) on delete cascade
);
create table toolbox_private.rsvp_responses(
 unit_id uuid not null,
 event_id uuid not null,
 member_id uuid not null,
 status text not null check(status in ('going','not-going')),
 version integer not null default 1 check(version>0),
 updated_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null,
 primary key(unit_id,event_id,member_id),
 foreign key(unit_id,event_id) references toolbox_private.rsvp_events(unit_id,id) on delete cascade,
 foreign key(unit_id,member_id) references public.members(unit_id,id) on delete cascade
);
alter table toolbox_private.rsvp_events enable row level security;
alter table toolbox_private.rsvp_aliases enable row level security;
alter table toolbox_private.rsvp_responses enable row level security;
revoke all on toolbox_private.rsvp_events,toolbox_private.rsvp_aliases,toolbox_private.rsvp_responses from public,anon,authenticated,service_role;

-- Derive event identities from authoritative server snapshots, never client titles.
create function toolbox_private.rsvp_catalog(p_unit_id uuid)
returns table(event_key text,source text,title text,starts_at timestamptz,ends_at timestamptz,signature jsonb)
language sql stable security definer set search_path='' as $$
 with raw as (
  select 'band'::text as src,e from public.toolbox_band_events b cross join lateral jsonb_array_elements(b.events) e where b.unit_id=p_unit_id
  union all select 'google',e from public.toolbox_google_calendar_events g cross join lateral jsonb_array_elements(g.events) e where g.unit_id=p_unit_id and g.enabled
  union all select 'scoutbook',e from public.toolbox_scoutbook_calendar_events s cross join lateral jsonb_array_elements(s.events) e where s.unit_id=p_unit_id and s.enabled
 ), parsed as (
  select case when src='band' then 'band:'||coalesce(nullif(e->>'event_url',''),(e->>'starts_at')||'|'||(e->>'title')) else e->>'event_key' end as k,
   src,e->>'title' as t,(e->>'starts_at')::timestamptz as st,(e->>'ends_at')::timestamptz as en,coalesce((e->>'all_day')::boolean,false) as ad
  from raw where jsonb_typeof(e->'title')='string' and jsonb_typeof(e->'starts_at')='string' and jsonb_typeof(e->'ends_at')='string'
 ), valid as (
  select distinct k,src,t,st,en,ad from parsed where char_length(k) between 1 and 2000 and en>=st and en>=now()
   and (src='band' or k~('^'||src||':[a-f0-9]{64}$'))
 ), unique_keys as (select k from valid group by k having count(*)=1)
 select v.k,v.src,v.t,v.st,v.en,jsonb_build_array(lower(btrim(regexp_replace(v.t,'[[:space:]]+',' ','g'))),extract(epoch from v.st),extract(epoch from v.en),v.ad)
 from valid v join unique_keys u on u.k=v.k;
$$;
-- Only exact matches across different sources, and never ambiguous same-source duplicates.
create function toolbox_private.rsvp_groups(p_unit_id uuid)
returns table(event_key text,title text,starts_at timestamptz,ends_at timestamptz,keys text[])
language sql stable security definer set search_path='' as $$
 with c as materialized (select * from toolbox_private.rsvp_catalog(p_unit_id)),
 g as (select signature,array_agg(event_key order by event_key) as ks,count(*)=count(distinct source) as unambiguous from c group by signature)
 select c.event_key,c.title,c.starts_at,c.ends_at,case when g.unambiguous then g.ks else array[c.event_key] end
 from c join g on g.signature=c.signature;
$$;
create function toolbox_private.rsvp_personal(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.member_accounts ma join public.members own on own.unit_id=ma.unit_id and own.id=ma.member_id and own.active
  join public.members target on target.unit_id=ma.unit_id and target.id=p_member_id and target.active
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
  and (own.id=target.id or (own.member_type='adult' and target.member_type='youth' and exists(
    select 1 from public.family_relationships f where f.unit_id=ma.unit_id and f.adult_member_id=own.id and f.scout_member_id=target.id and f.relationship_type in ('parent','guardian')
  )))
 );
$$;
-- Called only after authorization and unit-row lock. Bind newly discovered equivalent keys.
-- If independent RSVP histories ever collide, fail closed rather than combining them.
create function toolbox_private.rsvp_resolve(p_unit_id uuid,p_event_key text,p_create boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; rid uuid;
begin
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 select array_agg(distinct a.event_id) into ids from toolbox_private.rsvp_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting RSVP histories; administrator review required';end if;
 rid:=ids[1];
 if rid is null and p_create then
  insert into toolbox_private.rsvp_events(unit_id,title,starts_at,ends_at) values(p_unit_id,g.title,g.starts_at,g.ends_at) returning id into rid;
 end if;
 if rid is not null then
  insert into toolbox_private.rsvp_aliases(unit_id,event_key,event_id)
  select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 end if;
 return rid;
end;$$;

create function public.list_toolbox_rsvp_events(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 with mapped as (
  select g.event_key,array_agg(distinct a.event_id) filter(where a.event_id is not null) as ids
  from toolbox_private.rsvp_groups(p_unit_id) g left join toolbox_private.rsvp_aliases a on a.unit_id=p_unit_id and a.event_key=any(g.keys) group by g.event_key
 ), counts as (
  select r.event_id,count(*) filter(where r.status='going') as going
  from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id and m.active
  where r.unit_id=p_unit_id group by r.event_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',m.event_key,'enabled',coalesce(e.enabled,false),'going',coalesce(c.going,0),'conflict',coalesce(cardinality(m.ids),0)>1)),'[]'::jsonb) into result
 from mapped m left join toolbox_private.rsvp_events e on e.unit_id=p_unit_id and e.id=m.ids[1] and cardinality(m.ids)=1 left join counts c on c.event_id=e.id
 where staff or e.enabled or cardinality(m.ids)>1;
 return jsonb_build_object('can_manage',staff,'events',result);
end;$$;

create function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; accepting boolean; roster jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 accepting:=coalesce(ev.enabled,false) and (ev.deadline_date is null or (now() at time zone 'America/New_York')::date<=ev.deadline_date);
 if not coalesce(ev.enabled,false) and not staff then
  return jsonb_build_object('enabled',false,'can_manage',false,'accepting',false,'roster','[]'::jsonb);
 end if;
 with members as (
  select m.id,m.display_name,m.member_type,
   case when m.member_type='youth' then 'Scout'
    when exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code in ('leader','admin'))
    or exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and (ap.unit_position is not null or cardinality(ap.committee_positions)>0)) then 'Adult Leader' else 'Parent / Adult' end as kind,
   toolbox_private.rsvp_personal(p_unit_id,m.id) as personal,
   exists(select 1 from public.member_accounts ma where ma.unit_id=m.unit_id and ma.member_id=m.id and ma.profile_id=auth.uid()) as is_self,
   r.status,coalesce(r.version,0) as version
  from public.members m left join toolbox_private.rsvp_responses r on r.unit_id=m.unit_id and r.member_id=m.id and r.event_id=rid
  where m.unit_id=p_unit_id and m.active
 )
 select coalesce(jsonb_agg(jsonb_build_object('member_id',case when staff or personal then id else null end,'name',display_name,'kind',kind,'personal',personal,'self',is_self,'status',status,'version',version,'editable',coalesce(ev.enabled,false) and (staff or (personal and accepting))) order by lower(display_name),id),'[]'::jsonb) into roster from members;
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',staff,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster);
end;$$;

create function public.configure_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_enabled boolean,p_deadline_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; g record;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,false) then raise exception 'Adult leadership access required';end if;
 if p_enabled is null then raise exception 'Invalid RSVP settings';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_deadline_date is not null and (p_deadline_date<date '2000-01-01' or p_deadline_date>(g.ends_at at time zone 'America/New_York')::date) then raise exception 'RSVP deadline must be on or before the event ends';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,true);
 update toolbox_private.rsvp_events set enabled=p_enabled,deadline_date=p_deadline_date,title=g.title,starts_at=g.starts_at,ends_at=g.ends_at where unit_id=p_unit_id and id=rid;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.configured','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

create function public.save_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_member_id uuid,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; staff boolean; old_version integer;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 if p_status is null or p_status not in ('going','not-going') or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid RSVP response';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and active)
 or not (staff or toolbox_private.rsvp_personal(p_unit_id,p_member_id)) then raise exception 'You cannot RSVP for this member';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if not staff and ev.deadline_date is not null and (now() at time zone 'America/New_York')::date>ev.deadline_date then raise exception 'RSVP deadline has passed';end if;
 select version into old_version from toolbox_private.rsvp_responses where unit_id=p_unit_id and event_id=rid and member_id=p_member_id;
 if coalesce(old_version,0)<>p_expected_version then raise exception 'Response changed; refresh before saving';end if;
 insert into toolbox_private.rsvp_responses(unit_id,event_id,member_id,status,actor_id) values(p_unit_id,rid,p_member_id,p_status,auth.uid())
 on conflict(unit_id,event_id,member_id) do update set status=excluded.status,actor_id=excluded.actor_id,version=rsvp_responses.version+1,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.responded','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

revoke all on function toolbox_private.rsvp_catalog(uuid),toolbox_private.rsvp_groups(uuid),toolbox_private.rsvp_personal(uuid,uuid),toolbox_private.rsvp_resolve(uuid,text,boolean) from public,anon,authenticated,service_role;
revoke all on function public.list_toolbox_rsvp_events(uuid),public.get_toolbox_rsvp(uuid,text),public.configure_toolbox_rsvp(uuid,text,boolean,date),public.save_toolbox_rsvp(uuid,text,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.list_toolbox_rsvp_events(uuid),public.get_toolbox_rsvp(uuid,text),public.configure_toolbox_rsvp(uuid,text,boolean,date),public.save_toolbox_rsvp(uuid,text,uuid,text,integer) to authenticated;
commit;
