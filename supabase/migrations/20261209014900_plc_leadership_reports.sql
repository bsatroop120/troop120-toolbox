-- Report defaults and per-meeting settings are private and versioned.
create function toolbox_private.plc_report_defaults() returns jsonb language sql immutable set search_path='' as $$
 select '{"expected_positions":["senior-patrol-leader","assistant-senior-patrol-leader","troop-guide","quartermaster","scribe","historian","librarian","chaplain-aide","instructor","den-chief","outdoor-ethics","webmaster","bugler","oa-representative","junior-assistant-scoutmaster","patrol-leader","assistant-patrol-leader"],"deadline_days":1,"reminder_days":2,"templates":{"troop":["Leadership Performance & Progress","Challenges & Concerns","Plans & Recommendations"],"patrol":["Challenges & Concerns","Additional Achievements","Plans & Recommendations"],"equipment":["Equipment & Supply Needs","Additional Concerns","Plans & Recommendations"],"general":["Performance & Progress","Challenges & Concerns","Plans & Recommendations"]}}'::jsonb
$$;
create table toolbox_private.plc_report_config(
 unit_id uuid primary key references public.units(id) on delete restrict,
 settings jsonb not null check(jsonb_typeof(settings)='object'),
 version integer not null default 1 check(version>0)
);
create table toolbox_private.plc_report_meeting_config(
 minutes_id uuid primary key references toolbox_private.plc_minutes_documents(id) on delete restrict,
 unit_id uuid not null references public.units(id) on delete restrict,
 settings jsonb not null check(jsonb_typeof(settings)='object'),
 due_on date not null,
 overridden boolean not null default false,
 version integer not null default 1 check(version>0)
);
alter table toolbox_private.plc_report_config enable row level security;
alter table toolbox_private.plc_report_meeting_config enable row level security;
revoke all on toolbox_private.plc_report_config,toolbox_private.plc_report_meeting_config from public,anon,authenticated,service_role;
create function toolbox_private.capture_plc_report_config() returns trigger language plpgsql security definer set search_path='' as $$
declare c jsonb;
begin
 if tg_op='INSERT' then
  select settings into c from toolbox_private.plc_report_config where unit_id=new.unit_id;
  c:=coalesce(c,toolbox_private.plc_report_defaults());
  insert into toolbox_private.plc_report_meeting_config(minutes_id,unit_id,settings,due_on)
   values(new.id,new.unit_id,c,new.meeting_date-(c->>'deadline_days')::integer);
 elsif old.meeting_date is distinct from new.meeting_date then
  update toolbox_private.plc_report_meeting_config set due_on=case when overridden then least(due_on,new.meeting_date) else new.meeting_date-(settings->>'deadline_days')::integer end,version=version+1
   where unit_id=new.unit_id and minutes_id=new.id;
 end if;
 return new;
end;$$;
create trigger plc_capture_report_config after insert or update of meeting_date on toolbox_private.plc_minutes_documents for each row execute function toolbox_private.capture_plc_report_config();
insert into toolbox_private.plc_report_meeting_config(minutes_id,unit_id,settings,due_on)
 select id,unit_id,toolbox_private.plc_report_defaults(),meeting_date-1 from toolbox_private.plc_minutes_documents;
