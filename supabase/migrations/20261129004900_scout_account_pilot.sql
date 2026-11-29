-- 049: supervised Scout account pilot. Old fictional consent never confers access.
create table toolbox_private.scout_account_consent_events (
    id uuid primary key default gen_random_uuid(),
    unit_id uuid not null,
    scout_member_id uuid not null,
    adult_member_id uuid not null,
    scout_type text not null default 'youth' check (scout_type = 'youth'),
    adult_type text not null default 'adult' check (adult_type = 'adult'),
    decision text not null check (decision in ('confirmed','withdrawn')),
    notice_version text not null check (notice_version = 'scout-account-pilot-v1'),
    recorded_by uuid,
    recorded_at timestamptz not null default clock_timestamp(),
    foreign key (unit_id, scout_member_id, scout_type)
        references public.members(unit_id,id,member_type) on delete restrict,
    foreign key (unit_id, adult_member_id, adult_type)
        references public.members(unit_id,id,member_type) on delete restrict
);

create index scout_account_consent_events_lookup_idx
    on toolbox_private.scout_account_consent_events(unit_id,scout_member_id,recorded_at desc,id);

alter table toolbox_private.scout_account_consent_events enable row level security;
revoke all on table toolbox_private.scout_account_consent_events
    from public,anon,authenticated;

