-- Keep normalized source art unchanged; add reversible crop settings.
begin;
alter table public.toolbox_patrol_patches
  add column crop_shape text not null default 'circle',
  add column crop_x numeric not null default 0.5,
  add column crop_y numeric not null default 0.5,
  add column crop_scale numeric not null default 1,
  add constraint patrol_patch_crop_shape_check check (crop_shape in ('circle','original')),
  add constraint patrol_patch_crop_x_check check (crop_x between 0 and 1),
  add constraint patrol_patch_crop_y_check check (crop_y between 0 and 1),
  add constraint patrol_patch_crop_scale_check check (crop_scale between 1 and 3);
grant update(crop_shape,crop_x,crop_y,crop_scale) on public.toolbox_patrol_patches to authenticated;

-- Backwards-compatible entry point: keep the original five-argument RPC.
-- The existing invoker RPC checks the unit/administrator permission, locks
-- the unit, saves the patrol and writes the image under existing RLS.
create function public.save_toolbox_patrol_with_patch_crop(
  p_unit_id uuid,p_patrol_id uuid,p_name text,p_active boolean,p_patch_data text,
  p_crop_shape text,p_crop_x numeric,p_crop_y numeric,p_crop_scale numeric
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
  if p_patch_data is not null and (
    p_crop_shape is null or p_crop_shape not in ('circle','original')
    or p_crop_x is null or not (p_crop_x between 0 and 1)
    or p_crop_y is null or not (p_crop_y between 0 and 1)
    or p_crop_scale is null or not (p_crop_scale between 1 and 3)
  ) then raise exception 'Invalid patrol patch crop';end if;
  v_id:=public.save_toolbox_patrol_with_patch(p_unit_id,p_patrol_id,p_name,p_active,p_patch_data);
  if p_patch_data is not null then
    update public.toolbox_patrol_patches
    set crop_shape=p_crop_shape,crop_x=p_crop_x,crop_y=p_crop_y,crop_scale=p_crop_scale
    where unit_id=p_unit_id and patrol_id=v_id;
    if not found then raise exception 'Patrol patch update unavailable';end if;
  end if;
  return v_id;
end $$;
revoke all on function public.save_toolbox_patrol_with_patch_crop(uuid,uuid,text,boolean,text,text,numeric,numeric,numeric) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_patrol_with_patch_crop(uuid,uuid,text,boolean,text,text,numeric,numeric,numeric) to authenticated;
commit;
