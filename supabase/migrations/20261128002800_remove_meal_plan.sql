-- 028: Remove a saved patrol plan with existing edit authorization.
-- No direct table delete grants; no changes to the BAND event or other patrols.
begin;
create function public.remove_toolbox_meal_plan(p_unit_id uuid,p_plan_id uuid,p_patrol_id uuid,p_expected_version integer)
returns boolean language plpgsql security definer set search_path=''
as $$
declare
  v_plan public.toolbox_meal_plans%rowtype;
begin
  if not toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id) then
    raise exception 'Meal plan edit access required';
  end if;
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found or not toolbox_private.can_edit_meal_patrol(p_unit_id,p_patrol_id) then
    raise exception 'Meal plan edit access required';
  end if;
  select * into v_plan from public.toolbox_meal_plans
    where unit_id=p_unit_id and id=p_plan_id and patrol_id=p_patrol_id for update;
  if not found then raise exception 'Meal plan unavailable'; end if;
  if v_plan.version is distinct from p_expected_version then
    raise exception 'Meal plan changed; reload before removing';
  end if;
  delete from public.toolbox_meal_plans
    where unit_id=p_unit_id and id=p_plan_id and patrol_id=p_patrol_id;
  if not found then raise exception 'Meal plan unavailable'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'meal_plan.removed','meal_plan',p_plan_id);
  return true;
end;
$$;
revoke all on function public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer) to authenticated;
commit;
select
 has_function_privilege('anon','public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer)','EXECUTE') as anon_remove,
 has_function_privilege('authenticated','public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer)','EXECUTE') as authenticated_remove,
 has_table_privilege('authenticated','public.toolbox_meal_plans','DELETE') as direct_delete;
