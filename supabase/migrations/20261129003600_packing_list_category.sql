-- 036: move a published packing list between existing Basecamp categories.
-- Does not contact Drive, change source metadata, rename the list or reimport text.
create function public.move_toolbox_packing_list(p_unit_id uuid,p_id uuid,p_expected_version integer,p_category text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_row public.toolbox_packing_lists%rowtype;
begin
  perform toolbox_private.lock_family_lifecycle(p_unit_id);
  if not toolbox_private.has_staff_access(p_unit_id,true)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
    then raise exception 'Administrator access required';end if;
  if p_category is null or p_category not in ('backpacking','truck-camping','day-hikes','summer-camp','uss-yorktown','chuck-box')
    then raise exception 'Invalid packing list category';end if;
  select * into v_row from public.toolbox_packing_lists where unit_id=p_unit_id and id=p_id;
  if not found or v_row.version is distinct from p_expected_version
    then raise exception 'Packing list changed; refresh before moving';end if;
  if v_row.category is distinct from p_category then
    update public.toolbox_packing_lists set category=p_category,version=version+1
      where unit_id=p_unit_id and id=p_id and version=p_expected_version
      returning * into v_row;
    if not found then raise exception 'Packing list changed; refresh before moving';end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,auth.uid(),'packing.moved','packing_list',p_id);
  end if;
  return to_jsonb(v_row)-'body_text';
end;
$$;
revoke all on function public.move_toolbox_packing_list(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.move_toolbox_packing_list(uuid,uuid,integer,text) to authenticated;
