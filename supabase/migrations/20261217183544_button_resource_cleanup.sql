-- Only explicit, confirmed cleanup of unreferenced internal resource cards.
create table toolbox_private.button_resource_cleanup (
  resource_id uuid primary key references public.toolbox_resources(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade
);
alter table toolbox_private.button_resource_cleanup enable row level security;
revoke all on table toolbox_private.button_resource_cleanup from public,anon,authenticated,service_role;

-- Storage deletion spans requests. Reserve the orphan before removing files so
-- no new navigation, Dashboard, or upload reference can race the deletion.
create function toolbox_private.button_resource_cleanup_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='admin_navigation_layout' then
    if exists(select 1 from toolbox_private.button_resource_cleanup c,
      jsonb_array_elements(new.items) i,jsonb_array_elements(i->'sections') s,
      jsonb_array_elements(s->'buttons') b
      where c.unit_id=new.unit_id and b->>'kind' in ('resource','written','checklist','uploaded-documents')
      and b->>'target'=c.resource_id::text) then
      raise exception 'Resource cleanup in progress';end if;
  elsif tg_table_name in ('toolbox_dashboard_resource_assignments','toolbox_resource_files') then
    if exists(select 1 from toolbox_private.button_resource_cleanup c
      where c.unit_id=new.unit_id and c.resource_id=new.resource_id) then
      raise exception 'Resource cleanup in progress';end if;
  elsif tg_table_name='toolbox_resources' then
    if exists(select 1 from toolbox_private.button_resource_cleanup c
      where c.unit_id=old.unit_id and c.resource_id=old.id) then
      raise exception 'Resource cleanup in progress';end if;
  end if;
  return new;
end;$$;
revoke all on function toolbox_private.button_resource_cleanup_guard() from public,anon,authenticated,service_role;
create trigger button_resource_cleanup_guard before insert or update of items on toolbox_private.admin_navigation_layout
for each row execute function toolbox_private.button_resource_cleanup_guard();
create trigger button_resource_cleanup_guard before insert or update of resource_id on public.toolbox_dashboard_resource_assignments
for each row execute function toolbox_private.button_resource_cleanup_guard();
create trigger button_resource_cleanup_guard before insert on public.toolbox_resource_files
for each row execute function toolbox_private.button_resource_cleanup_guard();
create trigger button_resource_cleanup_guard before update on public.toolbox_resources
for each row execute function toolbox_private.button_resource_cleanup_guard();

create function toolbox_private.cleanup_button_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_operation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.toolbox_resources%rowtype; files jsonb; reserved boolean;
begin
  if auth.uid() is null or p_operation is null or p_operation not in ('inspect','begin','finish')
    then raise insufficient_privilege using message='Resource administration required';end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  select * into r from public.toolbox_resources where unit_id=p_unit_id and id=p_resource_id for update;
  if not found or r.card_type is null or r.card_type not in ('written','checklist','native-upload')
    then return jsonb_build_object('eligible',false,'reason','unavailable');end if;
  if p_operation<>'inspect' and r.version is distinct from p_expected_version
    then return jsonb_build_object('eligible',false,'reason','changed');end if;
  if exists(select 1 from toolbox_private.admin_navigation_layout l,
    jsonb_array_elements(l.items) i,jsonb_array_elements(i->'sections') s,jsonb_array_elements(s->'buttons') b
    where l.unit_id=p_unit_id and b->>'kind' in ('resource','written','checklist','uploaded-documents') and b->>'target'=p_resource_id::text)
    or exists(select 1 from public.toolbox_dashboard_resource_assignments a where a.unit_id=p_unit_id and a.resource_id=p_resource_id)
    or exists(select 1 from toolbox_private.resource_event_packing_lists e where e.unit_id=p_unit_id and e.source_card_id=p_resource_id)
    then return jsonb_build_object('eligible',false,'reason','shared');end if;
  if p_operation='inspect' then
    return jsonb_build_object('eligible',true,'title',r.title,'version',r.version);
  end if;
  select coalesce(jsonb_agg(f.id order by f.id),'[]'::jsonb) into files
    from public.toolbox_resource_files f where f.unit_id=p_unit_id and f.resource_id=p_resource_id;
  select exists(select 1 from toolbox_private.button_resource_cleanup c where c.unit_id=p_unit_id and c.resource_id=p_resource_id) into reserved;
  if p_operation='finish' and (not reserved or jsonb_array_length(files)>0)
    then return jsonb_build_object('eligible',false,'reason','files_pending');end if;
  if jsonb_array_length(files)>0 then
    if r.card_type<>'native-upload' or exists(select 1 from public.toolbox_resource_files f
      where f.unit_id=p_unit_id and f.resource_id=p_resource_id and f.state='pending'
        and f.created_at>clock_timestamp()-interval '15 minutes')
      then return jsonb_build_object('eligible',false,'reason','files_pending');end if;
    insert into toolbox_private.button_resource_cleanup(resource_id,unit_id) values(p_resource_id,p_unit_id)
      on conflict(resource_id) do nothing;
    return jsonb_build_object('eligible',true,'removed',false,'files',files);
  end if;
  perform public.remove_toolbox_resource(p_unit_id,p_resource_id,r.version);
  return jsonb_build_object('eligible',true,'removed',true);
end;$$;
create function public.cleanup_toolbox_button_resource(p_unit_id uuid,p_resource_id uuid,p_expected_version integer,p_operation text)
returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.cleanup_button_resource(p_unit_id,p_resource_id,p_expected_version,p_operation);
$$;
revoke all on function toolbox_private.cleanup_button_resource(uuid,uuid,integer,text),public.cleanup_toolbox_button_resource(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function toolbox_private.cleanup_button_resource(uuid,uuid,integer,text),public.cleanup_toolbox_button_resource(uuid,uuid,integer,text) to authenticated;

