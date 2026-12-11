-- Phase 6 security review. No live configuration or member records changed.
-- Reuse the existing unit mutation lock, verified Site Admin predicate, audit
-- records and protected permanent account. Only privileged targets are restricted.

-- Permission-bearing adult assignments and family/account relationships must
-- not be used by a delegated administrator to modify their own or another
-- administrator's effective privileges. Ordinary member operations remain delegated.
create function toolbox_private.adult_permission_target_allowed(p_unit_id uuid,p_member_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select auth.uid() is not null and p_member_id is not null
 and not toolbox_private.is_system_member(p_unit_id,p_member_id)
 and (toolbox_private.has_site_admin_access(p_unit_id) or not exists(
  select 1 from public.member_accounts ma where ma.unit_id=p_unit_id and ma.member_id=p_member_id
   and (ma.profile_id=auth.uid() or exists(select 1 from public.user_roles ur
    where ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code in ('admin','unit_admin')))
 ));
$$;
revoke all on function toolbox_private.adult_permission_target_allowed(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.save_toolbox_adult_position_list(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_positions text[],p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[]; v_unit_codes text[]; v_new_position text; v_new_extra text[];
begin
 perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_positions is null or cardinality(p_unit_positions)>11 or coalesce(array_ndims(p_unit_positions),1)<>1
 or not(p_unit_positions <@ array['scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve']::text[])
 then raise exception 'Invalid adult troop positions';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_unit_codes
 from (select distinct code from unnest(p_unit_positions) as x(code)) canonical;
 if cardinality(v_unit_codes)<>cardinality(p_unit_positions) or array_position(v_unit_codes,null) is not null
 then raise exception 'Invalid adult troop positions';end if;
 v_new_position:=v_unit_codes[1];
 v_new_extra:=coalesce(v_unit_codes[2:cardinality(v_unit_codes)],array[]::text[]);
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from v_new_position or coalesce(v_old.extra_unit_positions,array[]::text[]) is distinct from v_new_extra or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,extra_unit_positions,committee_positions)
  values(p_unit_id,p_member_id,v_new_position,v_new_extra,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,extra_unit_positions=excluded.extra_unit_positions,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

create or replace function public.save_toolbox_adult_positions(p_unit_id uuid,p_member_id uuid,p_expected_version integer,p_unit_position text,p_committee_positions text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_old public.toolbox_adult_positions%rowtype; v_codes text[];
begin
 perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
 if exists(select 1 from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id and cardinality(extra_unit_positions)>0)
 then raise exception 'Multiple positions assigned; refresh Basecamp before saving';end if;
 if not exists(select 1 from public.members where unit_id=p_unit_id and id=p_member_id and member_type='adult' and active)
 then raise exception 'Active adult required';end if;
 if p_unit_position is not null and p_unit_position not in ('scoutmaster','assistant-scoutmaster','chartered-organization-representative','executive-officer','committee-chair','committee-member','new-member-coordinator','unit-chaplain','unit-religious-emblems-coordinator','unit-scouter-reserve','unit-college-scouter-reserve')
 then raise exception 'Invalid adult troop position';end if;
 if p_committee_positions is null or cardinality(p_committee_positions)>15
 or not(p_committee_positions <@ array['secretary','treasurer','advancement','outdoor-activities','equipment','training','membership','fundraising','communications','merit-badge-coordinator','life-to-eagle','youth-protection','transportation','key-3-delegate','cor-delegate']::text[])
 then raise exception 'Invalid committee assignments';end if;
 select coalesce(array_agg(code order by code),array[]::text[]) into v_codes from (select distinct code from unnest(p_committee_positions) as x(code)) as canonical;
 if cardinality(v_codes)<>cardinality(p_committee_positions) or array_position(v_codes,null) is not null
 then raise exception 'Invalid committee assignments';end if;
 select * into v_old from public.toolbox_adult_positions where unit_id=p_unit_id and member_id=p_member_id;
 if coalesce(v_old.version,0) is distinct from p_expected_version then raise exception 'Adult positions changed; refresh before saving';end if;
 if v_old.unit_position is distinct from p_unit_position or coalesce(v_old.committee_positions,array[]::text[]) is distinct from v_codes then
  insert into public.toolbox_adult_positions(unit_id,member_id,unit_position,committee_positions)
  values(p_unit_id,p_member_id,p_unit_position,v_codes)
  on conflict(unit_id,member_id) do update set unit_position=excluded.unit_position,committee_positions=excluded.committee_positions,
   version=public.toolbox_adult_positions.version+1,updated_at=clock_timestamp();
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
  values(p_unit_id,auth.uid(),'adult.positions_updated','member',p_member_id);
 end if;
 return public.get_toolbox_adult_positions(p_unit_id,p_member_id);
end;
$$;

create or replace function public.grant_toolbox_member_role(
    p_unit_id uuid, p_member_id uuid, p_role_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member public.members%rowtype;
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
    if p_role_code = 'scout' then
        raise exception 'Scout account assignment is not enabled pending consent safeguards';
    end if;
    if p_role_code is null or p_role_code not in ('leader','parent','scout') then
        raise exception 'Invalid role';
    end if;
    select m.* into v_member from public.members m
    where m.unit_id = p_unit_id and m.id = p_member_id and m.active
    for update;
    if not found then raise exception 'Select an active member in this unit'; end if;
    select ma.profile_id into v_profile from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;
    if not found then raise exception 'Member has no linked account'; end if;
    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.profile_id = v_profile and ur.unit_id = p_unit_id and ur.role_code = 'admin'
    ) then raise exception 'Administrator account is protected'; end if;
    if not exists (
        select 1 from auth.users u
        where u.id = v_profile and u.email is not null and u.email_confirmed_at is not null
    ) then raise exception 'Applicant must have a verified email'; end if;
    if not ((p_role_code = 'scout' and v_member.member_type = 'youth')
        or (p_role_code in ('parent','leader') and v_member.member_type = 'adult')) then
        raise exception 'Member type does not match role';
    end if;
    -- Parent role may precede the verified family link. Scout-specific access
    -- remains controlled by the active family relationship in each data policy.

    insert into public.user_roles (profile_id,unit_id,role_code)
    values (v_profile,p_unit_id,p_role_code)
    on conflict (profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs (unit_id,actor_profile_id,action,entity_type,entity_id)
        values (p_unit_id,v_actor,'role.granted.' || p_role_code,'member',p_member_id);
    end if;
end;
$$;

create or replace function public.revoke_toolbox_member_role(
    p_unit_id uuid, p_member_id uuid, p_role_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
    if p_role_code is null or p_role_code not in ('leader','parent','scout') then
        raise exception 'Role cannot be revoked through this function';
    end if;

    -- Same member lock used by account approval and membership status changes.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_member_id
    for update;
    if not found then
        raise exception 'Member unavailable';
    end if;

    select ma.profile_id into v_profile
    from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;
    if not found then
        raise exception 'Member has no linked account';
    end if;

    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.unit_id = p_unit_id and ur.profile_id = v_profile
          and ur.role_code = 'admin'
    ) then
        raise exception 'Administrator account is protected';
    end if;

    delete from public.user_roles
    where unit_id = p_unit_id and profile_id = v_profile
      and role_code = p_role_code;
    if not found then
        raise exception 'Role not assigned';
    end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id)
    values (p_unit_id, v_actor, 'role.revoked.' || p_role_code, 'member', p_member_id);
end;
$$;

create or replace function public.set_toolbox_member_active(
    p_unit_id uuid, p_member_id uuid, p_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_member public.members%rowtype;
    v_profile uuid;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
    if p_active is null then
        raise exception 'Invalid membership status';
    end if;

    select m.* into v_member
    from public.members m
    where m.unit_id = p_unit_id and m.id = p_member_id
    for update;
    if not found then
        raise exception 'Member unavailable';
    end if;

    select ma.profile_id into v_profile
    from public.member_accounts ma
    where ma.unit_id = p_unit_id and ma.member_id = p_member_id;

    if v_profile = v_actor or exists (
        select 1 from public.user_roles ur
        where ur.unit_id = p_unit_id and ur.profile_id = v_profile
          and ur.role_code = 'admin'
    ) then
        raise exception 'Administrator membership is protected';
    end if;

    if v_member.active = p_active and p_active then
        return;
    end if;

    -- Also clear stale roles before reactivation. Reapproval is required.
    delete from public.user_roles
    where unit_id = p_unit_id and profile_id = v_profile;

    update public.members set active = p_active
    where unit_id = p_unit_id and id = p_member_id;

    -- Keep the family links for history, but never keep a parent role
    -- when the last linked active Scout has become inactive.
    if not p_active and v_member.member_type = 'youth' then
        with revoked as (
            delete from public.user_roles ur
            using public.member_accounts ma, public.family_relationships fr
            where fr.unit_id = p_unit_id
              and fr.scout_member_id = p_member_id
              and ma.unit_id = fr.unit_id
              and ma.member_id = fr.adult_member_id
              and ur.unit_id = ma.unit_id
              and ur.profile_id = ma.profile_id
              and ur.role_code = 'parent'
              and not exists (
                  select 1 from public.family_relationships remaining
                  join public.members child
                    on child.unit_id = remaining.unit_id
                   and child.id = remaining.scout_member_id
                  where remaining.unit_id = fr.unit_id
                    and remaining.adult_member_id = fr.adult_member_id
                    and child.active
              )
            returning ma.member_id
        )
        insert into public.audit_logs
            (unit_id, actor_profile_id, action, entity_type, entity_id, details)
        select p_unit_id, v_actor, 'role.revoked.parent', 'member', member_id,
            jsonb_build_object('reason','no_active_linked_scout',
                               'scout_member_id',p_member_id)
        from revoked;
    end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id)
    values (p_unit_id, v_actor,
        case when p_active then 'member.reactivated' else 'member.deactivated' end,
        'member', p_member_id);
end;
$$;

create or replace function public.set_toolbox_family_relationship(
    p_unit_id uuid,
    p_adult_member_id uuid,
    p_scout_member_id uuid,
    p_relationship_type text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_old_type text;
begin
    if v_actor is null
       or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_adult_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;

    if p_relationship_type is null
       or p_relationship_type not in ('parent','guardian') then
        raise exception 'Invalid relationship type';
    end if;

    -- Use the same adult-member lock as role grant and approval.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_adult_member_id
      and member_type = 'adult' and active
    for update;
    if not found then
        raise exception 'Select an active adult in this unit';
    end if;

    perform 1 from public.members
    where unit_id = p_unit_id and id = p_scout_member_id
      and member_type = 'youth' and active
    for update;
    if not found then
        raise exception 'Select an active Scout in this unit';
    end if;

    select relationship_type into v_old_type
    from public.family_relationships
    where unit_id = p_unit_id
      and adult_member_id = p_adult_member_id
      and scout_member_id = p_scout_member_id;

    if v_old_type = p_relationship_type then return; end if;

    insert into public.family_relationships
        (unit_id, adult_member_id, scout_member_id, relationship_type)
    values (p_unit_id, p_adult_member_id, p_scout_member_id, p_relationship_type)
    on conflict (unit_id, adult_member_id, scout_member_id)
    do update set relationship_type = excluded.relationship_type;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id, details)
    values (
        p_unit_id, v_actor,
        case when v_old_type is null then 'family.linked' else 'family.updated' end,
        'member', p_adult_member_id,
        jsonb_build_object('scout_member_id', p_scout_member_id,
                           'previous_relationship_type', v_old_type,
                           'relationship_type', p_relationship_type)
    );
end;
$$;

create or replace function public.remove_toolbox_family_relationship(
    p_unit_id uuid,
    p_adult_member_id uuid,
    p_scout_member_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_old_type text;
    v_profile uuid;
begin
    if v_actor is null
       or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_adult_member_id) then raise exception 'Site Admin must manage administrator assignments and access';end if;

    -- Permit removing historical links even when a member is inactive.
    perform 1 from public.members
    where unit_id = p_unit_id and id = p_adult_member_id
      and member_type = 'adult'
    for update;
    if not found then raise exception 'Adult member unavailable'; end if;

    delete from public.family_relationships
    where unit_id = p_unit_id
      and adult_member_id = p_adult_member_id
      and scout_member_id = p_scout_member_id
    returning relationship_type into v_old_type;

    if not found then raise exception 'Family relationship unavailable'; end if;

    insert into public.audit_logs
        (unit_id, actor_profile_id, action, entity_type, entity_id, details)
    values (p_unit_id, v_actor, 'family.unlinked', 'member', p_adult_member_id,
        jsonb_build_object('scout_member_id', p_scout_member_id,
                           'previous_relationship_type', v_old_type));

    -- If no active linked Scout remains, remove only the parent role.
    -- Preserve any independently assigned leader or administrator role.
    if not exists (
        select 1 from public.family_relationships fr
        join public.members child on child.unit_id = fr.unit_id
          and child.id = fr.scout_member_id
        where fr.unit_id = p_unit_id
          and fr.adult_member_id = p_adult_member_id and child.active
    ) then
        select profile_id into v_profile from public.member_accounts
        where unit_id = p_unit_id and member_id = p_adult_member_id;

        delete from public.user_roles
        where unit_id = p_unit_id and profile_id = v_profile and role_code = 'parent';

        if found then
            insert into public.audit_logs
                (unit_id, actor_profile_id, action, entity_type, entity_id, details)
            values (p_unit_id, v_actor, 'role.revoked.parent', 'member',
                    p_adult_member_id,
                    jsonb_build_object('reason','no_active_linked_scout'));
        end if;
    end if;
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
  where ma.unit_id=p_unit_id and ma.member_id=p_member_id and ma.profile_id=auth.uid() and ur.role_code in ('admin','unit_admin','leader','parent')
 ))) then raise exception 'Adult profile access required';end if;
 select jsonb_build_object('unit_position',case when v_member.active then ap.unit_position else null end,
  'unit_positions',case when v_member.active then array_remove(array_prepend(ap.unit_position,coalesce(ap.extra_unit_positions,array[]::text[])),null) else array[]::text[] end,
  'committee_positions',case when v_member.active then coalesce(ap.committee_positions,array[]::text[]) else array[]::text[] end,
  'version',coalesce(ap.version,0),'can_manage',v_admin and v_member.active and toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id))
 into v_result from public.members m
 left join public.toolbox_adult_positions ap on ap.unit_id=m.unit_id and ap.member_id=m.id
 where m.unit_id=p_unit_id and m.id=p_member_id;
 return v_result;
