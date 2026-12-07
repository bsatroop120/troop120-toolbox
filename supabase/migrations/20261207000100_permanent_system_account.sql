-- Separate the permanent Site Admin identity from troop participation.
-- Keep its existing active adult-shaped authorization anchor: removing it would
-- break the pinned account FK and existing site-admin authorization checks.
-- No participant identification by display name; the original verified fingerprint
-- is only a fallback until the existing permanent identity binding is established.
begin;
create function toolbox_private.is_system_profile(p_unit_id uuid,p_profile_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from toolbox_private.permanent_administrator p
               where p.unit_id=p_unit_id and p.profile_id=p_profile_id)
 or (not exists(select 1 from toolbox_private.permanent_administrator p where p.unit_id=p_unit_id)
     and exists(select 1 from public.units u join auth.users a on a.id=p_profile_id
       where u.id=p_unit_id and u.slug='troop-120' and a.email_confirmed_at is not null
       and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(a.email)),'UTF8')),'hex')
           ='a0afec256e6c60f916d2db0aa95200f369f6e154e70d8f24494c7fdeb3fbb383'));
$$;
create function toolbox_private.is_system_member(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.member_accounts a
   where a.unit_id=p_unit_id and a.member_id=p_member_id
     and toolbox_private.is_system_profile(a.unit_id,a.profile_id));
$$;
create function public.get_toolbox_system_member(p_unit_id uuid)
returns uuid language sql stable security definer set search_path='' as $$
 select a.member_id from public.member_accounts a
 where a.unit_id=p_unit_id and auth.uid() is not null
 and (a.profile_id=auth.uid() or toolbox_private.can_manage_unit_permission(p_unit_id,'members'))
 and toolbox_private.is_system_profile(a.unit_id,a.profile_id)
 limit 1;
