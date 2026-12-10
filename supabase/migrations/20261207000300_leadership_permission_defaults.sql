-- Stage exact unit defaults; no existing feature permission, policy, or grant is changed.
-- A later reviewed migration must consume this configuration before it can be enforced.
create function toolbox_private.valid_leadership_permission_defaults(p_matrix jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare r text; f text; cell jsonb; permitted text[];
begin
 if p_matrix is null or jsonb_typeof(p_matrix)<>'object' or octet_length(p_matrix::text)>20000 then return false;end if;
 if (select count(*) from jsonb_object_keys(p_matrix))<>21 then return false;end if;
 foreach r in array array['adult-admin','adult-leader','parent','senior-patrol-leader','assistant-senior-patrol-leader','junior-assistant-scoutmaster','patrol-leader','assistant-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','instructor','chaplain-aide','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','troop-member']::text[] loop
  if not (p_matrix ? r) or jsonb_typeof(p_matrix->r)<>'object' then return false;end if;
  if (select count(*) from jsonb_object_keys(p_matrix->r))<>8 then return false;end if;
  foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements']::text[] loop
   cell:=p_matrix->r->f;
   if cell is null or jsonb_typeof(cell)<>'string' then return false;end if;
   if f='reports' then
    permitted:=case when r='parent' then array['None','Linked Scout','View All']::text[]
     when r in ('adult-admin','adult-leader') then array['None','View All']::text[]
     else array['None','Own Reports','View All','View All + Own']::text[] end;
   elsif f in ('plc-agendas','committee-minutes','meeting-plans') then
    permitted:=case when r='parent' then array['None','View','Inherit – View Only']::text[] else array['None','View']::text[] end;
   elsif f='attendance' then
    permitted:=case when r='parent' then array['None','View','Own Patrol','Edit','Manage','Inherit','Inherit – View Only']::text[] else array['None','View','Own Patrol','Edit','Manage']::text[] end;
   else
    permitted:=case when r='parent' then array['None','View','Edit','Manage','Inherit','Inherit – View Only']::text[] else array['None','View','Edit','Manage']::text[] end;
   end if;
   if not ((cell#>>'{}')=any(permitted)) then return false;end if;
  end loop;
 end loop;
 return true;
end;$$;
revoke all on function toolbox_private.valid_leadership_permission_defaults(jsonb) from public,anon,authenticated,service_role;

create table toolbox_private.leadership_permission_defaults(
 unit_id uuid primary key references public.units(id) on delete restrict,
 revision integer not null check(revision>0),
 matrix jsonb not null check(toolbox_private.valid_leadership_permission_defaults(matrix)),
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references public.profiles(id) on delete restrict
);
alter table toolbox_private.leadership_permission_defaults enable row level security;
revoke all on toolbox_private.leadership_permission_defaults from public,anon,authenticated,service_role;

create function public.get_toolbox_leadership_permission_defaults(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select jsonb_build_object('revision',revision,'matrix',matrix,'enforced',false,'updated_at',updated_at)
 into result from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id;
 return coalesce(result,jsonb_build_object('revision',0,'matrix',null,'enforced',false,'updated_at',null));
end;$$;
revoke all on function public.get_toolbox_leadership_permission_defaults(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_leadership_permission_defaults(uuid) to authenticated;

create function public.save_toolbox_leadership_permission_defaults(p_unit_id uuid,p_expected_revision integer,p_matrix jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old_revision integer; old_matrix jsonb; next_revision integer;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_revision<0 or not toolbox_private.valid_leadership_permission_defaults(p_matrix)
 then raise exception 'Invalid leadership permission defaults';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select revision,matrix into old_revision,old_matrix from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id for update;
 old_revision:=coalesce(old_revision,0);
 if old_revision<>p_expected_revision then raise exception 'Defaults changed; reopen Leadership Permissions';end if;
 if old_matrix is not distinct from p_matrix then return public.get_toolbox_leadership_permission_defaults(p_unit_id);end if;
 next_revision:=old_revision+1;
 insert into toolbox_private.leadership_permission_defaults(unit_id,revision,matrix,updated_at,updated_by)
 values(p_unit_id,next_revision,p_matrix,clock_timestamp(),auth.uid())
 on conflict(unit_id) do update set revision=excluded.revision,matrix=excluded.matrix,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'permission.leadership.defaults_staged','unit',p_unit_id,
 jsonb_build_object('revision',next_revision,'previous_matrix',old_matrix,'matrix',p_matrix,'enforced',false));
 return public.get_toolbox_leadership_permission_defaults(p_unit_id);
end;$$;
revoke all on function public.save_toolbox_leadership_permission_defaults(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_leadership_permission_defaults(uuid,integer,jsonb) to authenticated;
