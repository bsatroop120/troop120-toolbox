-- 097: Administrator-only trip plan deletion. Existing Drive files are not trashed.
create function public.delete_toolbox_trip_plan(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare p toolbox_private.trip_plans%rowtype;
begin
 if not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.trip_access(p_unit_id) or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into p from toolbox_private.trip_plans where unit_id=p_unit_id and id=p_id for update;
 if not found or p_expected_version is null or p.version<>p_expected_version then raise exception 'Trip plan changed; refresh before deleting';end if;
 if p.lease_until is not null and p.lease_until>=clock_timestamp() then raise exception 'Trip plan is synchronizing; retry later';end if;
 delete from toolbox_private.trip_plans where unit_id=p_unit_id and id=p_id;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'trip_plan.deleted','trip_plan',p_id);
 return true;
end;
$$;
revoke all on function public.delete_toolbox_trip_plan(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.delete_toolbox_trip_plan(uuid,uuid,integer) to authenticated;
