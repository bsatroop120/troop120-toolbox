-- Extend the existing leadership matrix; legacy 8-column matrices retain their
-- approved defaults until explicitly saved. Existing feature release gates stay intact.
create or replace function toolbox_private.valid_leadership_permission_defaults(p_matrix jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare r text; f text; cell jsonb; permitted text[];
begin
 if p_matrix is null or jsonb_typeof(p_matrix)<>'object' or octet_length(p_matrix::text)>20000 then return false;end if;
 if (select count(*) from jsonb_object_keys(p_matrix))<>21 then return false;end if;
 foreach r in array array['adult-admin','adult-leader','parent','senior-patrol-leader','assistant-senior-patrol-leader','junior-assistant-scoutmaster','patrol-leader','assistant-patrol-leader','troop-guide','quartermaster','scribe','historian','librarian','instructor','chaplain-aide','den-chief','outdoor-ethics','webmaster','bugler','oa-representative','troop-member']::text[] loop
  if not (p_matrix ? r) or jsonb_typeof(p_matrix->r)<>'object' then return false;end if;
  if (select count(*) from jsonb_object_keys(p_matrix->r)) <> 8+(case when p_matrix->r ? 'advancement-planning' then 1 else 0 end)+(case when p_matrix->r ? 'historian' then 1 else 0 end) then return false;end if;
  if p_matrix->r ? 'advancement-planning' then
   if jsonb_typeof(p_matrix->r->'advancement-planning')<>'string' or p_matrix->r->>'advancement-planning' not in ('None','View') then return false;end if;
  end if;
  if p_matrix->r ? 'historian' then
   if jsonb_typeof(p_matrix->r->'historian')<>'string' or (p_matrix->r->>'historian' not in ('None','View','Edit','Manage')) or (r='parent' and p_matrix->r->>'historian' not in ('None','View')) then return false;end if;
  end if;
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


create or replace function toolbox_private.valid_adult_position_permissions(p_overrides jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if p_overrides is null or jsonb_typeof(p_overrides)<>'object' or octet_length(p_overrides::text)>12000 then return false;end if;
 return not exists(select 1 from jsonb_each(p_overrides) e
  where jsonb_typeof(e.value)<>'string' or not (
   (e.key in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate') and e.value#>>'{}' in ('None','View','Create','Edit','Manage'))
   or (split_part(e.key,':',1) in ('plc-agendas','meeting-plans','committee-minutes','reports','attendance','quartermaster','announcements','events','advancement','historian')
       and split_part(e.key,':',2) in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate')
       and e.key=split_part(e.key,':',1)||':'||split_part(e.key,':',2)
       and (e.value#>>'{}' in ('None','View') or (split_part(e.key,':',1) in ('attendance','quartermaster','announcements','events','historian') and e.value#>>'{}' in ('Edit','Manage')) or (split_part(e.key,':',1)='advancement' and e.value#>>'{}'='Manage')))
  ));
end;$$;

create or replace function public.get_toolbox_adult_position_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id;
 return jsonb_build_object('revision',coalesce(s.revision,0),'overrides',coalesce(s.overrides,'{}'::jsonb),'enforced_features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans')
 ||case when toolbox_private.lp_feature_released(p_unit_id,'reports') then jsonb_build_array('reports') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'attendance') then jsonb_build_array('attendance') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'quartermaster') then jsonb_build_array('quartermaster') else '[]'::jsonb end
 ||case when toolbox_private.lp_feature_released(p_unit_id,'announcements') then jsonb_build_array('announcements') else '[]'::jsonb end
 ||jsonb_build_array('events','advancement','historian'));
end;$$;

create or replace function public.save_toolbox_adult_position_permissions(p_unit_id uuid,p_expected_revision integer,p_overrides jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_revision<0 or not toolbox_private.valid_adult_position_permissions(p_overrides) then raise exception 'Invalid position permission settings';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if exists(select 1 from jsonb_object_keys(p_overrides) k(key)
  where split_part(k.key,':',1) in ('reports','attendance','quartermaster','announcements')
   and not toolbox_private.lp_feature_released(p_unit_id,split_part(k.key,':',1))) then raise exception 'Save existing Leadership Permissions before configuring reports, attendance, equipment or announcements';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id for update;
 if coalesce(s.revision,0)<>p_expected_revision then raise exception 'Position permissions changed; reopen settings';end if;
 if coalesce(s.overrides,'{}'::jsonb)=p_overrides then return public.get_toolbox_adult_position_permissions(p_unit_id);end if;
 insert into toolbox_private.adult_position_permission_settings(unit_id,revision,overrides,updated_by)
 values(p_unit_id,p_expected_revision+1,p_overrides,auth.uid())
 on conflict(unit_id) do update set revision=excluded.revision,overrides=excluded.overrides,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'permission.adult_positions.saved','unit',p_unit_id,jsonb_build_object('features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans','reports','attendance','quartermaster','announcements','events','advancement','historian'),'revision',p_expected_revision+1,'previous',coalesce(s.overrides,'{}'::jsonb),'overrides',p_overrides));
 return public.get_toolbox_adult_position_permissions(p_unit_id);
end;$$;


-- Separate feature resolution: do not alter the legacy eight-feature release gates.
create function toolbox_private.historian_default(p_role text)
returns text language sql immutable set search_path='' as $$
 select case p_role when 'adult-admin' then 'Manage' when 'adult-leader' then 'View' when 'historian' then 'Edit' else 'None' end;
$$;
create function toolbox_private.historian_rank(p_level text)
returns integer language sql immutable set search_path='' as $$
 select case p_level when 'Manage' then 3 when 'Edit' then 2 when 'View' then 1 else 0 end;
$$;
-- Use max across *all* independent active adult positions, including inherited
-- choices. A single explicit None must not override an independent grant.
create function toolbox_private.historian_access_level(p_unit_id uuid)
returns integer language sql stable security definer set search_path='' as $$
 select case when auth.uid() is null then 0
 when toolbox_private.has_site_admin_access(p_unit_id) then 3
 else coalesce((select max(case when x.relationship='adult' then
 coalesce((select max(least(x.base,case when s.overrides ? ('historian:'||c.code)
    then toolbox_private.historian_rank(s.overrides->>('historian:'||c.code)) else x.base end))
    from public.toolbox_adult_positions ap
    cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
    left join toolbox_private.adult_position_permission_settings s on s.unit_id=ap.unit_id
    where ap.unit_id=p_unit_id and ap.member_id=x.subject_id),x.base)
 when x.relationship='linked' then least(x.base,1)
 else x.base end)
 from (select a.*,toolbox_private.historian_rank(coalesce(r.matrix->a.role_code->>'historian',toolbox_private.historian_default(a.role_code))) as base
 from toolbox_private.lp_actor_rows(p_unit_id) a
 left join toolbox_private.leadership_permission_release r on r.unit_id=p_unit_id) x),0) end;
$$;
create function public.get_toolbox_historian_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('level',v,'can_view',v>=1,'can_edit',v>=2,'can_manage',v>=3)
 from (select toolbox_private.historian_access_level(p_unit_id) v) s;
$$;
revoke all on function toolbox_private.historian_default(text),toolbox_private.historian_rank(text),toolbox_private.historian_access_level(uuid),public.get_toolbox_historian_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_historian_access(uuid) to authenticated;
