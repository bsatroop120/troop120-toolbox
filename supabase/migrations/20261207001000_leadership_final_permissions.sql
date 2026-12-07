-- Complete read-only Committee Minutes navigation and announcement management.
-- Published dashboard/login announcements remain troop-wide; the matrix
-- controls the separate announcement administration/expired archive.
-- Activation is explicit, revision-checked and Site Admin-only. No data
-- migration activates permissions or overwrites any saved matrix.
alter table toolbox_private.leadership_permission_release
 drop constraint leadership_permission_release_enabled_features_check,
 add constraint leadership_permission_release_enabled_features_check
 check(cardinality(enabled_features)>0 and enabled_features <@ array['plc-agendas','meeting-plans','plc-minutes','reports','attendance','quartermaster','committee-minutes','announcements']::text[] and array_position(enabled_features,null) is null);

create function public.can_read_toolbox_committee_minutes(p_unit_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'committee-minutes')
 then toolbox_private.lp_unit_allows(p_unit_id,'committee-minutes','view')
 else coalesce(toolbox_private.can_read_album_archive(p_unit_id),false) or toolbox_private.has_site_admin_access(p_unit_id) end;
$$;
revoke all on function public.can_read_toolbox_committee_minutes(uuid) from public,anon,authenticated,service_role;
grant execute on function public.can_read_toolbox_committee_minutes(uuid) to authenticated;

create or replace function public.can_manage_toolbox_announcements(p_unit_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'announcements') then toolbox_private.lp_unit_allows(p_unit_id,'announcements','edit') else auth.uid() is not null
   and exists(select 1 from public.units u where u.id=p_unit_id and u.slug='troop-120')
   and (
     coalesce(toolbox_private.can_manage_unit_permission(p_unit_id,'announcements'),false)
     or exists(
       select 1
       from public.member_accounts ma
       join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
         and m.active and m.member_type='youth'
       join public.toolbox_scout_responsibilities sr on sr.unit_id=m.unit_id and sr.member_id=m.id
       where ma.profile_id=(select auth.uid()) and ma.unit_id=p_unit_id
         and array_prepend(sr.position_code,sr.extra_position_codes) && array['senior-patrol-leader','assistant-senior-patrol-leader']::text[]
         and exists(select 1 from public.user_roles ur where ur.profile_id=ma.profile_id
           and ur.unit_id=ma.unit_id and ur.role_code='scout')
     )
   ) end;
$$;

