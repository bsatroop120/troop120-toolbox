-- 094: Allow verified adult Parent role assignment and onboarding before a Scout is registered.
-- No family relationships are inferred, and no Scout-specific access policy is changed.
-- Existing automatic revocation on removal/deactivation of a last active linked Scout remains intact.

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
    if v_actor is null or not toolbox_private.has_staff_access(p_unit_id,true) then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_family_lifecycle(p_unit_id);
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

create or replace function public.manage_toolbox_administrator_role(p_unit_id uuid,p_member_id uuid,p_role_code text,p_grant boolean)
returns void language plpgsql security definer set search_path=''
as $$
declare
    v_actor uuid:=auth.uid();
    v_profile uuid;
    v_permanent uuid;
begin
    perform toolbox_private.lock_family_lifecycle(p_unit_id);
    if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
      raise exception 'Administrator access required';
    end if;
    if p_grant is null or p_role_code is null or p_role_code not in ('admin','leader','parent')
       or (p_grant and p_role_code='admin') then raise exception 'Invalid role change';end if;

    perform 1 from public.members m where m.unit_id=p_unit_id and m.id=p_member_id
      and m.active and m.member_type='adult' for update;
    if not found then raise exception 'Select an active adult member in this unit';end if;
    select ma.profile_id into v_profile from public.member_accounts ma
      where ma.unit_id=p_unit_id and ma.member_id=p_member_id;
    if not found then raise exception 'Member has no linked account';end if;
    if v_profile=v_actor then raise exception 'Cannot change your own administrator roles';end if;
    if not exists(select 1 from public.user_roles where unit_id=p_unit_id and profile_id=v_profile and role_code='admin') then
      raise exception 'Account roles changed; refresh before editing';
    end if;

    if p_grant then
      if not exists(select 1 from auth.users where id=v_profile and email is not null and email_confirmed_at is not null) then
        raise exception 'Applicant must have a verified email';
      end if;
      -- Parent is independent of the timing of Scout registration.
      insert into public.user_roles(profile_id,unit_id,role_code) values(v_profile,p_unit_id,p_role_code)
        on conflict(profile_id,unit_id,role_code) do nothing;
      if found then
        insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
          values(p_unit_id,v_actor,'role.granted.'||p_role_code,'member',p_member_id);
      end if;
      return;
    end if;

    if p_role_code='admin' then
      v_permanent:=toolbox_private.bind_permanent_administrator(p_unit_id);
      if v_permanent=v_profile then raise exception 'Permanent administrator role is protected';end if;
      if v_permanent is null or not toolbox_private.permanent_administrator_ready(p_unit_id) then
        raise exception 'Permanent administrator is not ready; administrator removal is disabled';
      end if;
      if not exists(
        select 1 from public.user_roles ur
        join public.member_accounts ma on ma.unit_id=ur.unit_id and ma.profile_id=ur.profile_id
        join public.members m on m.unit_id=ma.unit_id and m.id=ma.member_id
        where ur.unit_id=p_unit_id and ur.role_code='admin' and ur.profile_id<>v_profile
          and m.active and m.member_type='adult'
      ) then raise exception 'Cannot remove the last active administrator';end if;
    end if;
    delete from public.user_roles where unit_id=p_unit_id and profile_id=v_profile and role_code=p_role_code;
    if not found then raise exception 'Role not assigned';end if;
    insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
      values(p_unit_id,v_actor,'role.revoked.'||p_role_code,'member',p_member_id);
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
 where ar.id=p_request_id and toolbox_private.has_staff_access(ar.unit_id,true);
 if not found then raise exception 'Request unavailable or access denied';end if;
 perform toolbox_private.lock_family_lifecycle(v_unit);
 select * into v_request from public.access_requests ar where ar.id=p_request_id and ar.unit_id=v_unit
 and toolbox_private.has_staff_access(v_unit,true) for update;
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
