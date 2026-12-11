-- Bounded raster patches, scoped by the existing patrol authorization model.
begin;
create table public.toolbox_patrol_patches (
  unit_id uuid not null,
  patrol_id uuid not null,
  patch_data text not null,
  primary key (unit_id,patrol_id),
  foreign key (unit_id,patrol_id) references public.patrols(unit_id,id) on delete cascade,
  constraint patrol_patch_raster_check check (
    case when char_length(patch_data)<=98304
      and patch_data ~ '^data:image/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$'
      and char_length(split_part(patch_data,',',2))%4=0
    then case when patch_data like 'data:image/png;%'
      then substring(decode(split_part(patch_data,',',2),'base64') from 1 for 8)=decode('89504e470d0a1a0a','hex')
      else substring(decode(split_part(patch_data,',',2),'base64') from 1 for 4)=decode('52494646','hex')
       and substring(decode(split_part(patch_data,',',2),'base64') from 9 for 4)=decode('57454250','hex')
      end
    else false end
  )
);
alter table public.toolbox_patrol_patches enable row level security;
revoke all on table public.toolbox_patrol_patches from public,anon,authenticated,service_role;
grant select,insert,delete on table public.toolbox_patrol_patches to authenticated;
grant update(patch_data) on table public.toolbox_patrol_patches to authenticated;

create policy patrol_patch_read on public.toolbox_patrol_patches for select to authenticated
  using (auth.uid() is not null and toolbox_private.can_read_meal_patrol(unit_id,patrol_id));
create policy patrol_patch_insert on public.toolbox_patrol_patches for insert to authenticated
  with check (auth.uid() is not null and toolbox_private.can_manage_unit_permission(unit_id,'patrols'));
create policy patrol_patch_update on public.toolbox_patrol_patches for update to authenticated
  using (auth.uid() is not null and toolbox_private.can_manage_unit_permission(unit_id,'patrols'))
  with check (auth.uid() is not null and toolbox_private.can_manage_unit_permission(unit_id,'patrols'));
create policy patrol_patch_delete on public.toolbox_patrol_patches for delete to authenticated
  using (auth.uid() is not null and toolbox_private.can_manage_unit_permission(unit_id,'patrols'));

-- Atomically save a patrol and a changed patch, including initial creation.
-- The existing RPC locks the unit, checks the administrator's permission,
-- validates and audits patrol changes. This invoker function cannot bypass RLS.
create function public.save_toolbox_patrol_with_patch(
  p_unit_id uuid,p_patrol_id uuid,p_name text,p_active boolean,p_patch_data text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
  if auth.uid() is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'patrols') then
    raise exception 'Unit administration permission required';
  end if;
  v_id:=public.save_toolbox_patrol(p_unit_id,p_patrol_id,p_name,p_active);
  if p_patch_data is null then
    delete from public.toolbox_patrol_patches where unit_id=p_unit_id and patrol_id=v_id;
  else
    insert into public.toolbox_patrol_patches(unit_id,patrol_id,patch_data) values(p_unit_id,v_id,p_patch_data)
    on conflict(unit_id,patrol_id) do update set patch_data=excluded.patch_data;
  end if;
  return v_id;
end $$;
revoke all on function public.save_toolbox_patrol_with_patch(uuid,uuid,text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_patrol_with_patch(uuid,uuid,text,boolean,text) to authenticated;
commit;
