-- 078: deliberate, version-checked attendance deletion by active adult administrators only.
create function public.delete_toolbox_attendance(p_unit_id uuid,p_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_deleted uuid;
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
 or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 -- Serialize with attendance edits and membership/role lifecycle changes.
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false)
 then raise exception 'Administrator access required';end if;
 if p_id is null or p_expected_version is null or p_expected_version<1
 then raise exception 'Invalid attendance record';end if;
 delete from public.toolbox_attendance
 where unit_id=p_unit_id and id=p_id and version=p_expected_version
 returning id into v_deleted;
 if not found then raise exception 'Attendance changed or no longer exists; refresh before deleting';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'attendance.deleted','attendance',v_deleted);
 return true;
end;$$;
revoke all on function public.delete_toolbox_attendance(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.delete_toolbox_attendance(uuid,uuid,integer) to authenticated;
