-- Preserve adult troop roles across unit-scoped deactivation and reactivation.
create table toolbox_private.inactive_adult_roles (
    unit_id uuid not null,
    member_id uuid not null,
    profile_id uuid not null,
    role_code text not null check (role_code <> 'admin'),
    primary key (unit_id, member_id, role_code),
    foreign key (unit_id, member_id)
        references public.members(unit_id, id) on delete cascade
);

revoke all on table toolbox_private.inactive_adult_roles
    from public, anon, authenticated, service_role;

create table toolbox_private.inactive_adult_positions (
    unit_id uuid not null,
    member_id uuid not null,
    unit_position text,
    extra_unit_positions text[] not null,
    committee_positions text[] not null,
    primary key (unit_id, member_id),
    foreign key (unit_id, member_id)
        references public.members(unit_id, id) on delete cascade
);

revoke all on table toolbox_private.inactive_adult_positions
    from public, anon, authenticated, service_role;

-- Recover the last audited role state for already-inactive adults where the
-- audit log proves the assignment was in effect immediately before deactivation.
with inactive as (
    select m.unit_id, m.id as member_id, ma.profile_id,
        (select max(l.occurred_at)
         from public.audit_logs l
         where l.unit_id = m.unit_id and l.entity_type = 'member'
           and l.entity_id = m.id and l.action = 'member.deactivated') as deactivated_at
    from public.members m
    join public.member_accounts ma
      on ma.unit_id = m.unit_id and ma.member_id = m.id
    where m.member_type = 'adult' and not m.active
), windows as (
    select i.*,
        coalesce((
            select max(l.occurred_at)
            from public.audit_logs l
            where l.unit_id = i.unit_id and l.entity_type = 'member'
              and l.entity_id = i.member_id
              and l.action in ('member.created', 'member.reactivated')
              and l.occurred_at < i.deactivated_at
        ), '-infinity'::timestamptz) as active_since
    from inactive i
    where i.deactivated_at is not null
), role_events as (
    select distinct on (w.unit_id, w.member_id, split_part(l.action, '.', 3))
        w.unit_id, w.member_id, w.profile_id,
        split_part(l.action, '.', 3) as role_code, l.action
    from windows w
    join public.audit_logs l
      on l.unit_id = w.unit_id and l.entity_type = 'member'
     and l.entity_id = w.member_id
     and l.action ~ '^role\.(granted|revoked)\.[a-z0-9_]+$'
     and l.occurred_at >= w.active_since
     and l.occurred_at < w.deactivated_at
    order by w.unit_id, w.member_id, split_part(l.action, '.', 3),
        l.occurred_at desc, l.id desc
)
insert into toolbox_private.inactive_adult_roles(unit_id, member_id, profile_id, role_code)
select unit_id, member_id, profile_id, role_code
from role_events
where action like 'role.granted.%' and role_code <> 'admin'
on conflict do nothing;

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
    v_restored_roles text[] := array[]::text[];
    v_skipped_roles text[] := array[]::text[];
    v_restored_positions integer := 0;