$$;
revoke all on function toolbox_private.is_system_profile(uuid,uuid),toolbox_private.is_system_member(uuid,uuid),
 public.get_toolbox_system_member(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_system_member(uuid) to authenticated;

-- Guard new participant roles/relationships/positions even through older clients.
-- Administrative actions by the account itself remain allowed.
create function toolbox_private.guard_system_participation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='user_roles' then
  if new.role_code<>'admin' and toolbox_private.is_system_profile(new.unit_id,new.profile_id)
  then raise exception 'Permanent Site Admin is a system account, not a troop member';end if;
 elsif tg_table_name='family_relationships' then
  if toolbox_private.is_system_member(new.unit_id,new.adult_member_id)
     or toolbox_private.is_system_member(new.unit_id,new.scout_member_id)
  then raise exception 'Permanent Site Admin cannot be assigned to a family';end if;
 elsif tg_table_name='toolbox_adult_positions' then
  if toolbox_private.is_system_member(new.unit_id,new.member_id)
  then raise exception 'Permanent Site Admin cannot hold a troop position';end if;
 elsif tg_table_name='rsvp_responses' then
  if toolbox_private.is_system_member(new.unit_id,new.member_id)
  then raise exception 'Permanent Site Admin cannot RSVP as a participant';end if;
 end if;
 return new;
end;$$;
revoke all on function toolbox_private.guard_system_participation() from public,anon,authenticated,service_role;
create trigger system_participation_guard before insert or update on public.user_roles
 for each row execute function toolbox_private.guard_system_participation();
create trigger system_participation_guard before insert or update on public.family_relationships
 for each row execute function toolbox_private.guard_system_participation();
create trigger system_participation_guard before insert or update on public.toolbox_adult_positions
 for each row execute function toolbox_private.guard_system_participation();
create trigger system_participation_guard before insert or update on toolbox_private.rsvp_responses
 for each row execute function toolbox_private.guard_system_participation();

-- Remove only erroneous current participant roles/positions for the pinned identity.
-- Record the prior values in the audit trail; never remove the account, admin role,
-- historical RSVP rows, family consent history or equipment transaction history.
create function toolbox_private.clear_system_participation(p_unit_id uuid,p_profile_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from toolbox_private.permanent_administrator p
               where p.unit_id=p_unit_id and p.profile_id=p_profile_id) then return;end if;
 with removed as (
  delete from public.user_roles r where r.unit_id=p_unit_id and r.profile_id=p_profile_id and r.role_code<>'admin'
  returning r.*
 )
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 select r.unit_id,auth.uid(),'system_account.participant_role_removed','member',a.member_id,to_jsonb(r)
 from removed r join public.member_accounts a on a.unit_id=r.unit_id and a.profile_id=r.profile_id;
 with removed as (
  delete from public.toolbox_adult_positions ap using public.member_accounts a
  where ap.unit_id=p_unit_id and a.unit_id=ap.unit_id and a.member_id=ap.member_id and a.profile_id=p_profile_id
  returning ap.*
 )
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
 select ap.unit_id,auth.uid(),'system_account.positions_removed','member',ap.member_id,to_jsonb(ap) from removed ap;
end;$$;
create function toolbox_private.clear_system_participation_on_binding()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform toolbox_private.clear_system_participation(new.unit_id,new.profile_id);
 return new;
end;$$;
revoke all on function toolbox_private.clear_system_participation(uuid,uuid),
 toolbox_private.clear_system_participation_on_binding() from public,anon,authenticated,service_role;
create trigger clear_system_participation_on_binding after insert on toolbox_private.permanent_administrator
 for each row execute function toolbox_private.clear_system_participation_on_binding();
do $$
declare v_unit uuid; p record;
begin
 select id into v_unit from public.units where slug='troop-120';
 if found then perform toolbox_private.bind_permanent_administrator(v_unit);end if;
 for p in select unit_id,profile_id from toolbox_private.permanent_administrator loop
  perform toolbox_private.clear_system_participation(p.unit_id,p.profile_id);
 end loop;
end;$$;

-- Preserve each current authorization rule; only exclude the system identity from participant queries.
create or replace function public.get_toolbox_rsvp(p_unit_id uuid,p_event_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; g record; staff boolean; admin boolean; accepting boolean; roster jsonb; guests jsonb;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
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
 select coalesce(jsonb_agg(jsonb_build_object('member_id',case when staff or personal then id else null end,'name',display_name,'kind',kind,'personal',personal,'self',is_self,'status',status,'version',version,'editable',coalesce(ev.enabled,false) and (staff or (personal and accepting))) order by lower(display_name),id),'[]'::jsonb) into roster from members;
 select coalesce(jsonb_agg(jsonb_build_object('id',case when admin then x.id else null end,'name',x.name,'status',x.status,'version',case when admin then x.version else null end) order by lower(x.name),x.id),'[]'::jsonb) into guests
 from toolbox_private.rsvp_external_members x where x.unit_id=p_unit_id and x.event_id=rid and coalesce(ev.enabled,false);
 return jsonb_build_object('enabled',coalesce(ev.enabled,false),'can_manage',staff,'can_manage_external',admin,'accepting',accepting,'deadline_date',ev.deadline_date,'roster',roster,'external_members',guests);
end;$$;

create or replace function public.list_toolbox_rsvp_events(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; staff boolean;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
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
 return jsonb_build_object('can_manage',staff,'events',result);
end;$$;

create or replace function public.save_toolbox_rsvp(p_unit_id uuid,p_event_key text,p_member_id uuid,p_status text,p_expected_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; ev toolbox_private.rsvp_events%rowtype; staff boolean; old_version integer;
begin
 if not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 perform 1 from public.units where id=p_unit_id for no key update;
 if not found or not toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false) then raise exception 'Troop membership required';end if;
 staff:=toolbox_private.has_staff_access(p_unit_id,false);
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

create or replace function toolbox_private.rsvp_personal(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select not toolbox_private.is_system_profile(p_unit_id,auth.uid())
 and not toolbox_private.is_system_member(p_unit_id,p_member_id) and exists(
  select 1 from public.member_accounts ma join public.members own on own.unit_id=ma.unit_id and own.id=ma.member_id and own.active
  join public.members target on target.unit_id=ma.unit_id and target.id=p_member_id and target.active
  where ma.unit_id=p_unit_id and ma.profile_id=auth.uid()
  and (own.id=target.id or (own.member_type='adult' and target.member_type='youth' and exists(
    select 1 from public.family_relationships f where f.unit_id=ma.unit_id and f.adult_member_id=own.id and f.scout_member_id=target.id and f.relationship_type in ('parent','guardian')
  )))
 );
$$;

create or replace function public.get_toolbox_dashboard_counts(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
    or not exists(select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Active troop membership required';end if;
  return jsonb_build_object(
    'active_scouts',(select count(*) from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='youth'),
    'adult_leaders',(select count(*) from public.members m where m.unit_id=p_unit_id and m.active and m.member_type='adult'
      and not toolbox_private.is_system_member(m.unit_id,m.id)
      and exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
        where ma.unit_id=m.unit_id and ma.member_id=m.id and ur.role_code='leader')),
    'active_patrols',(select count(*) from public.patrols p where p.unit_id=p_unit_id and p.active)
  );
end;
$$;

create or replace function public.get_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_member public.members%rowtype; v_admin boolean; v_result jsonb;
begin
 v_admin:=toolbox_private.can_manage_unit_permission(p_unit_id,'members');
 select * into v_member from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult';
 if auth.uid() is null or not found or not (v_admin or (v_member.active and exists(
  select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id and ma.profile_id=auth.uid() and ur.role_code in ('admin','leader','parent')
 ))) then raise exception 'Adult profile access required';end if;
 select jsonb_build_object('unit_position',case when v_member.active then ap.unit_position else null end,
  'unit_positions',case when v_member.active then array_remove(array_prepend(ap.unit_position,coalesce(ap.extra_unit_positions,array[]::text[])),null) else array[]::text[] end,
  'committee_positions',case when v_member.active then coalesce(ap.committee_positions,array[]::text[]) else array[]::text[] end,
  'version',coalesce(ap.version,0),'can_manage',v_admin and v_member.active and not toolbox_private.is_system_member(p_unit_id,p_member_id))
 into v_result from public.members m
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 return v_result;
end;
$$;

create or replace function toolbox_private.chat_eligible_accounts(p_unit_id uuid)
returns table(member_id uuid,profile_id uuid,name text,member_type text,staff boolean)
language sql stable security definer set search_path='' as $$
 select m.id,ma.profile_id,m.display_name,m.member_type,
 (m.member_type='adult' and exists(select 1 from public.user_roles r where r.unit_id=m.unit_id and r.profile_id=ma.profile_id and r.role_code in ('admin','leader')))
 from public.members m join public.member_accounts ma on ma.unit_id=m.unit_id and ma.member_id=m.id
 join auth.users a on a.id=ma.profile_id and a.email_confirmed_at is not null
 join public.units u on u.id=m.unit_id and u.slug='troop-120'
 where m.unit_id=p_unit_id and m.active and not toolbox_private.is_system_profile(m.unit_id,ma.profile_id) and exists(select 1 from public.user_roles r where r.unit_id=m.unit_id and r.profile_id=ma.profile_id and r.role_code in ('admin','leader','parent','scout'));
$$;

create or replace function toolbox_private.chat_admin(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select toolbox_private.can_manage_unit_permission(p_unit_id,'communications') and ((toolbox_private.is_system_profile(p_unit_id,auth.uid()) and toolbox_private.has_site_admin_access(p_unit_id)) or exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid() and a.staff));
$$;

create or replace function toolbox_private.troop_posts_access(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and ((toolbox_private.is_system_profile(p_unit_id,auth.uid()) and toolbox_private.has_site_admin_access(p_unit_id)) or exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid()));
$$;

create or replace function public.list_toolbox_chat_rooms(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if toolbox_private.is_system_profile(p_unit_id,auth.uid()) and toolbox_private.has_site_admin_access(p_unit_id) then return '[]'::jsonb;end if;
 if not exists(select 1 from toolbox_private.chat_eligible_accounts(p_unit_id) a where a.profile_id=auth.uid()) then raise exception 'Approved member access required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'available',toolbox_private.chat_room_safe(p_unit_id,r.id)) order by lower(r.name),r.id)
 from toolbox_private.chat_rooms r join toolbox_private.chat_room_members m on m.unit_id=r.unit_id and m.room_id=r.id
 join toolbox_private.chat_eligible_accounts(p_unit_id) a on a.member_id=m.member_id and a.profile_id=m.profile_id
 where r.unit_id=p_unit_id and r.active and a.profile_id=auth.uid()),'[]'::jsonb);
end;$$;

create or replace function public.get_toolbox_chat_admin(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not toolbox_private.chat_admin(p_unit_id) then raise exception 'Administrator access required';end if;
 return jsonb_build_object('accounts',coalesce((select jsonb_agg(to_jsonb(a) order by lower(a.name),a.member_id,a.profile_id) from toolbox_private.chat_eligible_accounts(p_unit_id) a),'[]'::jsonb),
 'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'active',r.active,'female_required',r.female_required,'version',r.version,'available',toolbox_private.chat_room_safe(p_unit_id,r.id),
 'members',coalesce((select jsonb_agg(jsonb_build_object('member_id',m.member_id,'profile_id',m.profile_id,'name',coalesce(p.display_name,'Former member'),'verified_until',m.verified_until,'female_supervisor',m.female_supervisor) order by p.display_name,m.member_id)
 from toolbox_private.chat_room_members m left join public.members p on p.unit_id=m.unit_id and p.id=m.member_id where m.unit_id=p_unit_id and m.room_id=r.id and not toolbox_private.is_system_profile(m.unit_id,m.profile_id)),'[]'::jsonb)) order by r.active desc,lower(r.name),r.id) from toolbox_private.chat_rooms r where r.unit_id=p_unit_id),'[]'::jsonb));
end;$$;

create or replace function public.get_toolbox_quartermaster_v2(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare access text:=toolbox_private.qm_access(p_unit_id); manager boolean;
begin
 if access='none' then raise exception 'Quartermaster access required';end if;
 manager:=access in ('admin','manager');
 return jsonb_build_object('access',access,'unit', (select name from public.units where id=p_unit_id),
  'categories',coalesce((select jsonb_agg(to_jsonb(c)-'unit_id' order by sort_order,name) from toolbox_private.qm_categories c where c.unit_id=p_unit_id),'[]'::jsonb),
  'groups',coalesce((select jsonb_agg(to_jsonb(g)-'unit_id' order by name,id) from toolbox_private.qm_groups g where g.unit_id=p_unit_id),'[]'::jsonb),
  'assets',coalesce((select jsonb_agg((to_jsonb(a)-'unit_id')||jsonb_build_object('checkout',case when x.id is null then null else case when manager then to_jsonb(x)-'unit_id' else jsonb_build_object('recipient_name',x.recipient_name,'recipient_type',x.recipient_type,'recipient_id',x.recipient_id,'event_key',x.event_key,'event_title',x.event_title,'checkout_at',x.checkout_at,'expected_return',x.expected_return) end end,'repair',case when rp.id is null then null else case when manager then (to_jsonb(rp)-'unit_id')||jsonb_build_object('reported_by_name',(select display_name from public.profiles where id=rp.reported_by)) else jsonb_build_object('issue',rp.issue,'reported_at',rp.reported_at) end end) order by a.asset_id)
    from toolbox_private.qm_assets a left join toolbox_private.qm_checkouts x on x.unit_id=a.unit_id and x.asset_uuid=a.id and x.closed_at is null
    left join toolbox_private.qm_repairs rp on rp.unit_id=a.unit_id and rp.asset_uuid=a.id and rp.completed_at is null where a.unit_id=p_unit_id),'[]'::jsonb),
  'patrols',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from public.patrols p where p.unit_id=p_unit_id and p.active),'[]'::jsonb),
  'members',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name,'type',m.member_type) order by m.display_name) from public.members m where manager and m.unit_id=p_unit_id and m.active and not toolbox_private.is_system_member(m.unit_id,m.id) and (m.member_type='youth' or exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('leader','admin') where ma.unit_id=m.unit_id and ma.member_id=m.id))),'[]'::jsonb),
  'events',coalesce((select jsonb_agg(jsonb_build_object('key',e.event_key,'title',e.title,'starts_at',e.starts_at) order by e.starts_at) from toolbox_private.rsvp_groups(p_unit_id) e where manager),'[]'::jsonb),
  'history_events',coalesce((select jsonb_agg(to_jsonb(ev) order by ev.title) from (select distinct event_key as key,event_title as title from toolbox_private.qm_checkouts where unit_id=p_unit_id and event_key is not null and manager) ev),'[]'::jsonb),
  'suggestions',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'name',l.name,'category',l.category) order by l.name)
    from toolbox_private.quartermaster_items l where manager and l.unit_id=p_unit_id and l.active and l.condition='unverified'
     and not exists(select 1 from toolbox_private.qm_suggestion_resolutions q where q.unit_id=l.unit_id and q.legacy_id=l.id)),'[]'::jsonb));
