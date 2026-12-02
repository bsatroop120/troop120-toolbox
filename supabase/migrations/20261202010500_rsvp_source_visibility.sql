-- 105: Per-calendar RSVP setup visibility; existing active RSVPs are unchanged.
begin;
create table toolbox_private.rsvp_source_settings(
 unit_id uuid not null references public.units(id) on delete restrict,
 source text not null check(source in ('band','google','scoutbook')),
 show_setup boolean not null default true,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(unit_id,source)
);
alter table toolbox_private.rsvp_source_settings enable row level security;
revoke all on toolbox_private.rsvp_source_settings from public,anon,authenticated,service_role;
create function toolbox_private.rsvp_setup_visible(p_unit_id uuid,p_source text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_source in ('band','google','scoutbook') and coalesce((select s.show_setup from toolbox_private.rsvp_source_settings s where s.unit_id=p_unit_id and s.source=p_source),true);
$$;
create function public.get_toolbox_rsvp_source_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 return jsonb_build_object('band',toolbox_private.rsvp_setup_visible(p_unit_id,'band'),'google',toolbox_private.rsvp_setup_visible(p_unit_id,'google'),'scoutbook',toolbox_private.rsvp_setup_visible(p_unit_id,'scoutbook'));
end;$$;
create function public.save_toolbox_rsvp_source_setting(p_unit_id uuid,p_source text,p_show_setup boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),true) then raise exception 'Administrator access required';end if;
 if p_source is null or p_source not in ('band','google','scoutbook') or p_show_setup is null then raise exception 'Invalid calendar RSVP setting';end if;
 insert into toolbox_private.rsvp_source_settings(unit_id,source,show_setup) values(p_unit_id,p_source,p_show_setup)
 on conflict(unit_id,source) do update set show_setup=excluded.show_setup,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.source_settings_changed','rsvp_settings',p_unit_id);
 return public.get_toolbox_rsvp_source_settings(p_unit_id);
end;$$;
create or replace function public.list_toolbox_rsvp_events(p_unit_id uuid)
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
 where e.enabled or cardinality(m.ids)>1 or (staff and toolbox_private.rsvp_setup_visible(p_unit_id,split_part(m.event_key,':',1)));
 return jsonb_build_object('can_manage',staff,'events',result);
end;$$;
create or replace function public.configure_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_enabled boolean,p_deadline_date date)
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
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1))
 and not exists(select 1 from toolbox_private.rsvp_events e where e.unit_id=p_unit_id and e.id=rid and e.enabled)
 then raise exception 'RSVP setup is hidden for this calendar';end if;
 if rid is null then rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,true);end if;
 update toolbox_private.rsvp_events set enabled=p_enabled,deadline_date=p_deadline_date,title=g.title,starts_at=g.starts_at,ends_at=g.ends_at where unit_id=p_unit_id and id=rid;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.configured','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;
revoke all on function toolbox_private.rsvp_setup_visible(uuid,text),public.get_toolbox_rsvp_source_settings(uuid),public.save_toolbox_rsvp_source_setting(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_rsvp_source_settings(uuid),public.save_toolbox_rsvp_source_setting(uuid,text,boolean) to authenticated;
commit;
