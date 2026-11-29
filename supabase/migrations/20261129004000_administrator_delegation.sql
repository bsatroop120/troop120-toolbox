-- 040: permit active adult troop administrators to grant Admin to another verified adult.
-- Intentionally separate from the existing role grant, request approval and revocation RPCs.
create function public.grant_toolbox_administrator(p_unit_id uuid,p_member_id uuid)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
    v_actor uuid:=auth.uid();
    v_profile uuid;
begin
    perform toolbox_private.lock_family_lifecycle(p_unit_id);
    if not exists(select 1 from public.units where id=p_unit_id and slug='troop-120') then
        raise exception 'Administrator access required';
    end if;

    -- Serialize against the existing account link and member lifecycle operations.
    perform 1 from public.members m
    where m.unit_id=p_unit_id and m.id=p_member_id and m.active and m.member_type='adult'
    for update;
    if not found then raise exception 'Select an active adult member in this unit'; end if;

    select ma.profile_id into v_profile from public.member_accounts ma
    where ma.unit_id=p_unit_id and ma.member_id=p_member_id;
    if not found then raise exception 'Member has no linked account'; end if;
    if v_profile=v_actor then raise exception 'Cannot assign your own administrator role'; end if;
    if not exists (
        select 1 from auth.users u
        where u.id=v_profile and u.email is not null and length(btrim(u.email))>0 and u.email_confirmed_at is not null
    ) then raise exception 'Applicant must have a verified email'; end if;

    insert into public.user_roles(profile_id,unit_id,role_code)
    values(v_profile,p_unit_id,'admin')
    on conflict(profile_id,unit_id,role_code) do nothing;
    if found then
        insert into public.audit_logs(unit_id,actor_profile_id,action,entity_type,entity_id)
        values(p_unit_id,v_actor,'role.granted.admin','member',p_member_id);
    end if;
end;
$$;
revoke all on function public.grant_toolbox_administrator(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.grant_toolbox_administrator(uuid,uuid) to authenticated;
