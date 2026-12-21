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
  if (select count(*) from jsonb_object_keys(p_matrix->r)) not in (8,9) then return false;end if;
  if p_matrix->r ? 'advancement-planning' then
   if jsonb_typeof(p_matrix->r->'advancement-planning')<>'string' or p_matrix->r->>'advancement-planning' not in ('None','View') then return false;end if;
  elsif (select count(*) from jsonb_object_keys(p_matrix->r))<>8 then return false;end if;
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

create function toolbox_private.advancement_planning_default(p_role text)
returns text language sql immutable set search_path='' as $$
 select case when p_role in ('adult-admin','adult-leader','senior-patrol-leader','assistant-senior-patrol-leader','junior-assistant-scoutmaster','patrol-leader','assistant-patrol-leader','troop-guide','instructor') then 'View' else 'None' end;
$$;

create function public.can_read_toolbox_advancement_planning(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(toolbox_private.has_site_admin_access(p_unit_id),false) or exists(
  select 1 from toolbox_private.lp_actor_rows(p_unit_id) a
  left join toolbox_private.leadership_permission_release r on r.unit_id=p_unit_id
  where coalesce(r.matrix->a.role_code->>'advancement-planning',toolbox_private.advancement_planning_default(a.role_code))='View');
$$;

-- Only current, verified snapshots; do not return member BSA IDs, birthdates,
-- CSV text, merit badges, workbook notes or snapshots from an earlier report.
create function public.get_toolbox_advancement_planning(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.can_read_toolbox_advancement_planning(p_unit_id) then raise exception 'Advancement Planning access required';end if;
 select jsonb_build_object('uploaded_at',r.uploaded_at,'scouts',coalesce((
  select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'patrol',coalesce(p.name,'Unassigned'),
   'current_report',true,'snapshot',jsonb_build_object('rank_rows',coalesce((
    select jsonb_agg(x) from jsonb_array_elements(a.snapshot->'rank_rows') x
    where x->>0 in ('Scout','Tenderfoot','Second Class','First Class','Star','Life','Eagle')
      and (x->>0 in ('Scout','Tenderfoot','Second Class','First Class') or x->>1='')), '[]'::jsonb),
    'badge_rows','[]'::jsonb,'current_rank',a.snapshot->'current_rank')) order by m.display_name,m.id)
  from public.toolbox_scoutbook_advancement a
  join public.members m on m.unit_id=a.unit_id and m.id=a.scout_id and m.active and m.member_type='youth'
  join toolbox_private.scoutbook_verified_matches v on v.unit_id=a.unit_id and v.scout_id=a.scout_id and v.bsa_id=a.bsa_id
  left join public.patrol_members pm on pm.unit_id=m.unit_id and pm.member_id=m.id
  left join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
  where a.unit_id=p_unit_id and a.report_id=r.id), '[]'::jsonb),
  'active_count',(select count(*) from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='youth'))
 into result from public.toolbox_scoutbook_reports r where r.unit_id=p_unit_id;
 return coalesce(result,jsonb_build_object('uploaded_at',null,'scouts','[]'::jsonb,'active_count',0));
end;$$;
revoke all on function toolbox_private.advancement_planning_default(text),public.can_read_toolbox_advancement_planning(uuid),public.get_toolbox_advancement_planning(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_read_toolbox_advancement_planning(uuid),public.get_toolbox_advancement_planning(uuid) to authenticated;