create function public.get_plc_report_settings(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c toolbox_private.plc_report_config%rowtype;
begin
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into c from toolbox_private.plc_report_config where unit_id=p_unit_id;
 return jsonb_build_object('config',coalesce(c.settings,toolbox_private.plc_report_defaults()),'version',coalesce(c.version,0),
 'positions',toolbox_private.plc_report_defaults()->'expected_positions','meetings',coalesce((
 select jsonb_agg(jsonb_build_object('id',d.id,'meeting_date',d.meeting_date,'due_on',m.due_on,'version',m.version) order by d.meeting_date)
 from toolbox_private.plc_minutes_documents d join toolbox_private.plc_report_meeting_config m on m.minutes_id=d.id and m.unit_id=d.unit_id
 where d.unit_id=p_unit_id and d.deleted_at is null and d.status<>'approved' and d.meeting_date>=(now() at time zone 'America/New_York')::date),'[]'::jsonb));
end;$$;
create function public.save_plc_report_settings(p_unit_id uuid,p_expected_version integer,p_config jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c toolbox_private.plc_report_config%rowtype; k text; q jsonb;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 if p_expected_version is null or jsonb_typeof(p_config) is distinct from 'object' or octet_length(p_config::text)>16000
 or jsonb_typeof(p_config->'expected_positions') is distinct from 'array' or jsonb_typeof(p_config->'templates') is distinct from 'object'
 or coalesce(p_config->>'deadline_days','') !~ '^(0|[1-9][0-9]?)$' or coalesce(p_config->>'reminder_days','') !~ '^(0|[1-9][0-9]?)$' then raise exception 'Invalid report settings';end if;
 if (p_config->>'deadline_days')::integer>30 or (p_config->>'reminder_days')::integer>30
 or exists(select 1 from jsonb_array_elements(p_config->'expected_positions') v where not ((toolbox_private.plc_report_defaults()->'expected_positions') @> jsonb_build_array(v)))
 or jsonb_array_length(p_config->'expected_positions')<>(select count(distinct v) from jsonb_array_elements(p_config->'expected_positions') v)
 then raise exception 'Invalid report settings';end if;
 foreach k in array array['troop','patrol','equipment','general'] loop
  q:=p_config->'templates'->k;
  if jsonb_typeof(q) is distinct from 'array' then raise exception 'Invalid report questions';end if;
  if jsonb_array_length(q)<>3 or exists(select 1 from jsonb_array_elements(q) v where jsonb_typeof(v)<>'string' or char_length(btrim(v#>>'{}')) not between 1 and 160) then raise exception 'Invalid report questions';end if;
 end loop;
 select * into c from toolbox_private.plc_report_config where unit_id=p_unit_id for update;
 if coalesce(c.version,0)<>p_expected_version then raise exception 'Report settings changed; reload';end if;
 insert into toolbox_private.plc_report_config(unit_id,settings) values(p_unit_id,jsonb_build_object(
 'expected_positions',p_config->'expected_positions','deadline_days',(p_config->>'deadline_days')::integer,'reminder_days',(p_config->>'reminder_days')::integer,
 'templates',(select jsonb_object_agg(key,value) from jsonb_each(p_config->'templates') where key in ('troop','patrol','equipment','general'))))
 on conflict(unit_id) do update set settings=excluded.settings,version=toolbox_private.plc_report_config.version+1;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'plc_report.settings_saved','plc_report_config',p_unit_id);
 return public.get_plc_report_settings(p_unit_id);
end;$$;
create function public.save_plc_report_deadline(p_unit_id uuid,p_minutes_id uuid,p_expected_version integer,p_due_on date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 if not coalesce(toolbox_private.has_staff_access(p_unit_id,true),false) then raise exception 'Administrator access required';end if;
 select * into d from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=p_minutes_id and deleted_at is null for update;
 if not found or d.status='approved' or d.meeting_date<(now() at time zone 'America/New_York')::date or p_due_on is null or p_due_on not between d.meeting_date-30 and d.meeting_date then raise exception 'Deadline cannot be changed';end if;
 update toolbox_private.plc_report_meeting_config set due_on=p_due_on,overridden=true,version=version+1
 where unit_id=p_unit_id and minutes_id=p_minutes_id and version=p_expected_version;
 if not found then raise exception 'Report deadline changed; reload';end if;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'plc_report.deadline_saved','plc_minutes',p_minutes_id);
 return public.get_plc_report_settings(p_unit_id);
end;$$;
revoke all on function toolbox_private.plc_report_defaults(),toolbox_private.capture_plc_report_config(),public.get_plc_report_settings(uuid),public.save_plc_report_settings(uuid,integer,jsonb),public.save_plc_report_deadline(uuid,uuid,integer,date) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_report_settings(uuid),public.save_plc_report_settings(uuid,integer,jsonb),public.save_plc_report_deadline(uuid,uuid,integer,date) to authenticated;

-- Structured PLC reports coexist with the legacy monthly report archive.
create table toolbox_private.plc_reports (
 id uuid primary key default gen_random_uuid(),
 unit_id uuid not null references public.units(id) on delete restrict,
 minutes_id uuid not null references toolbox_private.plc_minutes_documents(id) on delete restrict,
 owner_member_id uuid not null,
 position_code text not null,
 patrol_id uuid,
 questions jsonb not null check(jsonb_typeof(questions)='array' and jsonb_array_length(questions)=3),
 first_submitted_at timestamptz,
 submitted_after_deadline boolean not null default false,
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
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'meeting_date',d.meeting_date,'status',d.status,'version',d.version,'due_on',c.due_on,'templates',c.settings->'templates','reminder_days',c.settings->'reminder_days',
 'missing_expected',coalesce((select jsonb_agg(x.position_code order by x.position_code) from toolbox_private.leadership_report_assignments(p_unit_id) x
 where x.owner_member_id=a.member_id and toolbox_private.lp_report_can_submit(p_unit_id,x.owner_member_id,x.position_code,x.patrol_id)
 and (c.settings->'expected_positions') @> jsonb_build_array(x.position_code)
 and not exists(select 1 from toolbox_private.plc_reports pr where pr.minutes_id=d.id and pr.owner_member_id=x.owner_member_id and pr.position_code=x.position_code and pr.patrol_id is not distinct from x.patrol_id and pr.submitted)),'[]'::jsonb)) order by d.meeting_date desc,d.created_at desc)
  from toolbox_private.plc_minutes_documents d join toolbox_private.plc_report_meeting_config c on c.minutes_id=d.id and c.unit_id=d.unit_id where d.unit_id=p_unit_id and d.deleted_at is null),'[]'::jsonb);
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
declare a record; d toolbox_private.plc_minutes_documents%rowtype; r toolbox_private.plc_reports%rowtype; allowed boolean; submitting boolean; cfg toolbox_private.plc_report_meeting_config%rowtype; labels jsonb;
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
 select exists(select 1 from toolbox_private.leadership_report_assignments(p_unit_id) x where x.owner_member_id=a.member_id and x.position_code=p_position_code and x.patrol_id is not distinct from p_patrol_id) into allowed;
 select * into strict cfg from toolbox_private.plc_report_meeting_config where unit_id=p_unit_id and minutes_id=p_minutes_id;
 labels:=cfg.settings->'templates'->(case when p_position_code in ('senior-patrol-leader','assistant-senior-patrol-leader') then 'troop' when p_position_code='patrol-leader' then 'patrol' when p_position_code='quartermaster' then 'equipment' else 'general' end);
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
  insert into toolbox_private.plc_reports(unit_id,minutes_id,owner_member_id,position_code,patrol_id,questions,answers,submitted,late,first_submitted_at,submitted_after_deadline)
    values(p_unit_id,p_minutes_id,a.member_id,p_position_code,p_patrol_id,labels,p_answers,submitting,d.status='approved',case when submitting then clock_timestamp() end,submitting and (now() at time zone 'America/New_York')::date>cfg.due_on) returning * into r;
 else
  update toolbox_private.plc_reports set answers=p_answers,submitted=submitting,late=late or d.status='approved',first_submitted_at=case when submitting then coalesce(first_submitted_at,clock_timestamp()) else null end,submitted_after_deadline=case when submitting and first_submitted_at is null then (now() at time zone 'America/New_York')::date>cfg.due_on else submitted_after_deadline end,version=version+1,updated_at=clock_timestamp() where id=r.id returning * into r;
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

create function public.get_plc_report_checklist(p_unit_id uuid,p_minutes_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d toolbox_private.plc_minutes_documents%rowtype; c toolbox_private.plc_report_meeting_config%rowtype;
begin
 select * into d from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=p_minutes_id and deleted_at is null;
 if not found or not toolbox_private.plc_minutes_allowed(p_unit_id,d.status,false) then raise exception 'PLC minutes access required';end if;
 select * into strict c from toolbox_private.plc_report_meeting_config where unit_id=p_unit_id and minutes_id=p_minutes_id;
 return jsonb_build_object('due_on',c.due_on,'archived',d.status='approved','positions',case when d.status='approved' then '[]'::jsonb else coalesce((
 select jsonb_agg(jsonb_build_object('position_code',a.position_code,'owner_name',a.owner_name,'patrol_name',a.patrol_name,'submitted',coalesce(r.submitted,false),'after_deadline',coalesce(r.submitted_after_deadline,false)) order by a.position_code,a.patrol_name,a.owner_name)
 from toolbox_private.leadership_report_assignments(p_unit_id) a
 left join toolbox_private.plc_reports r on r.unit_id=p_unit_id and r.minutes_id=p_minutes_id and r.owner_member_id=a.owner_member_id and r.position_code=a.position_code and r.patrol_id is not distinct from a.patrol_id
 where (c.settings->'expected_positions') @> jsonb_build_array(a.position_code)),'[]'::jsonb) end);
end;$$;
revoke all on function public.get_plc_report_checklist(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_plc_report_checklist(uuid,uuid) to authenticated;