end;
$$;

create or replace function public.approve_toolbox_member_request(
 p_request_id uuid,p_role text,p_member_id uuid,p_member_name text,
 p_related_member_id uuid,p_related_name text,p_relationship_type text,
 p_guardian_confirmed boolean,p_identity_verified boolean
)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_unit uuid;
 v_request public.access_requests%rowtype;
 v_member public.members%rowtype;
 v_related public.members%rowtype;
 v_type text;
 v_related_type text;
 v_adult uuid;
 v_scout uuid;
 v_name text;
 v_existing uuid;
begin
 if v_actor is null or p_identity_verified is distinct from true or p_role is null
 or p_role not in ('leader','parent','scout') then raise exception 'Verify identity and select a valid role';end if;
 select ar.unit_id into v_unit from public.access_requests ar
 join public.units u on u.id=ar.unit_id and u.slug='troop-120'
 where ar.id=p_request_id and toolbox_private.can_manage_unit_permission(ar.unit_id,'members');
 if not found then raise exception 'Request unavailable or access denied';end if;
 perform toolbox_private.lock_unit_permission(v_unit,'members');
 select * into v_request from public.access_requests ar where ar.id=p_request_id and ar.unit_id=v_unit
 and toolbox_private.can_manage_unit_permission(v_unit,'members') for update;
 if not found or v_request.profile_id=v_actor or v_request.status<>'pending' then raise exception 'Request cannot be reviewed';end if;
 perform 1 from public.profiles where id=v_request.profile_id for update;
 if not found then raise exception 'Applicant profile unavailable';end if;
 if not exists(select 1 from auth.users u where u.id=v_request.profile_id and u.email is not null and u.email_confirmed_at is not null)
 then raise exception 'Applicant must have a verified email';end if;
 v_type:=case when p_role='scout' then 'youth' else 'adult' end;
 select ma.member_id into v_existing from public.member_accounts ma where ma.unit_id=v_unit and ma.profile_id=v_request.profile_id;
 if v_existing is not null and p_member_id is distinct from v_existing then raise exception 'Account is already linked to a member';end if;
 if p_member_id is not null then
  select * into v_member from public.members m where m.id=p_member_id and m.unit_id=v_unit and m.active and m.member_type=v_type for update;
  if not found then raise exception 'Select an active member matching the role';end if;
  if exists(select 1 from public.member_accounts ma where ma.unit_id=v_unit and ma.member_id=v_member.id and ma.profile_id<>v_request.profile_id)
  then raise exception 'Member is already linked to a different account';end if;
 else
  v_name:=btrim(coalesce(p_member_name,''));
  if char_length(v_name) not between 1 and 100 then raise exception 'Enter a verified member name';end if;
  insert into public.members(unit_id,display_name,member_type,active) values(v_unit,v_name,v_type,true) returning * into v_member;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
   values(v_unit,v_actor,'member.created.onboarding','member',v_member.id);
 end if;
 if v_type='adult' then
  if not toolbox_private.adult_permission_target_allowed(v_unit,v_member.id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
 end if;
 if p_role='leader' then
  if p_related_member_id is not null or nullif(btrim(coalesce(p_related_name,'')),'') is not null or p_guardian_confirmed is true then
   raise exception 'Family details are not needed for adult leader approval';end if;
 else
  v_related_type:=case when p_role='scout' then 'adult' else 'youth' end;
  if p_related_member_id is not null or nullif(btrim(coalesce(p_related_name,'')),'') is not null then
   if p_relationship_type is null or p_relationship_type not in ('parent','guardian') then raise exception 'Select the verified family relationship';end if;
   if p_role='scout' and p_guardian_confirmed is distinct from true then raise exception 'Verified parent or guardian permission required';end if;
   if p_related_member_id is not null then
    select * into v_related from public.members m where m.id=p_related_member_id and m.unit_id=v_unit and m.active and m.member_type=v_related_type for update;
    if not found then raise exception 'Select an active related member';end if;
   else
    v_name:=btrim(coalesce(p_related_name,''));
    if char_length(v_name) not between 1 and 100 then raise exception 'Enter a verified related member name';end if;
    insert into public.members(unit_id,display_name,member_type,active) values(v_unit,v_name,v_related_type,true) returning * into v_related;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
     values(v_unit,v_actor,'member.created.onboarding','member',v_related.id);
   end if;
   v_adult:=case when p_role='scout' then v_related.id else v_member.id end;
   v_scout:=case when p_role='scout' then v_member.id else v_related.id end;
   if exists(select 1 from public.family_relationships fr where fr.unit_id=v_unit and fr.adult_member_id=v_adult and fr.scout_member_id=v_scout and fr.relationship_type<>p_relationship_type)
    then raise exception 'Existing family relationship differs; verify it in Accounts and Members';end if;
   if not exists(select 1 from public.family_relationships fr where fr.unit_id=v_unit and fr.adult_member_id=v_adult and fr.scout_member_id=v_scout) then
    if not toolbox_private.adult_permission_target_allowed(v_unit,v_adult) then raise exception 'Site Admin must manage administrator assignments and access';end if;
    insert into public.family_relationships(unit_id,adult_member_id,scout_member_id,relationship_type) values(v_unit,v_adult,v_scout,p_relationship_type);
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
     values(v_unit,v_actor,'family.linked.onboarding','member',v_scout,jsonb_build_object('adult_member_id',v_adult,'relationship_type',p_relationship_type));
   end if;
   if p_role='scout' then perform public.record_toolbox_scout_consent(v_unit,v_scout,v_adult,true);end if;
  end if;
  -- An adult may be approved as a Parent before their Scout is registered.
  -- When related details are supplied, all existing verification remains required.
  if p_role='scout' and not toolbox_private.scout_account_consent_valid(v_unit,v_member.id) then raise exception 'Verified parent or guardian permission required';end if;
 end if;
 insert into public.member_accounts(profile_id,unit_id,member_id) values(v_request.profile_id,v_unit,v_member.id)
 on conflict(profile_id,unit_id) do nothing;
 if not exists(select 1 from public.member_accounts ma where ma.profile_id=v_request.profile_id and ma.unit_id=v_unit and ma.member_id=v_member.id)
  then raise exception 'Account is already linked to a member';end if;
 insert into public.user_roles(profile_id,unit_id,role_code) values(v_request.profile_id,v_unit,p_role)
 on conflict(profile_id,unit_id,role_code) do nothing;
 update public.access_requests set status='approved',assigned_role=p_role,reviewed_at=clock_timestamp(),reviewed_by=v_actor where id=p_request_id;
 insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
 values(v_unit,v_actor,'role.granted.'||p_role,'member',v_member.id),
       (v_unit,v_actor,'access.approved','access_request',p_request_id);
 return v_member.id;
end;$$;

create or replace function public.review_toolbox_access(
    p_request_id uuid,
    p_approve boolean,
    p_member_id uuid,
    p_assigned_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_request public.access_requests%rowtype;
    v_member public.members%rowtype;
    v_unit uuid;
begin
    if v_actor is null or p_approve is null then
        raise exception 'Invalid review';
    end if;

    select ar.unit_id into v_unit
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members');
    if not found then
        raise exception 'Request unavailable or access denied';
    end if;
    perform toolbox_private.lock_unit_permission(v_unit,'members');

    select ar.* into v_request
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.can_manage_unit_permission(ar.unit_id,'members')
    for update;

    if not found then
        raise exception 'Request unavailable or access denied';
    end if;

    if v_request.profile_id = v_actor
        or v_request.status <> 'pending'
    then
        raise exception 'Request cannot be reviewed';
    end if;

    if not p_approve and p_assigned_role is not null then
        raise exception 'Denied requests cannot assign a role';
    end if;

    if p_approve then
        if p_assigned_role = 'scout' then
            raise exception 'Scout account assignment is not enabled pending consent safeguards';
        end if;
        if p_assigned_role is null or p_assigned_role not in ('leader','parent','scout') then
            raise exception 'Administrator must select a valid role';
        end if;
        -- Serialize approvals for the same account.
        perform 1 from public.profiles
        where id = v_request.profile_id
        for update;

        if not exists (
            select 1 from auth.users u
            where u.id = v_request.profile_id
              and u.email is not null
              and u.email_confirmed_at is not null
        ) then
            raise exception 'Applicant must have a verified email';
        end if;

        select m.* into v_member
        from public.members m
        where m.id = p_member_id
          and m.unit_id = v_request.unit_id
          and m.active
        for update;

        if not found then
            raise exception 'Select an active member in this unit';
        end if;

        if not (
            (p_assigned_role = 'scout'
                and v_member.member_type = 'youth')
            or
            (p_assigned_role in ('parent', 'leader')
                and v_member.member_type = 'adult')
        ) then
            raise exception 'Member type does not match role';
        end if;

        if v_member.member_type='adult' then
            if not toolbox_private.adult_permission_target_allowed(v_request.unit_id,v_member.id) then raise exception 'Site Admin must manage administrator assignments and access';end if;
        end if;

        if p_assigned_role = 'parent'
            and not exists (
                select 1
                from public.family_relationships fr
                join public.members child
                  on child.unit_id = fr.unit_id
                 and child.id = fr.scout_member_id
                where fr.unit_id = v_request.unit_id
                  and fr.adult_member_id = v_member.id
                  and child.active
            )
        then
            raise exception 'Verified family relationship required';
        end if;

        insert into public.member_accounts (
            profile_id, unit_id, member_id
        )
        values (
            v_request.profile_id, v_request.unit_id, v_member.id
        )
        on conflict (profile_id, unit_id) do nothing;

        if not exists (
            select 1 from public.member_accounts ma
            where ma.profile_id = v_request.profile_id
              and ma.unit_id = v_request.unit_id
              and ma.member_id = v_member.id
        ) then
            raise exception 'Account is linked to a different member';
        end if;

        insert into public.user_roles (
            profile_id, unit_id, role_code
        )
        values (
            v_request.profile_id, v_request.unit_id,
            p_assigned_role
        )
        on conflict (profile_id, unit_id, role_code) do nothing;
    end if;

    if p_approve then
        insert into public.audit_logs (unit_id, actor_profile_id, action, entity_type, entity_id)
        values (v_request.unit_id, v_actor, 'role.granted.' || p_assigned_role, 'member', p_member_id);
    end if;

    update public.access_requests
    set status = case when p_approve then 'approved' else 'denied' end,
        assigned_role = case when p_approve then p_assigned_role else null end,
        reviewed_at = clock_timestamp(),
        reviewed_by = v_actor
    where id = v_request.id;

    insert into public.audit_logs (
        unit_id, actor_profile_id, action, entity_type, entity_id
    )
    values (
        v_request.unit_id, v_actor,
        case when p_approve then 'access.approved' else 'access.denied' end,
        'access_request', v_request.id
    );
end;
$$;
