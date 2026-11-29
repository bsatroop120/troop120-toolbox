-- 039: private configuration for the original Drive meeting plan archive.
-- Meeting plan contents and resource keys are never published or copied into Basecamp.
create table public.toolbox_meeting_plan_source(
 unit_id uuid primary key references public.units(id) on delete restrict,
 folder_id text not null check(folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
 resource_key text check(resource_key is null or resource_key ~ '^[A-Za-z0-9_-]{1,200}$')
);
alter table public.toolbox_meeting_plan_source enable row level security;
revoke all on public.toolbox_meeting_plan_source from public,anon,authenticated,service_role;
grant select on public.toolbox_meeting_plan_source to authenticated,service_role;
create policy meeting_plan_source_admin_read on public.toolbox_meeting_plan_source for select to authenticated
 using(toolbox_private.has_staff_access(unit_id,true));

create function public.can_read_toolbox_meeting_plans(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
   and coalesce(toolbox_private.can_read_album_archive(p_unit_id),false);
$$;

create function public.set_toolbox_meeting_plan_source(p_unit_id uuid,p_folder_id text,p_resource_key text)
returns boolean language plpgsql security definer set search_path=''
as $$
begin
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_staff_access(p_unit_id,true)
   or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
 then raise exception 'Administrator access required';end if;
 insert into public.toolbox_meeting_plan_source(unit_id,folder_id,resource_key)
 values(p_unit_id,p_folder_id,nullif(p_resource_key,''))
 on conflict(unit_id) do update set folder_id=excluded.folder_id,resource_key=excluded.resource_key;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(p_unit_id,auth.uid(),'meeting_plans.source_configured','meeting_plan_source',p_unit_id);
 return true;
end;
$$;
revoke all on function public.can_read_toolbox_meeting_plans(uuid),public.set_toolbox_meeting_plan_source(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.can_read_toolbox_meeting_plans(uuid),public.set_toolbox_meeting_plan_source(uuid,text,text) to authenticated;
