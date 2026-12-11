-- Phase 1: independently configurable adult-position access to structured PLC minutes.
-- All omitted positions retain existing production behavior. No migration changes a unit's settings.
create function toolbox_private.valid_adult_position_permissions(p_overrides jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if p_overrides is null or jsonb_typeof(p_overrides)<>'object' or octet_length(p_overrides::text)>12000 then return false;end if;
 return not exists(select 1 from jsonb_each(p_overrides) e
  where e.key not in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate')
    or jsonb_typeof(e.value)<>'string' or e.value#>>'{}' not in ('None','View','Create','Edit','Manage'));
end;$$;
revoke all on function toolbox_private.valid_adult_position_permissions(jsonb) from public,anon,authenticated,service_role;

create table toolbox_private.adult_position_permission_settings (
 unit_id uuid primary key references public.units(id) on delete restrict,
 revision integer not null check(revision>0),
 overrides jsonb not null check(toolbox_private.valid_adult_position_permissions(overrides)),
 updated_at timestamptz not null default clock_timestamp(),
 updated_by uuid not null references public.profiles(id) on delete restrict
);
alter table toolbox_private.adult_position_permission_settings enable row level security;
revoke all on toolbox_private.adult_position_permission_settings from public,anon,authenticated,service_role;

create function public.get_toolbox_adult_position_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id;
 return jsonb_build_object('revision',coalesce(s.revision,0),'overrides',coalesce(s.overrides,'{}'::jsonb),'enforced_features',jsonb_build_array('plc-minutes'));
end;$$;
revoke all on function public.get_toolbox_adult_position_permissions(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_adult_position_permissions(uuid) to authenticated;

create function public.save_toolbox_adult_position_permissions(p_unit_id uuid,p_expected_revision integer,p_overrides jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s toolbox_private.adult_position_permission_settings%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_expected_revision is null or p_expected_revision<0 or not toolbox_private.valid_adult_position_permissions(p_overrides) then raise exception 'Invalid position permission settings';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into s from toolbox_private.adult_position_permission_settings where unit_id=p_unit_id for update;
 if coalesce(s.revision,0)<>p_expected_revision then raise exception 'Position permissions changed; reopen settings';end if;
 if coalesce(s.overrides,'{}'::jsonb)=p_overrides then return public.get_toolbox_adult_position_permissions(p_unit_id);end if;
 insert into toolbox_private.adult_position_permission_settings(unit_id,revision,overrides,updated_by)
 values(p_unit_id,p_expected_revision+1,p_overrides,auth.uid())
 on conflict(unit_id) do update set revision=excluded.revision,overrides=excluded.overrides,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 values(p_unit_id,auth.uid(),'permission.adult_positions.saved','unit',p_unit_id,jsonb_build_object('feature','plc-minutes','revision',p_expected_revision+1,'previous',coalesce(s.overrides,'{}'::jsonb),'overrides',p_overrides));
 return public.get_toolbox_adult_position_permissions(p_unit_id);
end;$$;
revoke all on function public.save_toolbox_adult_position_permissions(uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_toolbox_adult_position_permissions(uuid,integer,jsonb) to authenticated;

-- Maximum of independent active adult assignments. Account-level None remains a hard boundary.
-- Existing Scoutmaster management requires the old Edit/Manage account grant;
-- existing ASM/Treasurer creation requires the old View-or-higher account grant.
-- Explicit position settings authorize only this feature and never grant Site/Unit Admin.
create function toolbox_private.adult_plc_minutes_level(p_unit_id uuid)
returns integer language sql stable security invoker set search_path='' as $$
 with staff as (
  select x.subject_id,
   bool_or(not toolbox_private.lp_feature_released(p_unit_id,'plc-minutes') or coalesce(r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage'),false)) as can_view,
   bool_or(not toolbox_private.lp_feature_released(p_unit_id,'plc-minutes') or coalesce(r.matrix->x.role_code->>'plc-minutes' in ('Edit','Manage'),false)) as legacy_write
  from toolbox_private.lp_actor_rows(p_unit_id) x
  left join toolbox_private.leadership_permission_release r on r.unit_id=p_unit_id
  where x.relationship='adult' group by x.subject_id
 ), positions as (
  select distinct s.legacy_write,c.code
  from staff s join public.toolbox_adult_positions ap on ap.unit_id=p_unit_id and ap.member_id=s.subject_id
  cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
  where s.can_view
 )
 select coalesce(max(case cfg.overrides->>p.code
  when 'None' then 0 when 'View' then 1 when 'Create' then 2 when 'Edit' then 3 when 'Manage' then 4
  else case when p.code='scoutmaster' then case when p.legacy_write then 4 else 1 end when p.code in ('assistant-scoutmaster','treasurer') then 2 else 0 end end),0)
 from positions p left join toolbox_private.adult_position_permission_settings cfg on cfg.unit_id=p_unit_id;
$$;
revoke all on function toolbox_private.adult_plc_minutes_level(uuid) from public,anon,authenticated,service_role;

create or replace function toolbox_private.plc_minutes_allowed(p_unit_id uuid,p_status text,p_write boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) x where x.relationship='adult') then
  p_status in ('draft','returned','submitted','approved') and toolbox_private.adult_plc_minutes_level(p_unit_id)>=case when p_write then 3 else 1 end
 else coalesce((select
  (case when p_status='approved' then a.is_spl or a.is_aspl or a.is_scribe or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id)
   when p_status in ('draft','returned','submitted') then a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or a.is_asm or toolbox_private.plc_minutes_is_treasurer(p_unit_id,a.member_id) else false end)
  and (not p_write or (a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm))
  and (not toolbox_private.lp_feature_released(p_unit_id,'plc-minutes') or exists(
    select 1 from toolbox_private.leadership_permission_release r
    cross join lateral toolbox_private.lp_actor_rows(p_unit_id) x
    where r.unit_id=p_unit_id and 'plc-minutes'=any(r.enabled_features)
      and x.subject_id=a.member_id and x.relationship in ('self','adult')
      and case when not p_write then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      when a.is_pl and x.role_code='patrol-leader' then r.matrix->x.role_code->>'plc-minutes' in ('View','Edit','Manage')
      else r.matrix->x.role_code->>'plc-minutes' in ('Edit','Manage') end))
 from toolbox_private.plc_role_access(p_unit_id) a),false) end;
$$;

create or replace function toolbox_private.plc_adult_creator_allowed(p_unit_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select toolbox_private.adult_plc_minutes_level(p_unit_id)>=2;
$$;

create or replace function public.get_toolbox_plc_role_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('member_id',member_id,
   'can_view',toolbox_private.plc_minutes_allowed(p_unit_id,'draft',false),
   'can_create',(toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) or toolbox_private.plc_adult_creator_allowed(p_unit_id)),
   'can_review',is_spl and toolbox_private.plc_minutes_allowed(p_unit_id,'submitted',true),
   'can_edit_shared',((is_spl or is_aspl) and toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) or toolbox_private.adult_plc_minutes_level(p_unit_id)>=3),
   'can_reopen',(is_spl and toolbox_private.plc_minutes_allowed(p_unit_id,'approved',true) or toolbox_private.adult_plc_minutes_level(p_unit_id)>=4),'is_sm',is_sm,'is_asm',is_asm)
   from toolbox_private.plc_role_access(p_unit_id)),
   jsonb_build_object('member_id',null,'can_view',false,'can_create',false,'can_review',false,'can_edit_shared',false,'can_reopen',false,'is_sm',false,'is_asm',false));
$$;

create or replace function public.save_structured_plc_minutes(p_unit_id uuid,p_id uuid,p_agenda_id text,p_meeting_date date,p_content jsonb,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not (toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) or toolbox_private.plc_adult_creator_allowed(p_unit_id)) then raise exception 'PLC minutes edit access required';end if;
 if p_content is null or jsonb_typeof(p_content)<>'object' or octet_length(p_content::text)>500000 or p_meeting_date is null
   or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid minutes fields';end if;
 if p_id is null then
   if not(a.is_spl or a.is_aspl or a.is_scribe or a.is_pl or a.is_sm or toolbox_private.plc_adult_creator_allowed(p_unit_id)) or p_expected_version<>0 then raise exception 'PLC minutes create access required';end if;
   insert into toolbox_private.plc_minutes_documents(unit_id,creator_member_id,agenda_id,meeting_date,content)
    values(p_unit_id,a.member_id,p_agenda_id,p_meeting_date,p_content) returning * into d;
 else
   select * into d from toolbox_private.plc_minutes_documents where id=p_id and unit_id=p_unit_id and deleted_at is null for update;
   if not found or d.version<>p_expected_version then raise exception 'Minutes changed; reopen before saving';end if;
   if not ((toolbox_private.plc_minutes_allowed(p_unit_id,d.status,true) and ((d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_aspl or toolbox_private.adult_plc_minutes_level(p_unit_id)>=3)) or (d.status='submitted' and a.is_spl))) or (toolbox_private.plc_adult_creator_allowed(p_unit_id) and d.status in ('draft','returned') and d.creator_member_id=a.member_id)) then raise exception 'PLC minutes edit access required';end if;
   if d.agenda_id is distinct from p_agenda_id then raise exception 'Agenda cannot be changed';end if;
   update toolbox_private.plc_minutes_documents set content=p_content,meeting_date=p_meeting_date,version=version+1,updated_at=clock_timestamp() where id=d.id returning * into d;
 end if;
 return to_jsonb(d);
end;$$;

create or replace function public.transition_structured_plc_minutes(p_unit_id uuid,p_id uuid,p_expected_version integer,p_action text,p_comment text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record; d toolbox_private.plc_minutes_documents%rowtype; next_status text;
begin
 perform 1 from public.units where id=p_unit_id for no key update;
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found or not (toolbox_private.plc_minutes_allowed(p_unit_id,'draft',true) or toolbox_private.plc_adult_creator_allowed(p_unit_id)) then raise exception 'PLC minutes access required';end if;
 select * into d from toolbox_private.plc_minutes_documents where unit_id=p_unit_id and id=p_id and deleted_at is null for update;
 if not found or d.version<>p_expected_version then raise exception 'Minutes changed; reopen before saving';end if;
 if not (toolbox_private.plc_minutes_allowed(p_unit_id,d.status,true) or (toolbox_private.plc_adult_creator_allowed(p_unit_id) and p_action='submit' and d.status in ('draft','returned') and d.creator_member_id=a.member_id)) then raise exception 'PLC minutes transition not permitted';end if;
 if char_length(coalesce(p_comment,''))>4000 then raise exception 'Comment too long';end if;
 if p_action='submit' and d.status in ('draft','returned') and (d.creator_member_id=a.member_id or a.is_spl or a.is_aspl or toolbox_private.adult_plc_minutes_level(p_unit_id)>=3) then next_status:='submitted';
 elsif p_action='approve' and d.status='submitted' and a.is_spl then next_status:='approved';
 elsif p_action='return' and d.status='submitted' and a.is_spl then next_status:='returned';
 elsif p_action='reopen' and d.status='approved' and (a.is_spl or toolbox_private.adult_plc_minutes_level(p_unit_id)>=4) then next_status:='returned';
 elsif p_action='delete' and ((d.status in ('draft','returned') and ((d.creator_member_id=a.member_id and not exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id) x where x.relationship='adult')) or a.is_spl or toolbox_private.adult_plc_minutes_level(p_unit_id)>=4)) or (d.status='approved' and toolbox_private.adult_plc_minutes_level(p_unit_id)>=4 and length(btrim(coalesce(p_comment,'')))>0)) then next_status:=d.status;
 else raise exception 'PLC minutes transition not permitted';end if;
 update toolbox_private.plc_minutes_documents set status=next_status,review_comment=nullif(btrim(coalesce(p_comment,'')),''),
   deleted_at=case when p_action='delete' then clock_timestamp() else deleted_at end,
   version=version+1,updated_at=clock_timestamp() where id=d.id returning * into d;
 insert into toolbox_private.plc_minutes_revisions(unit_id,minutes_id,version,status,snapshot,action,actor,comment)
   values(p_unit_id,d.id,d.version,d.status,to_jsonb(d),p_action,auth.uid(),d.review_comment);
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(p_unit_id,auth.uid(),'plc_minutes.'||p_action,'plc_minutes',d.id);
 return to_jsonb(d);
