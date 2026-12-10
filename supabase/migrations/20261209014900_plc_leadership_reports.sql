-- Structured PLC reports coexist with the legacy monthly report archive.
create table toolbox_private.plc_reports (
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 minutes_id uuid not null references toolbox_private.plc_minutes_documents(id) on delete restrict,
 owner_member_id uuid not null,
 position_code text not null,
 patrol_id uuid,
 answers jsonb not null check(jsonb_typeof(answers)='array' and octet_length(answers::text)<=50000),
 submitted boolean not null default false,
 late boolean not null default false,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 foreign key(unit_id,owner_member_id) references public.members(unit_id,id) on delete restrict,
 foreign key(unit_id,patrol_id) references public.patrols(unit_id,id) on delete restrict,
 unique nulls not distinct(unit_id,minutes_id,owner_member_id,position_code,patrol_id)
);
create table toolbox_private.plc_report_snapshots (
 id bigint generated always as identity primary key,
 unit_id uuid not null references public.units(id) on delete restrict,
 minutes_id uuid not null references toolbox_private.plc_minutes_documents(id) on delete restrict,
 minutes_version integer not null,
 report_id uuid not null references toolbox_private.plc_reports(id) on delete restrict,
 snapshot jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(minutes_id,minutes_version,report_id)
);
alter table toolbox_private.plc_reports enable row level security;
alter table toolbox_private.plc_report_snapshots enable row level security;
revoke all on toolbox_private.plc_reports,toolbox_private.plc_report_snapshots from public,anon,authenticated,service_role;

-- Assigned report authors need meeting choices without receiving minutes content.
create function public.list_plc_report_meetings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not exists(select 1 from toolbox_private.leadership_report_assignments(p_unit_id) x where x.owner_member_id=a.member_id and toolbox_private.lp_report_can_submit(p_unit_id,x.owner_member_id,x.position_code,x.patrol_id)) then raise exception 'Current leadership assignment required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'meeting_date',d.meeting_date,'status',d.status,'version',d.version) order by d.meeting_date desc,d.created_at desc)
  from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.deleted_at is null),'[]'::jsonb);
end;$$;
revoke all on function public.list_plc_report_meetings(uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_plc_report_meetings(uuid) to authenticated;

create function public.get_structured_plc_reports(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 return coalesce((select jsonb_agg(to_jsonb(r)||jsonb_build_object('owner_name',m.display_name) order by r.position_code,r.created_at)
  from toolbox_private.plc_reports r join toolbox_private.plc_minutes_documents d on d.id=r.minutes_id and d.unit_id=r.unit_id
  join public.members m on m.unit_id=r.unit_id and m.id=r.owner_member_id
  where r.unit_id=p_unit_id and r.minutes_id=p_minutes_id and d.deleted_at is null
    and ((r.owner_member_id=a.member_id and toolbox_private.can_read_leadership_report_entry(p_unit_id,r.owner_member_id,r.position_code,r.patrol_id,r.submitted)) or (r.submitted and toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false)))),'[]'::jsonb);
end;$$;

create function public.save_structured_plc_report(p_unit_id uuid,p_minutes_id uuid,p_position_code text,p_patrol_id uuid,p_answers jsonb,p_expected_version integer,p_submit boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype; r toolbox_private.plc_reports%rowtype; allowed boolean; submitting boolean;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 select * into d from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=p_minutes_id and deleted_at is null for update;
 if not found then raise exception 'PLC minutes unavailable';end if;
 if p_position_code is null or p_submit is null or p_expected_version is null or p_expected_version<0
   or jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers)<>3 or octet_length(p_answers::text)>50000
   or exists(select 1 from jsonb_array_elements(p_answers) q where jsonb_typeof(q)<>'object'
     or jsonb_typeof(q->'text') is distinct from 'string' or char_length(q->>'text')>4000
     or jsonb_typeof(q->'nothingToReport') is distinct from 'boolean') then raise exception 'Invalid report fields';end if;
 select exists(select 1 from public.toolbox_scout_responsibilities s where s.unit_id=p_unit_id and s.member_id=a.member_id
   and (s.position_code=p_position_code or p_position_code=any(s.extra_position_codes))) into allowed;
 if p_position_code='patrol-leader' then
  select exists(select 1 from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
   where pm.unit_id=p_unit_id and pm.member_id=a.member_id and pm.patrol_id=p_patrol_id and pm.patrol_position='patrol-leader') into allowed;
 elsif p_patrol_id is not null then allowed:=false;end if;
 if not allowed or not toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,p_position_code,p_patrol_id) then raise exception 'Current position assignment required';end if;
 select * into r from toolbox_private.plc_reports where unit_id=p_unit_id and minutes_id=p_minutes_id and owner_member_id=a.member_id
   and position_code=p_position_code and patrol_id is not distinct from p_patrol_id for update;
 if found then
  if r.version<>p_expected_version then raise exception 'Report changed; refresh before saving';end if;
  if d.status='approved' and r.submitted then raise exception 'Approved report is frozen';end if;
  submitting:=r.submitted or p_submit;
 else
  if p_expected_version<>0 then raise exception 'Report changed; refresh before saving';end if;
  submitting:=p_submit;
 end if;
 if submitting and not exists(select 1 from jsonb_array_elements(p_answers) q where length(btrim(q->>'text'))>0 or (q->>'nothingToReport')::boolean)
   then raise exception 'A written response or Nothing to Report is required';end if;
 if r.id is null then
  insert into toolbox_private.plc_reports(unit_id,minutes_id,owner_member_id,position_code,patrol_id,answers,submitted,late)
    values(p_unit_id,p_minutes_id,a.member_id,p_position_code,p_patrol_id,p_answers,submitting,d.status='approved') returning * into r;
 else
  update toolbox_private.plc_reports set answers=p_answers,submitted=submitting,late=late or d.status='approved',version=version+1,updated_at=clock_timestamp() where id=r.id returning * into r;
 end if;
 return to_jsonb(r);
