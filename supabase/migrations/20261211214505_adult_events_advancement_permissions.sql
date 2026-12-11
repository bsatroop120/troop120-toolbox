-- Phase 5: adult position caps for event administration and advancement.
-- Ordinary calendar participation, personal RSVP and packing checks, family
-- workbook edits, Scout positions and separate source integrations remain intact.
-- No production settings or member data is modified.

create or replace function toolbox_private.valid_adult_position_permissions(p_overrides jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
begin
 if p_overrides is null or jsonb_typeof(p_overrides)<>'object' or octet_length(p_overrides::text)>12000 then return false;end if;
 return not exists(select 1 from jsonb_each(p_overrides) e
  where jsonb_typeof(e.value)<>'string' or not (
   (e.key in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate') and e.value#>>'{}' in ('None','View','Create','Edit','Manage'))
   or (split_part(e.key,':',1) in ('plc-agendas','meeting-plans','committee-minutes','reports','attendance','quartermaster','announcements','events','advancement')
       and split_part(e.key,':',2) in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve','secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate')
       and e.key=split_part(e.key,':',1)||':'||split_part(e.key,':',2)
       and (e.value#>>'{}' in ('None','View') or (split_part(e.key,':',1) in ('attendance','quartermaster','announcements','events') and e.value#>>'{}' in ('Edit','Manage')) or (split_part(e.key,':',1)='advancement' and e.value#>>'{}'='Manage')))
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
 ||jsonb_build_array('events','advancement'));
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
 values(p_unit_id,auth.uid(),'permission.adult_positions.saved','unit',p_unit_id,jsonb_build_object('features',jsonb_build_array('plc-minutes','plc-agendas','committee-minutes','meeting-plans','reports','attendance','quartermaster','announcements','events','advancement'),'revision',p_expected_revision+1,'previous',coalesce(s.overrides,'{}'::jsonb),'overrides',p_overrides));
 return public.get_toolbox_adult_position_permissions(p_unit_id);
end;$$;

create or replace function toolbox_private.adult_report_attendance_level(p_unit_id uuid,p_member_id uuid,p_feature text,p_base integer)
returns integer language sql stable security invoker set search_path='' as $$
 select case when p_feature not in ('reports','attendance','quartermaster','announcements','events','advancement') or p_base not between 0 and 3 then 0 else
 coalesce((select max(least(p_base,case cfg.overrides->>(p_feature||':'||c.code)
  when 'None' then 0 when 'View' then 1 when 'Edit' then 2 when 'Manage' then 3 else p_base end))
  from public.toolbox_adult_positions ap
  cross join lateral unnest(array_remove(array_prepend(ap.unit_position,ap.extra_unit_positions)||ap.committee_positions,null)) c(code)
  left join toolbox_private.adult_position_permission_settings cfg on cfg.unit_id=ap.unit_id
  where ap.unit_id=p_unit_id and ap.member_id=p_member_id),p_base) end;
$$;

-- Existing adult grants only: no additional account role or delegation.
create function toolbox_private.adult_position_actor_level(p_unit_id uuid,p_feature text,p_base integer)
returns integer language sql stable security invoker set search_path='' as $$
 select case when p_feature not in ('events','advancement') or p_base not between 0 and 3 then 0
 when toolbox_private.has_site_admin_access(p_unit_id) then p_base
 else coalesce((select max(toolbox_private.adult_report_attendance_level(p_unit_id,m.id,p_feature,p_base))
  from public.member_accounts ma join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id and m.active and m.member_type='adult'
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
   and exists(select 1 from public.user_roles ur where ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('admin','leader','unit_admin'))),0) end;
$$;
revoke all on function toolbox_private.adult_position_actor_level(uuid,text,integer) from public,anon,authenticated,service_role;
create function toolbox_private.event_position_staff(p_unit_id uuid,p_required integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select p_required in (1,2) and coalesce(toolbox_private.has_staff_access(p_unit_id,false),false)
  and toolbox_private.adult_position_actor_level(p_unit_id,'events',2)>=p_required;
$$;
revoke all on function toolbox_private.event_position_staff(uuid,integer) from public,anon,authenticated,service_role;

create or replace function toolbox_private.can_manage_unit_permission(p_unit_id uuid,p_permission text)
returns boolean language sql stable security definer set search_path='' as $$
 select p_permission in ('members','patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement')
  and (toolbox_private.has_staff_access(p_unit_id,true) or
   (toolbox_private.has_unit_admin_access(p_unit_id)
    and coalesce((select o.enabled from toolbox_private.unit_admin_permission_overrides o
       where o.unit_id=p_unit_id and o.permission_code=p_permission),true)))
  and (p_permission not in ('events','advancement') or toolbox_private.adult_position_actor_level(p_unit_id,p_permission,3)>=3);
$$;

create or replace function public.get_toolbox_unit_admin_permissions(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; site boolean;
begin
 site:=toolbox_private.has_staff_access(p_unit_id,true);
 if not site and not toolbox_private.has_unit_admin_access(p_unit_id) then
  raise exception 'Administrator access required';end if;
 select jsonb_object_agg(code,case when not site and code in ('events','advancement') then toolbox_private.can_manage_unit_permission(p_unit_id,code) else coalesce(o.enabled,true) end) into result
 from unnest(array['members','patrols','announcements','communications','photos','attendance','resources','equipment','events','settings','advancement']) code
 left join toolbox_private.unit_admin_permission_overrides o on o.unit_id=p_unit_id and o.permission_code=code;
 return jsonb_build_object('site_admin',site,'can_edit',toolbox_private.has_site_admin_access(p_unit_id),
   'permissions',result,'history',case when site then coalesce((
     select jsonb_agg(to_jsonb(h) order by h.occurred_at desc) from (
      select l.occurred_at,l.action,coalesce(p.display_name,'Account') as actor_name,
       coalesce(m.display_name,'') as member_name,coalesce(l.details,'{}'::jsonb) as details
      from public.audit_logs l left join public.profiles p on p.id=l.actor_profile_id
      left join public.members m on m.id=l.entity_id and m.unit_id=l.unit_id
      where l.unit_id=p_unit_id and l.action in ('role.granted.unit_admin','role.revoked.unit_admin','permission.unit_admin.updated')
      order by l.occurred_at desc limit 50
     ) h),'[]'::jsonb) else '[]'::jsonb end);
end;$$;

create or replace function toolbox_private.advancement_is_staff(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.member_accounts ma join public.members m on m.id=ma.member_id and m.unit_id=ma.unit_id
  join public.units u on u.id=ma.unit_id and u.slug='troop-120'
  where ma.unit_id=p_unit_id and ma.profile_id=(select auth.uid()) and m.active and m.member_type='adult'
  and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id and ur.unit_id=ma.unit_id and ur.role_code in ('admin','leader'))
 ) and toolbox_private.adult_position_actor_level(p_unit_id,'advancement',1)>=1;
$$;

create or replace function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; editor boolean; admin boolean; accepting boolean; roster jsonb; guests jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.event_position_staff(p_unit_id,1);
 editor:=toolbox_private.event_position_staff(p_unit_id,2);
 admin:=toolbox_private.can_manage_unit_permission(p_unit_id,'events');
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 accepting:=coalesce(ev.enabled,false) and (ev.deadline_date is null or (now() at time zone 'America/New_York')::date<=ev.deadline_date);
 if not coalesce(ev.enabled,false) and not staff then
  return jsonb_build_object('enabled',false,'can_manage',false,'accepting',false,'roster','[]'::jsonb);
 end if;
 with members as (
  select m.id,m.display_name,m.member_type,
   case when m.member_type='youth' then 'Scout'
    when exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code in ('leader','admin'))
    or exists(select 1 from public.toolbox_adult_positions ap where ap.unit_id=m.unit_id and ap.member_id=m.id and (ap.unit_position is not null or cardinality(ap.committee_positions)>0)) then 'Adult Leader' else 'Parent / Adult' end as kind,
   toolbox_private.rsvp_personal(p_unit_id,m.id) as personal,
   exists(select 1 from public.member_accounts ma where ma.unit_id=m.unit_id and ma.member_id=m.id and ma.profile_id=auth.uid()) as is_self,
   r.status,coalesce(r.version,0) as version
  from public.members m left join toolbox_private.rsvp_responses r on r.unit_id=m.unit_id and r.member_id=m.id and r.event_id=rid
  where m.unit_id=p_unit_id and m.active and not toolbox_private.is_system_member(m.unit_id,m.id)
 )
 select coalesce(jsonb_agg(jsonb_build_object('member_id',case when staff or personal then id else null end,'name',display_name,'kind',kind,'personal',personal,'self',is_self,'status',status,'version',version,'editable',coalesce(ev.enabled,false) and (editor or (personal and accepting))) order by lower(display_name),id),'[]'::jsonb) into roster from members;
 select coalesce(jsonb_agg(jsonb_build_object('id',case when admin then x.id else null end,'name',x.name,'status',x.status,'version',case when admin then x.version else null end) order by lower(x.name),x.id),'[]'::jsonb) into guests
 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and coalesce(ev.enabled,false);
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',editor,'can_manage_external',admin,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster,'external_members',guests);
end;$$;

create or replace function public.list_toolbox_rsvp_events(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.event_position_staff(p_unit_id,1);
 with mapped as (
  select g.event_key,array_agg(distinct a.event_id) filter(where a.event_id is not null) as ids
  from toolbox_private.rsvp_groups(p_unit_id) g left join toolbox_private.rsvp_aliases a on a.unit_id=p_unit_id and a.event_key=any(g.keys) group by g.event_key
 ), responses as (
  select r.event_id,r.status
  from toolbox_private.rsvp_responses r join public.members m on m.unit_id=r.unit_id and m.id=r.member_id and m.active
  where r.unit_id=p_unit_id and not toolbox_private.is_system_member(r.unit_id,r.member_id)
  union all
  select x.event_id,x.status from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id
 ), counts as (
  select event_id,count(*) filter(where status='going') as going from responses group by event_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('key',m.event_key,'enabled',coalesce(e.enabled,false),'going',coalesce(c.going,0),'conflict',coalesce(cardinality(m.ids),0)>1)),'[]'::jsonb) into result
 from mapped m left join toolbox_private.rsvp_events e on e.unit_id=p_unit_id and e.id=m.ids[1] and cardinality(m.ids)=1 left join counts c on c.event_id=e.id
 where toolbox_private.rsvp_setup_visible(p_unit_id,split_part(m.event_key,':',1)) and (staff or e.enabled or cardinality(m.ids)>1);
 return jsonb_build_object('can_manage',toolbox_private.event_position_staff(p_unit_id,2),'events',result);
end;$$;

create or replace function public.save_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_member_id uuid,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; staff boolean; old_version integer;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.event_position_staff(p_unit_id,2);
 if p_status is null or p_status not in ('going','not-going') or p_expected_version is null or p_expected_version<0 then raise exception 'Invalid RSVP response';end if;
 if toolbox_private.is_system_member(p_unit_id,p_member_id)
 or not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and active)
 or not (staff or toolbox_private.rsvp_personal(p_unit_id,p_member_id)) then raise exception 'You cannot RSVP for this member';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,false);
 select * into ev from toolbox_private.rsvp_events where unit_id=p_unit_id and id=rid;
 if not coalesce(ev.enabled,false) then raise exception 'RSVP is not enabled';end if;
 if not staff and ev.deadline_date is not null and (now() at time zone 'America/New_York')::date>ev.deadline_date then raise exception 'RSVP deadline has passed';end if;
 select version into old_version from toolbox_private.rsvp_responses where unit_id=p_unit_id and event_id=rid and member_id=p_member_id;
 if coalesce(old_version,0)<>p_expected_version then raise exception 'Response changed; refresh before saving';end if;
 insert into toolbox_private.rsvp_responses(unit_id,event_id,member_id,status,actor_id) values(p_unit_id,rid,p_member_id,p_status,auth.uid())
 on conflict(unit_id,event_id,member_id) do update set status=excluded.status,actor_id=excluded.actor_id,version=rsvp_responses.version+1,updated_at=clock_timestamp();
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.responded','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

create or replace function public.configure_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_enabled boolean,p_deadline_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; g record;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 if p_enabled is null then raise exception 'Invalid RSVP settings';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_deadline_date is not null and (p_deadline_date<date '2000-01-01' or p_deadline_date>(g.ends_at at time zone 'America/New_York')::date) then raise exception 'RSVP deadline must be on or before the event ends';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 rid:=toolbox_private.rsvp_resolve(p_unit_id,p_event_key,true);
 update toolbox_private.rsvp_events set enabled=p_enabled,deadline_date=p_deadline_date,title=g.title,starts_at=g.starts_at,ends_at=g.ends_at where unit_id=p_unit_id and id=rid;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'rsvp.configured','rsvp_event',rid);
 return public.get_toolbox_rsvp(p_unit_id,p_event_key);
end;$$;

create or replace function public.get_toolbox_event_information(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 select * into r from toolbox_private.event_information where unit_id=p_unit_id and id=ids[1];
 return jsonb_build_object('body_html',coalesce(r.body_html,''),'version',coalesce(r.version,0),'updated_at',r.updated_at,'can_edit',toolbox_private.event_position_staff(p_unit_id,2),'packing_list',case when coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) then (select jsonb_build_object('id',l.id,'title',coalesce(l.display_title,l.title),'category',l.category) from public.toolbox_packing_lists l where l.id=r.packing_list_id and l.unit_id=p_unit_id) else null end);
end;$$;

create or replace function public.save_toolbox_event_information(p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype; rid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_body_html is null or char_length(p_body_html)>100000 or octet_length(p_body_html)>400000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid event information';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 rid:=ids[1];
 if rid is null then
  if p_expected_version<>0 then raise exception 'Event information changed; refresh before saving';end if;
  if (select count(*) from toolbox_private.event_information where unit_id=p_unit_id)>=3000 then raise exception 'Event information capacity reached';end if;
  insert into toolbox_private.event_information(unit_id,body_html,updated_by) values(p_unit_id,p_body_html,auth.uid()) returning id into rid;
 else
  update toolbox_private.event_information set body_html=p_body_html,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where unit_id=p_unit_id and id=rid and version=p_expected_version;
  if not found then raise exception 'Event information changed; refresh before saving';end if;
 end if;
 insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
 select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_information.saved','event_information',rid);
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;

create or replace function public.save_toolbox_event_information_with_packing(p_unit_id uuid,p_event_key text,p_body_html text,p_expected_version integer,p_packing_list_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; r toolbox_private.event_information%rowtype; rid uuid;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) or not toolbox_private.event_position_staff(p_unit_id,2) then raise exception 'Adult leadership access required';end if;
 if not toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)) then raise exception 'Calendar is hidden';end if;
 select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
 if not found then raise exception 'Calendar event unavailable';end if;
 if p_body_html is null or char_length(p_body_html)>100000 or octet_length(p_body_html)>400000 or p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483647 then raise exception 'Invalid event information';end if;
 if p_packing_list_id is not null and (not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) or not exists(select 1 from public.toolbox_packing_lists where unit_id=p_unit_id and id=p_packing_list_id)) then raise exception 'Packing list unavailable';end if;
 select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys);
 if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
 rid:=ids[1];
 if rid is null then
  if p_expected_version<>0 then raise exception 'Event information changed; refresh before saving';end if;
  if (select count(*) from toolbox_private.event_information where unit_id=p_unit_id)>=3000 then raise exception 'Event information capacity reached';end if;
  insert into toolbox_private.event_information(unit_id,body_html,updated_by,packing_list_id) values(p_unit_id,p_body_html,auth.uid(),p_packing_list_id) returning id into rid;
 else
  update toolbox_private.event_information set body_html=p_body_html,packing_list_id=p_packing_list_id,version=version+1,updated_at=clock_timestamp(),updated_by=auth.uid()
  where unit_id=p_unit_id and id=rid and version=p_expected_version;
  if not found then raise exception 'Event information changed; refresh before saving';end if;
 end if;
 insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
 select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id) values(p_unit_id,auth.uid(),'event_information.saved','event_information',rid);
 return public.get_toolbox_event_information(p_unit_id,p_event_key);
