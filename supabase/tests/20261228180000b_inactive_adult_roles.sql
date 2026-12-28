begin;

do $$
declare
    v_unit uuid;
    v_other_unit uuid;
    v_admin uuid := gen_random_uuid();
    v_admin_member uuid;
    v_target uuid := gen_random_uuid();
    v_adult uuid;
    v_scout uuid;
    v_other_adult uuid;
    v_other_member uuid;
begin
    insert into public.units(name, slug)
    values ('Fictional Inactive Adult Unit', 'inactive-adult-' || gen_random_uuid()::text)
    returning id into v_unit;
    insert into public.units(name, slug)
    values ('Fictional Inactive Adult Other Unit', 'inactive-adult-' || gen_random_uuid()::text)
    returning id into v_other_unit;

    insert into auth.users (
        id, aud, role, email, email_confirmed_at, created_at, updated_at,
        raw_app_meta_data, raw_user_meta_data
    ) values
        (v_admin, 'authenticated', 'authenticated', v_admin::text || '@example.invalid', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
        (v_target, 'authenticated', 'authenticated', v_target::text || '@example.invalid', now(), now(), now(), '{}'::jsonb, '{}'::jsonb);

    insert into public.members(unit_id, display_name, member_type)
    values (v_unit, 'Fictional Unit Admin', 'adult') returning id into v_admin_member;
    insert into public.members(unit_id, display_name, member_type)
    values (v_unit, 'Fictional Inactive Adult', 'adult') returning id into v_adult;
    insert into public.members(unit_id, display_name, member_type)
    values (v_unit, 'Fictional Linked Scout', 'youth') returning id into v_scout;
    insert into public.members(unit_id, display_name, member_type)
    values (v_unit, 'Fictional Unlinked Adult', 'adult') returning id into v_other_adult;
    insert into public.members(unit_id, display_name, member_type)
    values (v_other_unit, 'Fictional Other Unit Adult', 'adult') returning id into v_other_member;

    insert into public.member_accounts(profile_id, unit_id, member_id)
    values (v_admin, v_unit, v_admin_member), (v_target, v_unit, v_adult), (v_target, v_other_unit, v_other_member);
    insert into public.toolbox_adult_positions(unit_id, member_id, unit_position, committee_positions)
    values (v_unit, v_adult, 'committee-member', array['training']);
    insert into public.family_relationships(unit_id, adult_member_id, scout_member_id, relationship_type)
    values (v_unit, v_adult, v_scout, 'parent'), (v_unit, v_other_adult, v_scout, 'guardian');
    insert into public.user_roles(profile_id, unit_id, role_code)
    values (v_admin, v_unit, 'admin'), (v_target, v_unit, 'leader'), (v_target, v_unit, 'parent'),
           (v_target, v_other_unit, 'leader');

    perform set_config('inactive_adult.unit', v_unit::text, true);
    perform set_config('inactive_adult.other_unit', v_other_unit::text, true);
    perform set_config('inactive_adult.admin', v_admin::text, true);
    perform set_config('inactive_adult.admin_member', v_admin_member::text, true);
    perform set_config('inactive_adult.target', v_target::text, true);
    perform set_config('inactive_adult.adult', v_adult::text, true);
    perform set_config('inactive_adult.scout', v_scout::text, true);
    perform set_config('inactive_adult.other_adult', v_other_adult::text, true);
end;
$$;

set local role authenticated;
do $$
declare
    v_unit uuid := current_setting('inactive_adult.unit')::uuid;
    v_other_unit uuid := current_setting('inactive_adult.other_unit')::uuid;
    v_admin uuid := current_setting('inactive_adult.admin')::uuid;
    v_admin_member uuid := current_setting('inactive_adult.admin_member')::uuid;
    v_target uuid := current_setting('inactive_adult.target')::uuid;
    v_adult uuid := current_setting('inactive_adult.adult')::uuid;
    v_scout uuid := current_setting('inactive_adult.scout')::uuid;
    v_other_adult uuid := current_setting('inactive_adult.other_adult')::uuid;
    v_denied boolean := false;
begin
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    perform public.set_toolbox_member_active(v_unit, v_adult, false);

    begin
        perform public.set_toolbox_member_active(v_unit, v_admin_member, false);
    exception when others then
        v_denied := true;
    end;
    if not v_denied then raise exception 'FAIL: administrator membership was deactivated'; end if;

    perform set_config('request.jwt.claim.sub', v_target::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_target, 'role', 'authenticated')::text, true);
    if exists (select 1 from public.members where unit_id = v_unit)
       or not exists (select 1 from public.members where unit_id = v_other_unit) then
        raise exception 'FAIL: adult deactivation did not enforce unit-scoped access';
    end if;
end;
$$;
reset role;