end;$$;

-- No historical inventory state is inferred: current exceptions and recorded
-- additions/archives are returned separately, with the recorded note if any.
create function toolbox_private.plc_equipment_data(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_meeting_date date; prior_date date; exceptions jsonb; changes jsonb;
begin
 select d.meeting_date into v_meeting_date from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC minutes unavailable';end if;
 select max(d.meeting_date) into prior_date from toolbox_private.plc_minutes_documents d
  where d.unit_id=p_unit_id and d.deleted_at is null and d.meeting_date<v_meeting_date;
 -- Use current hybrid assets; individual checkout identities stay private.
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',g.name,'asset_tag',i.asset_id,'condition',i.condition,'status',i.status,
   'assigned_to',case when c.recipient_type in ('patrol','event') then c.recipient_name when c.id is not null then 'Individual checkout' end,
   'checked_out_at',c.checkout_at) order by lower(g.name),i.asset_id),'[]'::jsonb)
 into exceptions from toolbox_private.qm_assets i join toolbox_private.qm_groups g on g.unit_id=i.unit_id and g.id=i.group_id
 left join toolbox_private.qm_checkouts c on c.unit_id=i.unit_id and c.asset_uuid=i.id and c.closed_at is null
 where i.unit_id=p_unit_id and i.status<>'retired' and (i.condition in ('poor','broken') or i.status in ('needs-repair','missing','checked-out'));
 select coalesce(jsonb_agg(jsonb_build_object('item_id',h.asset_uuid,'name',g.name,'action',h.action,'date',h.occurred_at,'asset_tag',i.asset_id) order by h.occurred_at,h.id),'[]'::jsonb)
 into changes from toolbox_private.qm_history h join toolbox_private.qm_assets i on i.unit_id=h.unit_id and i.id=h.asset_uuid
 join toolbox_private.qm_groups g on g.unit_id=i.unit_id and g.id=i.group_id
 where h.unit_id=p_unit_id and prior_date is not null
  and (h.occurred_at at time zone 'America/New_York')::date>prior_date and (h.occurred_at at time zone 'America/New_York')::date<=v_meeting_date
  and h.action in ('added','retire','restored');
 return jsonb_build_object('as_of',clock_timestamp(),'prior_meeting_date',prior_date,'current_exceptions',exceptions,'changes',changes,
   'changes_available',prior_date is not null);
end;$$;
revoke all on function toolbox_private.plc_equipment_data(uuid,uuid) from public,anon,authenticated,service_role;
create function public.get_plc_equipment_data(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; qm boolean;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 select exists(select 1 from public.toolbox_scout_responsibilities s where s.unit_id=p_unit_id and s.member_id=a.member_id
  and (s.position_code='quartermaster' or 'quartermaster'=any(s.extra_position_codes))) into qm;
 if not exists(select 1 from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null and (toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false) or (d.status<>'approved' and qm and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'quartermaster',null)))) then raise exception 'PLC report access required';end if;
 return toolbox_private.plc_equipment_data(p_unit_id,p_minutes_id);
end;$$;
revoke all on function public.get_plc_equipment_data(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_equipment_data(uuid,uuid) to authenticated;

create function toolbox_private.snapshot_plc_reports_on_approval()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.action='approve' then
  insert into toolbox_private.plc_report_snapshots(unit_id,minutes_id,minutes_version,report_id,snapshot)
   select r.unit_id,r.minutes_id,new.version,r.id,to_jsonb(r)||jsonb_build_object('owner_name',m.display_name,
    'equipment_data',case when r.position_code='quartermaster' then toolbox_private.plc_equipment_data(r.unit_id,r.minutes_id) else null end)
   from toolbox_private.plc_reports r join public.members m on m.unit_id=r.unit_id and m.id=r.owner_member_id
   where r.unit_id=new.unit_id and r.minutes_id=new.minutes_id and r.submitted and not r.late;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.snapshot_plc_reports_on_approval() from public,anon,authenticated,service_role;
create trigger plc_report_snapshot_after_approval after insert on toolbox_private.plc_minutes_revisions for each row execute function toolbox_private.snapshot_plc_reports_on_approval();

create function public.get_structured_plc_report_snapshots(p_unit_id uuid,p_minutes_id uuid,p_minutes_version integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 return coalesce((select jsonb_agg(s.snapshot order by s.report_id) from toolbox_private.plc_report_snapshots s
  where s.unit_id=p_unit_id and s.minutes_id=p_minutes_id and s.minutes_version=p_minutes_version
   and ((s.snapshot->>'owner_member_id'=a.member_id::text and toolbox_private.can_read_leadership_report_entry(p_unit_id,a.member_id,s.snapshot->>'position_code',nullif(s.snapshot->>'patrol_id','')::uuid,true)) or toolbox_private.plc_minutes_allowed(p_unit_id,'approved',false))),'[]'::jsonb);
end;$$;
revoke all on function public.get_structured_plc_reports(uuid,uuid),public.save_structured_plc_report(uuid,uuid,text,uuid,jsonb,integer,boolean),public.get_structured_plc_report_snapshots(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_structured_plc_reports(uuid,uuid),public.save_structured_plc_report(uuid,uuid,text,uuid,jsonb,integer,boolean),public.get_structured_plc_report_snapshots(uuid,uuid,integer) to authenticated;
