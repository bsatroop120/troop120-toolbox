-- Candidate migration. Register and test in the repository's isolated database pipeline
-- before including it in the production forward manifest.
create table toolbox_private.admin_navigation_visibility (
  unit_id uuid primary key references public.units(id) on delete cascade,
  revision integer not null check (revision > 0),
  hidden text[] not null
);

alter table toolbox_private.admin_navigation_visibility enable row level security;
revoke all on table toolbox_private.admin_navigation_visibility from public,anon,authenticated,service_role;

create function toolbox_private.get_admin_navigation_visibility(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not toolbox_private.resource_audience_matches(p_unit_id,array['everyone'])
     and not toolbox_private.can_manage_unit_permission(p_unit_id,'resources')
  then raise insufficient_privilege using message='Unit access required'; end if;

  select jsonb_build_object('revision',revision,'hidden',hidden) into result
    from toolbox_private.admin_navigation_visibility
    where unit_id=p_unit_id;
  return coalesce(result,jsonb_build_object('revision',0,'hidden','[]'::jsonb));
end;
$$;

create function public.get_toolbox_admin_navigation_visibility(p_unit_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select toolbox_private.get_admin_navigation_visibility(p_unit_id);
$$;

create function toolbox_private.save_admin_navigation_visibility(
  p_unit_id uuid,p_expected_revision integer,p_hidden text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare existing_revision integer;
        next_revision integer;
        next_hidden text[];
begin
  if auth.uid() is null then raise insufficient_privilege using message='Administrator access required'; end if;
  -- Reuse the existing lock and unit-scoped permission evaluation, including
  -- account verification, position restrictions, and revocation.
  perform toolbox_private.lock_unit_permission(p_unit_id,'resources');
  if p_expected_revision is null or p_expected_revision<0 or p_hidden is null
     or cardinality(p_hidden)>7
     or (cardinality(p_hidden)>0 and array_ndims(p_hidden) is distinct from 1)
     or not (p_hidden <@ array['pictures','new-scouts-parents','reports','attendance','quartermaster','annual-calendar','eagles-nest']::text[])
     or cardinality(p_hidden)<>(select count(distinct key) from unnest(p_hidden) as item(key))
  then raise invalid_parameter_value using message='Invalid navigation visibility'; end if;

  select revision into existing_revision from toolbox_private.admin_navigation_visibility
    where unit_id=p_unit_id for update;
  if coalesce(existing_revision,0)<>p_expected_revision
  then raise serialization_failure using message='Navigation changed. Reload before saving.'; end if;
  select coalesce(array_agg(key order by key),'{}') into next_hidden from unnest(p_hidden) as item(key);
  insert into toolbox_private.admin_navigation_visibility(unit_id,revision,hidden)
    values(p_unit_id,p_expected_revision+1,next_hidden)
    on conflict on constraint admin_navigation_visibility_pkey do update
    set revision=excluded.revision,hidden=excluded.hidden
    where admin_navigation_visibility.revision=p_expected_revision
    returning revision into next_revision;
  if not found then raise serialization_failure using message='Navigation changed. Reload before saving.'; end if;

  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'administration.navigation_visibility_saved','unit',p_unit_id);
  return jsonb_build_object('revision',next_revision,'hidden',next_hidden);
end;
$$;

create function public.save_toolbox_admin_navigation_visibility(
  p_unit_id uuid,p_expected_revision integer,p_hidden text[]
) returns jsonb language sql security invoker set search_path='' as $$
  select toolbox_private.save_admin_navigation_visibility(p_unit_id,p_expected_revision,p_hidden);
$$;

revoke all on function
  toolbox_private.get_admin_navigation_visibility(uuid),
  toolbox_private.save_admin_navigation_visibility(uuid,integer,text[]),
  public.get_toolbox_admin_navigation_visibility(uuid),
  public.save_toolbox_admin_navigation_visibility(uuid,integer,text[])
from public,anon,authenticated,service_role;

grant execute on function
  toolbox_private.get_admin_navigation_visibility(uuid),
  toolbox_private.save_admin_navigation_visibility(uuid,integer,text[]),
  public.get_toolbox_admin_navigation_visibility(uuid),
  public.save_toolbox_admin_navigation_visibility(uuid,integer,text[])
to authenticated;
