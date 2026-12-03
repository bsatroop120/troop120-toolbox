-- 110: Event-scoped external attendees; administrators alone may enter or remove them.
begin;
create table toolbox_private.rsvp_external_members(
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null,
 event_id uuid not null,
 name text not null check(char_length(btrim(name)) between 1 and 160 and name=btrim(regexp_replace(name,'[[:space:]]+',' ','g'))),
 normalized_name text generated always as (lower(name)) stored,
 status text not null check(status in ('going','not-going')),
 version integer not null default 1 check(version>0),
 actor_id uuid not null,
 updated_at timestamptz not null default clock_timestamp(),
 foreign key(unit_id,event_id) references toolbox_private.rsvp_events(unit_id,id) on delete cascade,
 unique(unit_id,event_id,normalized_name)
);
alter table toolbox_private.rsvp_external_members enable row level security;
revoke all on toolbox_private.rsvp_external_members from public,anon,authenticated,service_role;
create or replace function public.list_toolbox_rsvp_events(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 with mapped as (
  select g.event_key,array_agg(distinct a.event_id) filter(where a.event_id is not null) as ids
  from toolbox_private.rsvp_groups(p_unit_id) g left join toolbox_private.rsvp_aliases a on a.unit_id=p_unit_id and a.event_key=any(g.keys) group by g.event_key
 ), responses as (
  select r.event_id,r.status
  from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id and m.active
  where r.unit_id=p_unit_id
  union all
  select x.event_id,x.status from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id
 ), counts as (
  select event_id,count(*) filter(where status='going') as going from responses group by event_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',m.event_key,'enabled',coalesce(e.enabled,false),'going',coalesce(c.going,0),'conflict',coalesce(cardinality(m.ids),0)>1)),'[]'::jsonb) into result
 from mapped m left join toolbox_private.rsvp_events e on e.unit_id=p_unit_id and e.id=m.ids[1] and cardinality(m.ids)=1 left join counts c on c.event_id=e.id
 where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(m.event_key,':',1)) and (staff or e.enabled or cardinality(m.ids)>1);
 return jsonb_build_object('can_manage',staff,'events',result);
end;$$;
create or replace function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; admin boolean; accepting boolean; roster jsonb; guests jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
 admin:=toolbox_private.has_staff_access(p_unit_id,true);
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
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
 select coalesce(jsonb_agg(jsonb_build_object('id',case when admin then x.id else null end,'name',x.name,'status',x.status,'version',case when admin then x.version else null end) order by lower(x.name),x.id),'[]'::jsonb) into guests
 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and coalesce(ev.enabled,false);
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',staff,'can_manage_external',admin,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster,'external_members',guests);
end;$$;
create function public.save_toolbox_external_rsvp(p_unit_id uuid,p_event_key text,p_external_id uuid,p_name text,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; clean_name text:=btrim(regexp_replace(p_name,'[[:space:]]+',' ','g')); xid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if clean_name is null or char_length(clean_name) not between 1 and 160 or p_status is null or p_status not in ('going','not-going') or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid external member';end if;
 if exists(select 1 from public.members m where m.unit_id=p_unit_id and m.active and lower(btrim(regexp_replace(m.display_name,'[[:space:]]+',' ','g')))=lower(clean_name)) then raise exception 'Use the existing troop member response';end if;
 if exists(select 1 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and x.normalized_name=lower(clean_name) and x.id is distinct from p_external_id) then raise exception 'External member already listed';end if;
 if p_external_id is null then
  if p_expected_version<>0 then raise exception 'External response changed; reopen RSVP';end if;
  if (select count(*) from toolbox_private.rsvp_external_members where unit_id=p_unit_id and event_id=rid)>=200 then raise exception 'External member limit reached';end if;
  insert into toolbox_private.rsvp_external_members(unit_id,event_id,name,status,actor_id) values(p_unit_id,rid,clean_name,p_status,auth.uid()) returning id into xid;
 else
  update toolbox_private.rsvp_external_members set name=clean_name,status=p_status,version=version+1,actor_id=auth.uid(),updated_at=clock_timestamp() where unit_id=p_unit_id and event_id=rid and id=p_external_id and version=p_expected_version returning id into xid;
  if not found then raise exception 'External response changed; reopen RSVP';end if;
 end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.external_saved','rsvp_external_member',xid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;
create function public.remove_toolbox_external_rsvp(p_unit_id uuid,p_event_key text,p_external_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; xid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.has_staff_access(p_unit_id,true) then raise exception 'Administrator access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if p_external_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'Invalid external member';end if;
 delete from toolbox_private.rsvp_external_members where unit_id=p_unit_id and event_id=rid and id=p_external_id and version=p_expected_version returning id into xid;
 if not found then raise exception 'External response changed; reopen RSVP';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.external_removed','rsvp_external_member',xid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;
revoke all on function public.save_toolbox_external_rsvp(uuid,text,uuid,text,text,integer),public.remove_toolbox_external_rsvp(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_external_rsvp(uuid,text,uuid,text,text,integer),public.remove_toolbox_external_rsvp(uuid,text,uuid,integer) to authenticated;
commit;
