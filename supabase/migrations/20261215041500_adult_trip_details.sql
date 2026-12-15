-- Store the adult directory separately from the units' shared trip documents.
create table toolbox_private.adult_trip_details (
 unit_id uuid not null,
 member_id uuid not null,
 phone text not null default '' check (char_length(phone)<=80),
 share_phone boolean not null default false,
 certifications jsonb not null default '[]' check (jsonb_typeof(certifications)='array'),
 driver_eligible boolean not null default false,
 passenger_capacity integer not null default 0 check (passenger_capacity between 0 and 99),
 version integer not null default 1,
 primary key (unit_id,member_id),
 foreign key (unit_id,member_id) references public.members(unit_id,id) on delete cascade
);
alter table toolbox_private.adult_trip_details enable row level security;
revoke all on toolbox_private.adult_trip_details from public,anon,authenticated,service_role;

create function toolbox_private.require_adult_trip_admin(p_unit_id uuid,p_member_id uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null
  or not coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'members'),false)
  or not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and active and member_type='adult')
  or toolbox_private.is_system_member(p_unit_id,p_member_id) then
  raise exception 'Adult management access required' using errcode='42501';
 end if;
end
$$;

create function public.get_toolbox_adult_trip_details(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform toolbox_private.require_adult_trip_admin(p_unit_id,p_member_id);
 select to_jsonb(d)-'unit_id'-'member_id' into result from toolbox_private.adult_trip_details d
 where unit_id=p_unit_id and member_id=p_member_id;
 return coalesce(result,'{"phone":"","share_phone":false,"certifications":[],"driver_eligible":false,"passenger_capacity":0,"version":0}');
end
$$;

create function public.save_toolbox_adult_trip_details(
 p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_phone text,p_share_phone boolean,
 p_certifications jsonb,p_driver_eligible boolean,p_passenger_capacity integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; c jsonb; finished date; expires date;
begin
 perform toolbox_private.require_adult_trip_admin(p_unit_id,p_member_id);
 perform 1 from public.members where unit_id=p_unit_id and id=p_member_id and active and member_type='adult' for update;
 if not found then raise exception 'Active adult required' using errcode='42501'; end if;
 prior:=public.get_toolbox_adult_trip_details(p_unit_id,p_member_id);
 if (prior->>'version')::integer is distinct from p_expected_version then
  raise exception 'Adult details changed. Reload before saving.' using errcode='40001';
 end if;
 if p_phone is null or char_length(p_phone)>80 or p_share_phone is null or p_driver_eligible is null
  or p_passenger_capacity is null or p_passenger_capacity not between 0 and 99
  or jsonb_typeof(p_certifications) is distinct from 'array' or octet_length(p_certifications::text)>24000 then
  raise exception 'Invalid adult details';
 end if;
 if jsonb_array_length(p_certifications)>40 then raise exception 'Too many certifications'; end if;
 for c in select value from jsonb_array_elements(p_certifications) loop
  if jsonb_typeof(c) is distinct from 'object'
   or jsonb_typeof(c->'name') is distinct from 'string' or coalesce(char_length(btrim(c->>'name')),0) not between 1 and 120
   or jsonb_typeof(c->'issuer') is distinct from 'string' or coalesce(char_length(btrim(c->>'issuer')),0) not between 1 and 120
   or coalesce(c->>'completed_on','') !~ '^\d{4}-\d{2}-\d{2}$'
   or coalesce(c->>'expires_on','') !~ '^(\d{4}-\d{2}-\d{2})?$'
   or jsonb_typeof(c->'share_with_troop') is distinct from 'boolean' then
   raise exception 'Invalid training or certification record';
  end if;
  finished:=(c->>'completed_on')::date;
  expires:=nullif(c->>'expires_on','')::date;
  if expires<finished then raise exception 'Expiration precedes completion'; end if;
 end loop;
 insert into toolbox_private.adult_trip_details(unit_id,member_id,phone,share_phone,certifications,driver_eligible,passenger_capacity)
 values(p_unit_id,p_member_id,btrim(p_phone),p_share_phone,p_certifications,p_driver_eligible,p_passenger_capacity)
 on conflict(unit_id,member_id) do update set phone=excluded.phone,share_phone=excluded.share_phone,
 certifications=excluded.certifications,driver_eligible=excluded.driver_eligible,
 passenger_capacity=excluded.passenger_capacity,version=adult_trip_details.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'adult.trip_details_updated','member',p_member_id);
 return public.get_toolbox_adult_trip_details(p_unit_id,p_member_id);
end
$$;

create function toolbox_private.trip_adult_projection(p_unit_id uuid,p_member_id uuid,p_through date)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('id',m.id,'name',m.display_name,
  'phone',case when d.share_phone then nullif(d.phone,'') end,
  'passenger_capacity',case when d.driver_eligible then d.passenger_capacity end,
  'certifications',(
   select jsonb_agg(jsonb_build_object('name',c->>'name') order by c->>'name')
   from jsonb_array_elements(d.certifications) c
   where c->'share_with_troop'='true' and (c->>'completed_on')::date<=current_date
    and coalesce(nullif(c->>'expires_on','')::date,'infinity'::date)>=greatest(current_date,p_through)
  )
 ))
 from public.members m left join toolbox_private.adult_trip_details d on d.unit_id=m.unit_id and d.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id and m.active and m.member_type='adult'
  and not toolbox_private.is_system_member(m.unit_id,m.id)
$$;

revoke all on function toolbox_private.require_adult_trip_admin(uuid,uuid),toolbox_private.trip_adult_projection(uuid,uuid,date),
 public.get_toolbox_adult_trip_details(uuid,uuid),public.save_toolbox_adult_trip_details(uuid,uuid,integer,text,boolean,jsonb,boolean,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_adult_trip_details(uuid,uuid),
 public.save_toolbox_adult_trip_details(uuid,uuid,integer,text,boolean,jsonb,boolean,integer) to authenticated;