create function public.get_toolbox_announcement_access(p_unit_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select case when toolbox_private.lp_feature_released(p_unit_id,'announcements') then
 jsonb_build_object('enforced',true,'can_view',toolbox_private.lp_unit_allows(p_unit_id,'announcements','view'),
 'can_edit',toolbox_private.lp_unit_allows(p_unit_id,'announcements','edit'),
 'can_manage',toolbox_private.lp_unit_allows(p_unit_id,'announcements','manage'))
 else jsonb_build_object('enforced',false,'can_view',public.can_manage_toolbox_announcements(p_unit_id),
 'can_edit',public.can_manage_toolbox_announcements(p_unit_id),'can_manage',public.can_manage_toolbox_announcements(p_unit_id)) end;
$$;
revoke all on function public.get_toolbox_announcement_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_announcement_access(uuid) to authenticated;

alter policy announcements_read_member on public.toolbox_announcements
 using (toolbox_private.can_read_album_archive(unit_id) and
 (expires_at is null or expires_at>now() or coalesce((public.get_toolbox_announcement_access(unit_id)->>'can_view')::boolean,false)));

create or replace function public.remove_toolbox_leadership_announcement(p_unit_id uuid,p_announcement_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce((public.get_toolbox_announcement_access(p_unit_id)->>'can_manage')::boolean,false)
  then raise exception 'Announcement management access required'; end if;
  -- Take the same unit row lock as membership and responsibility updates.
  -- The admin-only lifecycle helper is intentionally not callable by youth.
  perform 1 from public.units where id=p_unit_id for no key update;
  if not found then raise exception 'Announcement management access required';end if;
  if not coalesce((public.get_toolbox_announcement_access(p_unit_id)->>'can_manage')::boolean,false)
  then raise exception 'Announcement management access required'; end if;
  delete from public.toolbox_announcements
    where unit_id=p_unit_id and id=p_announcement_id;
  if not found then raise exception 'Announcement not found'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'announcement.removed','announcement',p_announcement_id);
  return true;
end;
$$;
create or replace function public.remove_toolbox_announcement(p_unit_id uuid,p_announcement_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if toolbox_private.lp_feature_released(p_unit_id,'announcements') then
    return public.remove_toolbox_leadership_announcement(p_unit_id,p_announcement_id);
  end if;
  if auth.uid() is null
    or not toolbox_private.can_manage_unit_permission(p_unit_id,'announcements')
    or not exists (select 1 from public.units where id=p_unit_id and slug='troop-120')
  then raise exception 'Administrator access required'; end if;
  perform toolbox_private.lock_unit_permission(p_unit_id,'announcements');
  delete from public.toolbox_announcements
    where unit_id=p_unit_id and id=p_announcement_id;
  if not found then raise exception 'Announcement not found'; end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
    values(p_unit_id,auth.uid(),'announcement.removed','announcement',p_announcement_id);
  return true;
end;
$$;

-- Navigation hints contain no other member's records and are not a
-- substitute for the feature's server-side authorization.
create function public.get_toolbox_my_leadership_sections(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r toolbox_private.leadership_permission_release%rowtype; result jsonb:='{}'::jsonb; f text; admin boolean;
begin
 admin:=coalesce(toolbox_private.has_site_admin_access(p_unit_id),false);
 if not admin and not coalesce(toolbox_private.can_read_album_archive(p_unit_id),false)
 and not exists(select 1 from toolbox_private.lp_actor_rows(p_unit_id))
 then raise exception 'Active unit membership required';end if;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
 foreach f in array array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'] loop
  result:=result||jsonb_build_object(f,case when not coalesce(f=any(r.enabled_features),false) then true
   else admin or exists(select 1 from toolbox_private.lp_resolve(p_unit_id,r.matrix) g where g.feature=f) end);
 end loop;
 return jsonb_build_object('enforced',r.unit_id is not null,'features',result);
end;$$;
revoke all on function public.get_toolbox_my_leadership_sections(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_my_leadership_sections(uuid) to authenticated;

create or replace function public.get_toolbox_leadership_permission_defaults(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select jsonb_build_object('revision',d.revision,'matrix',d.matrix,'enforced',coalesce(r.revision=d.revision and r.matrix=d.matrix and cardinality(r.enabled_features)=8,false),'updated_at',d.updated_at)
 into result from toolbox_private.leadership_permission_defaults d left join toolbox_private.leadership_permission_release r on r.unit_id=d.unit_id where d.unit_id=p_unit_id;
 return coalesce(result,jsonb_build_object('revision',0,'matrix',null,'enforced',false,'updated_at',null));
end;$$;

create function public.get_toolbox_leadership_permission_release(p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d integer; r toolbox_private.leadership_permission_release%rowtype;
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select revision into d from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
 return jsonb_build_object('defaults_revision',coalesce(d,0),'release_revision',coalesce(r.revision,0),
 'active',r.unit_id is not null,'enabled_features',coalesce(to_jsonb(r.enabled_features),'[]'::jsonb),'released_at',r.released_at);
end;$$;
revoke all on function public.get_toolbox_leadership_permission_release(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_leadership_permission_release(uuid) to authenticated;

create function public.set_toolbox_leadership_permission_release(p_unit_id uuid,p_expected_defaults_revision integer,p_expected_release_revision integer,p_activate boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d toolbox_private.leadership_permission_defaults%rowtype; r toolbox_private.leadership_permission_release%rowtype;
 features text[]:=array['reports','plc-agendas','plc-minutes','committee-minutes','attendance','quartermaster','meeting-plans','announcements'];
begin
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 if p_activate is null or p_expected_defaults_revision is null or p_expected_release_revision is null
 or p_expected_defaults_revision<0 or p_expected_release_revision<0 then raise exception 'Invalid release request';end if;
 perform toolbox_private.lock_family_lifecycle(p_unit_id);
 if not toolbox_private.has_site_admin_access(p_unit_id) then raise exception 'Site Admin access required';end if;
 select * into d from toolbox_private.leadership_permission_defaults where unit_id=p_unit_id for update;
 select * into r from toolbox_private.leadership_permission_release where unit_id=p_unit_id for update;
 if coalesce(d.revision,0)<>p_expected_defaults_revision or coalesce(r.revision,0)<>p_expected_release_revision
 then raise exception 'Permission revisions changed; reload before activation';end if;
 if p_activate then
  if d.unit_id is null or not toolbox_private.valid_leadership_permission_defaults(d.matrix)
  then raise exception 'Save valid unit defaults before activation';end if;
  if r.revision=d.revision and r.matrix=d.matrix and r.enabled_features=features then
   return public.get_toolbox_leadership_permission_release(p_unit_id);
  end if;
  insert into toolbox_private.leadership_permission_release(unit_id,revision,matrix,enabled_features,released_at,released_by)
  values(p_unit_id,d.revision,d.matrix,features,clock_timestamp(),auth.uid())
  on conflict(unit_id) do update set revision=excluded.revision,matrix=excluded.matrix,
   enabled_features=excluded.enabled_features,released_at=excluded.released_at,released_by=excluded.released_by;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'permission.leadership.activated','unit',p_unit_id,
   jsonb_build_object('previous_revision',coalesce(r.revision,0),'revision',d.revision,'features',features));
 elsif r.unit_id is not null then
  delete from toolbox_private.leadership_permission_release where unit_id=p_unit_id;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
  values(p_unit_id,auth.uid(),'permission.leadership.deactivated','unit',p_unit_id,
   jsonb_build_object('previous_revision',r.revision,'revision',0));
 end if;
 return public.get_toolbox_leadership_permission_release(p_unit_id);
end;$$;
revoke all on function public.set_toolbox_leadership_permission_release(uuid,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_toolbox_leadership_permission_release(uuid,integer,integer,boolean) to authenticated;
