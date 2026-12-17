-- Optional Dashboard document-card assignments.  A missing assignment retains
-- the established Meeting Plans / PLC Agenda / PLC Minutes archive behavior.
create table public.toolbox_dashboard_resource_assignments (
  unit_id uuid not null references public.units(id) on delete restrict,
  slot text not null check(slot in ('meeting-plans','plc-agenda','plc-minutes')),
  resource_id uuid references public.toolbox_resources(id) on delete set null,
  version integer not null default 1 check(version>0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(unit_id,slot)
);
alter table public.toolbox_dashboard_resource_assignments enable row level security;
revoke all on public.toolbox_dashboard_resource_assignments from public,anon,authenticated,service_role;

create or replace function toolbox_private.dashboard_resource_compatible(p_unit_id uuid,p_resource_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from public.toolbox_resources r
    where r.unit_id=p_unit_id and r.id=p_resource_id and (
      r.card_type in ('written','native-upload','connected-folder','google-doc')
      or (r.card_type='link' and coalesce(r.url,'') ~ '^https://(docs|drive)[.]google[.]com/')
      or (r.card_type is null and (coalesce(r.body,'') ~ '[^[:space:]]' or coalesce(r.url,'') ~ '^https://(docs|drive)[.]google[.]com/'))
    )
 );
$$;
revoke all on function toolbox_private.dashboard_resource_compatible(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.get_toolbox_dashboard_resource_assignments(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=toolbox_private.can_manage_unit_permission(p_unit_id,'resources');
begin
 if auth.uid() is null then raise exception 'Membership required';end if;
 if not manager and not exists(
   select 1 from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
   where ma.unit_id=p_unit_id and ma.profile_id=auth.uid() and m.active
 ) then raise exception 'Membership required';end if;
 return coalesce((
   select jsonb_agg(jsonb_build_object('slot',a.slot,'resource_id',case when a.resource_id is not null and (manager or toolbox_private.admin_layout_resource_visible(p_unit_id,a.resource_id::text)) then a.resource_id else null end,'version',a.version) order by a.slot)
   from public.toolbox_dashboard_resource_assignments a
   where a.unit_id=p_unit_id
 ),'[]'::jsonb);
end;
$$;
revoke all on function public.get_toolbox_dashboard_resource_assignments(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_dashboard_resource_assignments(uuid) to authenticated;

create or replace function public.save_toolbox_dashboard_resource_assignment(p_unit_id uuid,p_slot text,p_resource_id uuid,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result public.toolbox_dashboard_resource_assignments%rowtype;
begin
 if auth.uid() is null or p_slot not in ('meeting-plans','plc-agenda','plc-minutes') or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid dashboard assignment';end if;
 perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
 if p_resource_id is not null and not toolbox_private.dashboard_resource_compatible(p_unit_id,p_resource_id) then raise exception 'Resource is not compatible with this dashboard card';end if;
 if p_expected_version=0 then
   insert into public.toolbox_dashboard_resource_assignments(unit_id,slot,resource_id)
   values(p_unit_id,p_slot,p_resource_id)
   on conflict(unit_id,slot) do nothing returning * into result;
   if not found then raise exception 'Dashboard assignment changed; refresh before saving';end if;
 else
   update public.toolbox_dashboard_resource_assignments set resource_id=p_resource_id,version=version+1,updated_at=clock_timestamp()
    where unit_id=p_unit_id and slot=p_slot and version=p_expected_version returning * into result;
   if not found then raise exception 'Dashboard assignment changed; refresh before saving';end if;
 end if;
 return jsonb_build_object('slot',result.slot,'resource_id',result.resource_id,'version',result.version);
end;
$$;
revoke all on function public.save_toolbox_dashboard_resource_assignment(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_dashboard_resource_assignment(uuid,text,uuid,integer) to authenticated;