begin
    if v_actor is null or not toolbox_private.can_manage_unit_permission(p_unit_id,'members') then
        raise exception 'Administrator access required';
    end if;
    perform toolbox_private.lock_unit_permission(p_unit_id,'members');
    if not toolbox_private.adult_permission_target_allowed(p_unit_id,p_member_id) then
        raise exception 'Site Admin must manage administrator assignments and access';
    end if;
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

    if v_member.active = p_active then
        return;
    end if;

    if not p_active and v_member.member_type = 'adult' then
        delete from toolbox_private.inactive_adult_positions
        where unit_id = p_unit_id and member_id = p_member_id;

        insert into toolbox_private.inactive_adult_positions
            (unit_id, member_id, unit_position, extra_unit_positions, committee_positions)
        select p_unit_id, p_member_id, ap.unit_position,
               ap.extra_unit_positions, ap.committee_positions
        from public.toolbox_adult_positions ap
        where ap.unit_id = p_unit_id and ap.member_id = p_member_id
          and (ap.unit_position is not null
               or cardinality(ap.extra_unit_positions) > 0
               or cardinality(ap.committee_positions) > 0);

        if v_profile is not null then
            delete from toolbox_private.inactive_adult_roles
            where unit_id = p_unit_id and member_id = p_member_id;

            insert into toolbox_private.inactive_adult_roles
                (unit_id, member_id, profile_id, role_code)
            select ur.unit_id, p_member_id, ur.profile_id, ur.role_code
            from public.user_roles ur
            where ur.unit_id = p_unit_id and ur.profile_id = v_profile
              and ur.role_code <> 'admin';
        end if;
    end if;

    -- Removing roles blocks this unit's access while retaining account and family records.
    delete from public.user_roles
    where unit_id = p_unit_id and profile_id = v_profile;

    update public.members set active = p_active
    where unit_id = p_unit_id and id = p_member_id;

    if p_active and v_member.member_type = 'adult' then
        if v_profile is not null then
            select coalesce(array_agg(r.role_code order by r.role_code), array[]::text[])
            into v_skipped_roles
            from toolbox_private.inactive_adult_roles r
            where r.unit_id = p_unit_id and r.member_id = p_member_id
              and r.profile_id = v_profile and r.role_code = 'parent'
              and not exists (
                  select 1 from public.family_relationships fr
                  join public.members scout
                    on scout.unit_id = fr.unit_id and scout.id = fr.scout_member_id
                  where fr.unit_id = p_unit_id and fr.adult_member_id = p_member_id
                    and scout.active and scout.member_type = 'youth'
              );

            select coalesce(array_agg(r.role_code order by r.role_code), array[]::text[])
            into v_restored_roles
            from toolbox_private.inactive_adult_roles r
            where r.unit_id = p_unit_id and r.member_id = p_member_id
              and r.profile_id = v_profile
              and (r.role_code <> 'parent' or not ('parent' = any(v_skipped_roles)));

            insert into public.user_roles(profile_id, unit_id, role_code)
            select r.profile_id, r.unit_id, r.role_code
            from toolbox_private.inactive_adult_roles r
            where r.unit_id = p_unit_id and r.member_id = p_member_id
              and r.profile_id = v_profile
              and (r.role_code <> 'parent' or not ('parent' = any(v_skipped_roles)))
            on conflict do nothing;

            delete from toolbox_private.inactive_adult_roles
            where unit_id = p_unit_id and member_id = p_member_id;
        end if;

        update public.toolbox_adult_positions ap
        set unit_position = saved.unit_position,
            extra_unit_positions = saved.extra_unit_positions,
            committee_positions = saved.committee_positions,
            version = ap.version + 1,
            updated_at = clock_timestamp()
        from toolbox_private.inactive_adult_positions saved
        where saved.unit_id = p_unit_id and saved.member_id = p_member_id
          and ap.unit_id = saved.unit_id and ap.member_id = saved.member_id;
        get diagnostics v_restored_positions = row_count;

        delete from toolbox_private.inactive_adult_positions
        where unit_id = p_unit_id and member_id = p_member_id;

        if cardinality(v_restored_roles) > 0 or cardinality(v_skipped_roles) > 0 or v_restored_positions > 0 then
            insert into public.audit_logs
                (unit_id, actor_profile_id, action, entity_type, entity_id, details)
            values (p_unit_id, v_actor, 'member.roles_restored', 'member', p_member_id,
                    jsonb_build_object('roles', v_restored_roles,
                                       'roles_not_restored', v_skipped_roles,
                                       'adult_positions_restored', v_restored_positions > 0));
        end if;
    end if;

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

revoke all on function public.set_toolbox_member_active(uuid,uuid,boolean)
    from public, anon, authenticated;
grant execute on function public.set_toolbox_member_active(uuid,uuid,boolean)
    to authenticated;