do $$
declare
    v_unit uuid := current_setting('inactive_adult.unit')::uuid;
    v_other_unit uuid := current_setting('inactive_adult.other_unit')::uuid;
    v_target uuid := current_setting('inactive_adult.target')::uuid;
    v_adult uuid := current_setting('inactive_adult.adult')::uuid;
    v_scout uuid := current_setting('inactive_adult.scout')::uuid;
begin
    if not exists (select 1 from public.members where unit_id = v_unit and id = v_adult and not active)
       or not exists (select 1 from public.member_accounts where unit_id = v_unit and member_id = v_adult and profile_id = v_target)
       or not exists (select 1 from public.family_relationships where unit_id = v_unit and adult_member_id = v_adult and scout_member_id = v_scout)
       or not exists (select 1 from public.toolbox_adult_positions where unit_id = v_unit and member_id = v_adult and unit_position is null and cardinality(committee_positions) = 0)
       or exists (select 1 from public.user_roles where unit_id = v_unit and profile_id = v_target)
       or not exists (select 1 from public.user_roles where unit_id = v_other_unit and profile_id = v_target and role_code = 'leader') then
        raise exception 'FAIL: adult deactivation did not preserve records and isolate roles';
    end if;
end;
$$;

set local role authenticated;
do $$
declare
    v_unit uuid := current_setting('inactive_adult.unit')::uuid;
    v_admin uuid := current_setting('inactive_adult.admin')::uuid;
    v_target uuid := current_setting('inactive_adult.target')::uuid;
    v_adult uuid := current_setting('inactive_adult.adult')::uuid;
    v_scout uuid := current_setting('inactive_adult.scout')::uuid;
    v_other_adult uuid := current_setting('inactive_adult.other_adult')::uuid;
begin
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    perform public.set_toolbox_member_active(v_unit, v_adult, true);
    if (select array_agg(role_code order by role_code) from public.user_roles
        where unit_id = v_unit and profile_id = v_target)
       is distinct from array['leader','parent']::text[] then
        raise exception 'FAIL: adult roles were not restored';
    end if;

    -- Keep Scout lifecycle behavior unchanged. If a linked Scout becomes inactive
    -- while the adult is inactive, reactivation must not reintroduce Parent access.
    perform public.set_toolbox_member_active(v_unit, v_adult, false);
    perform public.set_toolbox_member_active(v_unit, v_scout, false);
    perform public.set_toolbox_member_active(v_unit, v_adult, true);
    perform public.set_toolbox_member_active(v_unit, v_scout, true);
    if not exists (select 1 from public.members where unit_id = v_unit and id = v_scout and active)
       or not exists (select 1 from public.family_relationships where unit_id = v_unit and adult_member_id = v_other_adult and scout_member_id = v_scout)
       or exists (select 1 from public.user_roles where unit_id = v_unit and profile_id = v_target and role_code = 'parent')
       then
        raise exception 'FAIL: Scout lifecycle, parent access or family history changed';
    end if;
end;
$$;
reset role;

do $$
declare
    v_unit uuid := current_setting('inactive_adult.unit')::uuid;
    v_admin uuid := current_setting('inactive_adult.admin')::uuid;
    v_target uuid := current_setting('inactive_adult.target')::uuid;
    v_adult uuid := current_setting('inactive_adult.adult')::uuid;
    v_scout uuid := current_setting('inactive_adult.scout')::uuid;
begin
    if not exists (select 1 from public.members where unit_id = v_unit and id = v_adult and active)
       or not exists (select 1 from public.user_roles where unit_id = v_unit and profile_id = v_target and role_code = 'leader')
       or exists (select 1 from public.user_roles where unit_id = v_unit and profile_id = v_target and role_code = 'parent')
       or exists (select 1 from toolbox_private.inactive_adult_roles where unit_id = v_unit and member_id = v_adult)
       or exists (select 1 from toolbox_private.inactive_adult_roles where unit_id = v_unit and member_id = v_scout)
       or exists (select 1 from toolbox_private.inactive_adult_positions where unit_id = v_unit and member_id = v_adult)
       or not exists (select 1 from public.toolbox_adult_positions where unit_id = v_unit and member_id = v_adult and unit_position = 'committee-member' and committee_positions = array['training']::text[])
       or not exists (select 1 from public.audit_logs where unit_id = v_unit and entity_id = v_adult
           and actor_profile_id = v_admin and action = 'member.roles_restored'
           and details->'roles_not_restored' = '["parent"]'::jsonb) then
        raise exception 'FAIL: adult reactivation did not restore role state cleanly';
    end if;
end;
$$;

rollback;

select 'PASS: adult role restoration, unit isolation, record preservation, admin protection and unchanged Scout lifecycle' as test_result;