end;$$;

create or replace function public.transact_toolbox_qm_assets(p_unit_id uuid,p_action text,p_items jsonb,p_fields jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; a toolbox_private.qm_assets%rowtype; old toolbox_private.qm_assets%rowtype; x toolbox_private.qm_checkouts%rowtype;
 rep toolbox_private.qm_repairs%rowtype; details jsonb; c text; s text; note text; parts text; issue text; kind text; recipient text; act text; recipient_name text;
 ev text; evtitle text; checkout_time timestamptz; return_time timestamptz; due date; pat uuid; patname text; assignee uuid; assignee_name text; result jsonb:='[]'::jsonb;
begin
 perform toolbox_private.qm_lock(p_unit_id,p_action='retire');
 if jsonb_typeof(p_fields) is distinct from 'object' or p_action is null or p_action not in ('checkout','return','missing','found','repair','complete-repair','inspect','edit','retire')
  or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'Invalid transaction';end if;
 if (select count(distinct value->>'id') from jsonb_array_elements(p_items))<>jsonb_array_length(p_items) then raise exception 'Duplicate or missing asset';end if;
 if p_action='checkout' then
  kind:=p_fields->>'recipient_type';recipient:=p_fields->>'recipient_id';ev:=nullif(p_fields->>'event_key','');
  if kind='patrol' then select name into recipient_name from public.patrols where unit_id=p_unit_id and id=recipient::uuid and active;
  elsif kind in ('scout','leader') then select display_name into recipient_name from public.members where unit_id=p_unit_id and id=recipient::uuid and active and not toolbox_private.is_system_member(p_unit_id,recipient::uuid) and member_type=case kind when 'scout' then 'youth' else 'adult' end
   and (kind='scout' or exists(select 1 from public.member_accounts ma join public.user_roles ur on ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('leader','admin') where ma.unit_id=p_unit_id and ma.member_id=recipient::uuid));
  elsif kind='event' then ev:=nullif(recipient,'');
  else raise exception 'Select a valid checkout recipient';end if;
  if ev is not null then select title into evtitle from toolbox_private.rsvp_groups(p_unit_id) where event_key=ev;if not found then raise exception 'Select a valid event';end if;end if;
  if kind='event' then recipient_name:=evtitle;end if;
  if recipient_name is null then raise exception 'Select a valid checkout recipient';end if;
  checkout_time:=coalesce(nullif(p_fields->>'checkout_at','')::timestamptz,clock_timestamp());
  due:=nullif(p_fields->>'expected_return','')::date;
  if due is null or due<(checkout_time at time zone 'America/New_York')::date or checkout_time>clock_timestamp() then raise exception 'Invalid checkout or expected return date';end if;
 end if;
 for item in select value from jsonb_array_elements(p_items) order by value->>'id' loop
  select * into old from toolbox_private.qm_assets where unit_id=p_unit_id and id=(item->>'id')::uuid and version=(item->>'version')::integer for update;
  if not found then raise exception 'Equipment changed; refresh before saving';end if;
  if old.status='retired' then raise exception 'Retired equipment is read-only';end if;
  select * into x from toolbox_private.qm_checkouts where unit_id=p_unit_id and asset_uuid=old.id and closed_at is null;
  select * into rep from toolbox_private.qm_repairs where unit_id=p_unit_id and asset_uuid=old.id and completed_at is null;
  c:=coalesce(item->>'condition',p_fields->>'condition',old.condition);
  note:=coalesce(item->>'note',p_fields->>'note','');parts:=coalesce(item->>'missing_parts',p_fields->>'missing_parts',old.missing_parts);
  issue:=coalesce(nullif(item->>'issue',''),nullif(p_fields->>'issue',''),nullif(note,''),'Condition requires attention');
  if c not in ('excellent','good','fair','poor','broken') or length(note)>4000 or length(parts)>4000 or length(issue)>4000 then raise exception 'Invalid transaction fields';end if;
  act:=p_action;
  if p_action='inspect' then
   if item->>'decision'='missing' then act:='missing';
   elsif item->>'decision'='found' then act:='found';
   elsif item->>'decision'='repair' then act:='repair';
   elsif item->>'decision' is distinct from 'accounted' then raise exception 'Select an explicit inspection result';end if;
  end if;
  s:=old.status;details:=jsonb_build_object('note',note,'inspection',p_action='inspect');
  if act='checkout' then
   if s<>'available' or old.condition='broken' or c='broken' or x.id is not null or rep.id is not null then raise exception 'Equipment is not available for checkout';end if;
   insert into toolbox_private.qm_checkouts(unit_id,asset_uuid,recipient_type,recipient_id,recipient_name,event_key,event_title,checkout_at,expected_return,checkout_condition,checkout_note,checkout_by)
   values(p_unit_id,old.id,kind,recipient,recipient_name,ev,evtitle,checkout_time,due,c,note,auth.uid()) returning * into x;
   s:='checked-out'; details:=details||jsonb_build_object('checkout',to_jsonb(x));
  elsif act='return' then
   if s<>'checked-out' or x.id is null then raise exception 'Equipment is not checked out';end if;
   if not (item?'condition' or p_fields?'condition') then raise exception 'Reassess returned equipment condition';end if;
   return_time:=coalesce(nullif(p_fields->>'return_at','')::timestamptz,clock_timestamp());
   if return_time<x.checkout_at or return_time>clock_timestamp() then raise exception 'Invalid return date';end if;
   update toolbox_private.qm_checkouts set closed_at=return_time,outcome='returned',return_condition=c,return_note=note,return_by=auth.uid()
    where unit_id=p_unit_id and id=x.id returning * into x;
   s:=case when c='broken' or coalesce((item->>'needs_repair')::boolean,(p_fields->>'needs_repair')::boolean,false) then 'needs-repair' else 'available' end;
   details:=details||jsonb_build_object('checkout',to_jsonb(x));
  elsif act='missing' then
   if s='missing' then raise exception 'Equipment already missing';end if;
   if x.id is not null then update toolbox_private.qm_checkouts set closed_at=clock_timestamp(),outcome='missing',return_note=note,return_by=auth.uid() where unit_id=p_unit_id and id=x.id returning * into x;details:=details||jsonb_build_object('checkout',to_jsonb(x));end if;
   if rep.id is not null then update toolbox_private.qm_repairs set completed_at=clock_timestamp(),outcome='missing',completed_by=auth.uid() where unit_id=p_unit_id and id=rep.id returning * into rep;details:=details||jsonb_build_object('repair',to_jsonb(rep));end if;
   s:='missing';c:=old.condition;
  elsif act='found' then
   if s<>'missing' or not (item?'condition' or p_fields?'condition') then raise exception 'Reassess missing equipment condition';end if;
   s:=case when c='broken' or coalesce((item->>'needs_repair')::boolean,(p_fields->>'needs_repair')::boolean,false) then 'needs-repair' else 'available' end;
  elsif act='repair' then
   if s not in ('available','needs-repair') then raise exception 'Return or find equipment before repair';end if;
   s:='needs-repair';
   assignee:=nullif(p_fields->>'assigned_to','')::uuid;assignee_name:=null;
   if assignee is not null then select display_name into assignee_name from public.members where unit_id=p_unit_id and id=assignee and active and not toolbox_private.is_system_member(p_unit_id,assignee);if not found then raise exception 'Select active repair assignee';end if;end if;
   if rep.id is not null and p_action<>'inspect' then
    update toolbox_private.qm_repairs set assigned_to=assignee,assigned_name=assignee_name,repair_notes=note,cost=coalesce(nullif(p_fields->>'cost','')::numeric,cost)
     where unit_id=p_unit_id and id=rep.id returning * into rep;
    details:=details||jsonb_build_object('repair',to_jsonb(rep));
   end if;
  elsif act='complete-repair' then
   if s<>'needs-repair' or rep.id is null or c='broken' or not (item?'condition' or p_fields?'condition') then raise exception 'Complete repair with functional condition';end if;
   update toolbox_private.qm_repairs set completed_at=clock_timestamp(),completed_by=auth.uid(),outcome='repaired',condition_after=c,repair_notes=note,cost=coalesce(nullif(p_fields->>'cost','')::numeric,cost)
    where unit_id=p_unit_id and id=rep.id returning * into rep;
   s:='available'; details:=details||jsonb_build_object('repair',to_jsonb(rep));
  elsif act='inspect' then
   if s='missing' then raise exception 'Use Mark Found to reassess missing equipment';end if;
   if s='checked-out' and (c='broken' or coalesce((item->>'needs_repair')::boolean,false)) then raise exception 'Return checked-out equipment before repair';end if;
   if s='available' and (c='broken' or coalesce((item->>'needs_repair')::boolean,false)) then s:='needs-repair';end if;
  elsif act='edit' then
   c:=old.condition;
   pat:=old.patrol_id;patname:=old.patrol_name;
   if p_fields?'patrol_id' then
    pat:=nullif(p_fields->>'patrol_id','')::uuid;patname:='Troop';
    if pat is not null then select name into patname from public.patrols where unit_id=p_unit_id and id=pat and active;if not found then raise exception 'Select active patrol';end if;end if;
   end if;
  elsif act='retire' then
   if s='checked-out' then raise exception 'Return equipment before retirement';end if;
   if rep.id is not null then update toolbox_private.qm_repairs set completed_at=clock_timestamp(),outcome='retired',completed_by=auth.uid() where unit_id=p_unit_id and id=rep.id returning * into rep;details:=details||jsonb_build_object('repair',to_jsonb(rep));end if;
   s:='retired';c:=old.condition;
  end if;
  if s='needs-repair' and rep.id is null then
   insert into toolbox_private.qm_repairs(unit_id,asset_uuid,issue,reported_by,assigned_to,assigned_name,repair_notes,cost)
   values(p_unit_id,old.id,issue,auth.uid(),case when act='repair' then assignee end,case when act='repair' then assignee_name end,note,case when act='repair' then nullif(p_fields->>'cost','')::numeric end) returning * into rep;
   details:=details||jsonb_build_object('repair',to_jsonb(rep));
  end if;
  update toolbox_private.qm_assets set status=s,condition=c,missing_parts=parts,
   patrol_id=case when p_action='edit' then pat else old.patrol_id end,
   patrol_name=case when p_action='edit' then patname else old.patrol_name end,
   purchase_date=case when p_action='edit' and p_fields?'purchase_date' then nullif(p_fields->>'purchase_date','')::date else old.purchase_date end,
   replacement_value=case when p_action='edit' and p_fields?'replacement_value' then nullif(p_fields->>'replacement_value','')::numeric else old.replacement_value end,
   notes=case when p_action='edit' and p_fields?'notes' then p_fields->>'notes' else old.notes end,
   last_checkout_at=case when p_action='checkout' then checkout_time else old.last_checkout_at end,
   last_inspection_at=case when p_action in ('inspect','found') then clock_timestamp() else old.last_inspection_at end,
   last_maintenance_at=case when p_action='complete-repair' then clock_timestamp() else old.last_maintenance_at end,version=version+1
   where unit_id=p_unit_id and id=old.id returning * into a;
  if x.id is not null then details:=details||jsonb_build_object('checkout',to_jsonb(x));end if;
  perform toolbox_private.qm_log(p_unit_id,a.id,case when p_action='inspect' and act<>'inspect' then 'inspect-'||act else p_action end,to_jsonb(old),to_jsonb(a),details);
  result:=result||jsonb_build_array(to_jsonb(a));
 end loop;
 return result;
end;$$;
commit;