-- Administrator attests to independently verified actual guardian permission; no automatic grant.
create function public.record_toolbox_scout_consent(
    p_unit_id uuid, p_scout_member_id uuid, p_adult_member_id uuid,
    p_confirmed boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_actor uuid := auth.uid();
    v_event uuid;
begin
    if v_actor is null or not toolbox_private.has_staff_access(p_unit_id,true) then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_family_lifecycle(p_unit_id);

    if p_confirmed is null then raise exception 'Consent decision required'; end if;

    if not exists (
        select 1 from public.members
        where unit_id=p_unit_id and id=p_scout_member_id and member_type='youth'
          and (active or not p_confirmed)
    ) then raise exception 'Select an eligible Scout in this unit'; end if;

    if not exists (
        select 1 from public.members
        where unit_id=p_unit_id and id=p_adult_member_id and member_type='adult'
          and (active or not p_confirmed)
    ) then raise exception 'Select an eligible adult in this unit'; end if;

    if p_confirmed and not exists (
        select 1 from public.family_relationships
        where unit_id=p_unit_id and scout_member_id=p_scout_member_id
          and adult_member_id=p_adult_member_id
    ) then raise exception 'Verified family relationship required'; end if;

    -- Withdrawal can be recorded for a previously confirmed pair even if
    -- the relationship has since been removed or either member deactivated.
    if not p_confirmed and not exists (
        select 1 from toolbox_private.scout_account_consent_events
        where unit_id=p_unit_id and scout_member_id=p_scout_member_id
          and adult_member_id=p_adult_member_id and decision='confirmed'
    ) then raise exception 'No prior account consent for this relationship'; end if;

    insert into toolbox_private.scout_account_consent_events
        (unit_id,scout_member_id,adult_member_id,decision,notice_version,recorded_by)
    values (p_unit_id,p_scout_member_id,p_adult_member_id,
        case when p_confirmed then 'confirmed' else 'withdrawn' end,
        'scout-account-pilot-v1',v_actor)
    returning id into v_event;

    insert into public.audit_logs
        (unit_id,actor_profile_id,action,entity_type,entity_id,details)
    values (p_unit_id,v_actor,
        case when p_confirmed then 'consent.account_confirmed' else 'consent.account_withdrawn' end,
        'member',p_scout_member_id,
        jsonb_build_object('consent_event_id',v_event,'adult_member_id',p_adult_member_id,
                           'notice_version','scout-account-pilot-v1'));

    -- No access is granted here. Defensive removal on withdrawal.
    if not p_confirmed then
        delete from public.user_roles ur using public.member_accounts ma
        where ma.unit_id=p_unit_id and ma.member_id=p_scout_member_id
          and ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id
          and ur.role_code='scout';
        if found then
            insert into public.audit_logs
                (unit_id,actor_profile_id,action,entity_type,entity_id,details)
            values (p_unit_id,v_actor,'role.revoked.scout','member',p_scout_member_id,
                jsonb_build_object('reason','guardian_consent_withdrawn'));
        end if;
    end if;
    return v_event;
end;
$$;
revoke all on function public.record_toolbox_scout_consent(uuid,uuid,uuid,boolean)
    from public,anon,authenticated;
grant execute on function public.record_toolbox_scout_consent(uuid,uuid,uuid,boolean)
    to authenticated;

create function public.list_toolbox_scout_consent(
    p_unit_id uuid,
    p_scout_member_id uuid,
    p_offset integer default 0
)
returns table (
    event_id uuid,
    adult_member_id uuid,
    adult_name text,
    decision text,
    notice_version text,
    recorded_at timestamptz,
    recorded_by uuid,
    currently_linked boolean,
    adult_active boolean,
    scout_active boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if auth.uid() is null
       or not toolbox_private.has_staff_access(p_unit_id,true) then
        raise exception 'Administrator access required';
    end if;
    if p_offset is null or p_offset < 0 then
        raise exception 'Invalid history offset';
    end if;
    if not exists (
        select 1 from public.members m
        where m.unit_id=p_unit_id and m.id=p_scout_member_id
          and m.member_type='youth'
    ) then
        raise exception 'Scout unavailable in this unit';
    end if;

    -- Historical events remain visible to admins after unlink/deactivation.
    -- Return only one Scout's history, never the full private consent table.
    -- A page contains at most 100 records; request subsequent pages as needed.
    return query
    select e.id, e.adult_member_id, a.display_name, e.decision,
           e.notice_version, e.recorded_at, e.recorded_by,
           exists (
               select 1 from public.family_relationships fr
               where fr.unit_id=e.unit_id
                 and fr.adult_member_id=e.adult_member_id
                 and fr.scout_member_id=e.scout_member_id
           ),
           a.active, s.active
    from toolbox_private.scout_account_consent_events e
    join public.members a
      on a.unit_id=e.unit_id and a.id=e.adult_member_id
    join public.members s
      on s.unit_id=e.unit_id and s.id=e.scout_member_id
    where e.unit_id=p_unit_id and e.scout_member_id=p_scout_member_id
    order by e.recorded_at desc,e.id desc
    limit 100 offset p_offset;
end;
$$;

revoke all on function public.list_toolbox_scout_consent(uuid,uuid,integer)
    from public,anon,authenticated;
grant execute on function public.list_toolbox_scout_consent(uuid,uuid,integer)
    to authenticated;

create function toolbox_private.scout_account_consent_valid(p_unit_id uuid,p_scout_member_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((
  select e.decision='confirmed' and exists(
   select 1 from public.family_relationships fr
   join public.members a on a.unit_id=fr.unit_id and a.id=fr.adult_member_id and a.active
   join public.members s on s.unit_id=fr.unit_id and s.id=fr.scout_member_id and s.active
   where fr.unit_id=e.unit_id and fr.scout_member_id=e.scout_member_id and fr.adult_member_id=e.adult_member_id
  )
  from toolbox_private.scout_account_consent_events e
  where e.unit_id=p_unit_id and e.scout_member_id=p_scout_member_id
  order by e.recorded_at desc,e.id desc limit 1
 ),false);
$$;
revoke all on function toolbox_private.scout_account_consent_valid(uuid,uuid) from public,anon,authenticated,service_role;
-- Invalidate latest consent when guardian link or active membership is lost.
create function toolbox_private.invalidate_scout_account_consent()
returns trigger language plpgsql security definer set search_path='' as $$
declare e record; v_event uuid; v_unit uuid:=old.unit_id; v_adult uuid; v_scout uuid;
begin
 if tg_table_name='family_relationships' then
  v_adult:=old.adult_member_id;v_scout:=old.scout_member_id;
 elsif old.member_type='adult' then
  v_adult:=old.id;
 else
  v_scout:=old.id;
 end if;
 for e in
  select q.* from (
   select distinct on (scout_member_id) * from toolbox_private.scout_account_consent_events
   where unit_id=v_unit and (v_scout is null or scout_member_id=v_scout)
   order by scout_member_id,recorded_at desc,id desc
  ) q where q.decision='confirmed' and (v_adult is null or q.adult_member_id=v_adult)
 loop
  insert into toolbox_private.scout_account_consent_events(unit_id,scout_member_id,adult_member_id,decision,notice_version,recorded_by)
  values(e.unit_id,e.scout_member_id,e.adult_member_id,'withdrawn','scout-account-pilot-v1',auth.uid()) returning id into v_event;
  delete from public.user_roles ur using public.member_accounts ma
   where ma.unit_id=e.unit_id and ma.member_id=e.scout_member_id and ur.unit_id=ma.unit_id and ur.profile_id=ma.profile_id and ur.role_code='scout';
  if found then
   insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
   values(e.unit_id,auth.uid(),'role.revoked.scout','member',e.scout_member_id,jsonb_build_object('reason','consent_relationship_or_membership_lost'));
  end if;
  insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id,details)
   values(e.unit_id,auth.uid(),'consent.account_invalidated','member',e.scout_member_id,jsonb_build_object('consent_event_id',v_event,'adult_member_id',e.adult_member_id));
 end loop;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
revoke all on function toolbox_private.invalidate_scout_account_consent() from public,anon,authenticated,service_role;
create trigger scout_account_consent_on_family_unlink after delete on public.family_relationships
 for each row execute function toolbox_private.invalidate_scout_account_consent();
create trigger scout_account_consent_on_deactivate after update of active on public.members
 for each row when(old.active and not new.active) execute function toolbox_private.invalidate_scout_account_consent();
create function public.grant_toolbox_scout_role(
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
    if p_role_code is distinct from 'scout' then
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
    if p_role_code = 'parent' and not exists (
        select 1 from public.family_relationships fr
        join public.members child on child.unit_id = fr.unit_id and child.id = fr.scout_member_id
        where fr.unit_id = p_unit_id and fr.adult_member_id = p_member_id and child.active
    ) then raise exception 'Verified family relationship required'; end if;

    if p_role_code = 'scout' and not toolbox_private.scout_account_consent_valid(p_unit_id,p_member_id) then
        raise exception 'Verified parent or guardian permission required';
    end if;
    insert into public.user_roles (profile_id,unit_id,role_code)
    values (v_profile,p_unit_id,p_role_code)
    on conflict (profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs (unit_id,actor_profile_id,action,entity_type,entity_id)
        values (p_unit_id,v_actor,'role.granted.' || p_role_code,'member',p_member_id);
    end if;
end;
$$;

create function public.review_toolbox_scout_access(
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
      and toolbox_private.has_staff_access(ar.unit_id, true);
    if not found then
        raise exception 'Request unavailable or access denied';
    end if;
    perform toolbox_private.lock_family_lifecycle(v_unit);

    select ar.* into v_request
    from public.access_requests ar
    where ar.id = p_request_id
      and toolbox_private.has_staff_access(ar.unit_id, true)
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

    if p_approve is distinct from true then raise exception 'Scout approval requires confirmation'; end if;
    if p_approve then
        if p_assigned_role is distinct from 'scout' then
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

        if p_assigned_role = 'scout' and not toolbox_private.scout_account_consent_valid(v_request.unit_id,v_member.id) then
            raise exception 'Verified parent or guardian permission required';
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



revoke all on function public.grant_toolbox_scout_role(uuid,uuid,text),public.review_toolbox_scout_access(uuid,boolean,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.grant_toolbox_scout_role(uuid,uuid,text),public.review_toolbox_scout_access(uuid,boolean,uuid,text) to authenticated;