end;$$;

create or replace function toolbox_private.resource_event_packing_context(p_unit_id uuid,p_event_key text,p_create boolean)
returns table(information_id uuid,expires_at timestamptz,can_manage boolean)
language plpgsql security definer set search_path='' as $$
declare g record; ids uuid[]; rid uuid; cutoff timestamptz; staff boolean; all_day boolean;
begin
  if not toolbox_private.resource_verified_reader(p_unit_id)
    or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false)
    or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false)
  then raise exception 'Event packing unavailable';end if;
  staff:=toolbox_private.event_position_staff(p_unit_id,2);
  if p_create then
    if not staff then raise exception 'Adult leadership access required';end if;
    perform 1 from public.units where id=p_unit_id for no key update;
    if not found or not toolbox_private.resource_verified_reader(p_unit_id)
      or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false)
      or not toolbox_private.event_position_staff(p_unit_id,2)
      or not coalesce(toolbox_private.rsvp_setup_visible(p_unit_id,split_part(p_event_key,':',1)),false)
    then raise exception 'Adult leadership access required';end if;
  end if;
  select * into g from toolbox_private.rsvp_groups(p_unit_id) where event_key=p_event_key;
  if not found then raise exception 'Calendar event unavailable';end if;
  select (c.signature->>3)::boolean into strict all_day
    from toolbox_private.rsvp_catalog(p_unit_id) c where c.event_key=p_event_key;
  cutoff:=toolbox_private.resource_event_packing_cutoff(g.starts_at,g.ends_at,all_day);
  if cutoff is null or clock_timestamp()>=cutoff then raise exception 'Event packing has ended';end if;
  select array_agg(distinct a.information_id) into ids from toolbox_private.event_information_aliases a
    where a.unit_id=p_unit_id and a.event_key=any(g.keys);
  if coalesce(cardinality(ids),0)>1 then raise exception 'Conflicting event information records';end if;
  rid:=ids[1];
  if p_create then
    if rid is null then
      insert into toolbox_private.event_information(unit_id,updated_by) values(p_unit_id,auth.uid()) returning id into rid;
    end if;
    insert into toolbox_private.event_information_aliases(unit_id,event_key,information_id)
      select p_unit_id,k,rid from unnest(g.keys) k on conflict(unit_id,event_key) do nothing;
    if exists(select 1 from toolbox_private.event_information_aliases a where a.unit_id=p_unit_id and a.event_key=any(g.keys) and a.information_id<>rid)
    then raise exception 'Conflicting event information records';end if;
    -- A prior expired session may have been retained as event information,
    -- but its checks must never be resurrected by rescheduling.
    perform 1 from toolbox_private.resource_event_packing_sessions s where s.unit_id=p_unit_id and s.information_id=rid for update;
    delete from toolbox_private.resource_event_packing_checks c using toolbox_private.resource_event_packing_lists l,toolbox_private.resource_event_packing_sessions s
      where c.list_id=l.id and l.information_id=s.information_id and s.unit_id=p_unit_id and s.information_id=rid and s.expires_at<=clock_timestamp();
    insert into toolbox_private.resource_event_packing_sessions(unit_id,information_id,expires_at)
      values(p_unit_id,rid,cutoff) on conflict on constraint resource_event_packing_sessions_pkey
      do update set expires_at=excluded.expires_at;
  end if;
  return query select rid,cutoff,staff;
end;$$;