end;$$;

create or replace function public.get_plc_participation_data(p_unit_id uuid,p_minutes_id uuid,p_patrol_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; own_patrol uuid; meeting_status text;
begin
 select * into a from toolbox_private.plc_role_access(p_unit_id);
 if not found then raise exception 'PLC report access required';end if;
 select d.status into meeting_status from toolbox_private.plc_minutes_documents d where d.unit_id=p_unit_id and d.id=p_minutes_id and d.deleted_at is null;
 if not found then raise exception 'PLC report access required';end if;
 if not toolbox_private.plc_minutes_allowed(p_unit_id,meeting_status,false) and not (meeting_status<>'approved' and (
  (a.is_spl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'senior-patrol-leader',null)) or
  (a.is_aspl and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'assistant-senior-patrol-leader',null)) or
  (a.is_pl and p_patrol_id is not null and toolbox_private.lp_report_can_submit(p_unit_id,a.member_id,'patrol-leader',p_patrol_id)))) then raise exception 'PLC report access required';end if;
 if not(a.is_spl or a.is_aspl or a.is_scribe or toolbox_private.adult_plc_minutes_level(p_unit_id)>=1) then
  if not a.is_pl or p_patrol_id is null then raise exception 'Patrol report access required';end if;
  select pm.patrol_id into own_patrol from public.patrol_members pm join public.patrols p on p.unit_id=pm.unit_id and p.id=pm.patrol_id and p.active
   where pm.unit_id=p_unit_id and pm.member_id=a.member_id and pm.patrol_position='patrol-leader';
  if own_patrol is distinct from p_patrol_id then raise exception 'Patrol report access required';end if;
 end if;
 return toolbox_private.plc_participation_data(p_unit_id,p_minutes_id,p_patrol_id);
end;$$;
