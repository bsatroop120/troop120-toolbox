-- One save applies all eight permissions atomically. Preserve the existing
-- saved matrix as the unit's reset baseline, not the built-in sample matrix.
alter table toolbox_private.leadership_permission_defaults
 add column baseline_matrix jsonb
 constraint leadership_permission_baseline_valid
 check(baseline_matrix is null or toolbox_private.valid_leadership_permission_defaults(baseline_matrix));
update toolbox_private.leadership_permission_defaults set baseline_matrix=matrix;

-- System migration releases have no signed-in actor. Interactive changes
-- continue to record the verified Site Admin in released_by and audit_logs.
alter table toolbox_private.leadership_permission_release alter column released_by drop not null;

create function public.get_toolbox_leadership_permission_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d toolbox_private.leadership_permission_defaults%rowtype;
 r toolbox_private.leadership_permission_release%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into d from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
 return jsonb_build_object('revision',coalesce(d.revision,0),'release_revision',coalesce(r.revision,0),
 'matrix',d.matrix,'baseline',coalesce(d.baseline_matrix,d.matrix),
 'enforced',coalesce(r.revision=d.revision and r.matrix=d.matrix and cardinality(r.enabled_features)=8 and
 r.enabled_features @> array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements']::text[],false));
end;$$;
revoke all on function public.get_toolbox_leadership_permission_settings(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_leadership_permission_settings(uuid) to authenticated;

create function public.save_toolbox_leadership_permission_settings(p_unit_id uuid,p_expected_revision integer,p_expected_release_revision integer,p_matrix jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d toolbox_private.leadership_permission_defaults%rowtype;
 r toolbox_private.leadership_permission_release%rowtype;
 baseline jsonb; result jsonb; next_revision integer;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_release_revision is null or p_expected_revision<0 or p_expected_release_revision<0
 or not toolbox_private.valid_leadership_permission_defaults(p_matrix)
 then raise exception 'Invalid leadership permission settings';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into d from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id for update;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id for update;
 if coalesce(d.revision,0)<>p_expected_revision or coalesce(r.revision,0)<>p_expected_release_revision
 then raise exception 'Permission settings changed; reopen Leadership Permissions';end if;
 baseline:=coalesce(d.baseline_matrix,d.matrix,p_matrix);
 -- Both existing, independently reviewed writes run within this single
 -- transaction. A failed release rolls back the saved matrix and audit.
 result:=public.save_toolbox_leadership_permission_defaults(p_unit_id,p_expected_revision,p_matrix);
 next_revision:=(result->>'revision')::integer;
 update toolbox_private.leadership_permission_defaults set baseline_matrix=baseline
 where unit_id=p_unit_id and baseline_matrix is null;
 perform public.set_toolbox_leadership_permission_release(p_unit_id,next_revision,p_expected_release_revision,true);
 result:=public.get_toolbox_leadership_permission_settings(p_unit_id);
 if result->>'enforced'<>'true' or result->'matrix' is distinct from p_matrix
 then raise exception 'Leadership permission save was not enforced';end if;
 return result;
end;$$;
revoke all on function public.save_toolbox_leadership_permission_settings(uuid,integer,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_leadership_permission_settings(uuid,integer,integer,jsonb) to authenticated;

-- The Site Admin has approved applying Troop 120's existing saved revision 1.
-- This migration adopts only that existing revision, if no release exists.
-- Never manufacture settings, change a matrix, apply a newer staged revision,
-- overwrite a previously active release, or touch other units' enforcement.
-- Private helper is inaccessible to application roles.
create function toolbox_private.lp_apply_approved_initial_settings()
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid; d toolbox_private.leadership_permission_defaults%rowtype;
 features text[]:=array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'];
begin
 select id into u from public.units where slug='troop-120' for no key update;
 if u is null then return false;end if;
 select * into d from toolbox_private.leadership_permission_defaults where unit_id=u for update;
 if d.unit_id is null or d.revision<>1 or not toolbox_private.valid_leadership_permission_defaults(d.matrix)
 or exists(select 1 from toolbox_private.leadership_permission_release where unit_id=u)
 then return false;end if;
 update toolbox_private.leadership_permission_defaults set baseline_matrix=d.matrix
 where unit_id=u and baseline_matrix is null;
 insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_at,released_by)
 values(u,d.revision,d.matrix,features,clock_timestamp(),null);
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(u,null,'permission.leadership.initial_settings_applied','unit',u,
 jsonb_build_object('revision',d.revision,'saved_by',d.updated_by,'source','approved_simple_save_migration','features',features));
 return true;
end;$$;
revoke all on function toolbox_private.lp_apply_approved_initial_settings() from public,anon,authenticated,service_role;
select toolbox_private.lp_apply_approved_initial_settings();
