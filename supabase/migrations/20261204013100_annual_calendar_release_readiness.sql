-- 131: Version sentinel for the staged annual calendar rollout.
-- The browser release switch is NOT an authorization boundary. Every calendar
-- RPC continues to enforce its own membership and source permissions.
begin;
create function public.get_toolbox_annual_calendar_release_readiness(p_unit_id uuid,p_expected_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(p_expected_actor=auth.uid(),false)
 and toolbox_private.band_actor_allowed(p_unit_id,auth.uid(),false);
$$;
revoke all on function public.get_toolbox_annual_calendar_release_readiness(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_toolbox_annual_calendar_release_readiness(uuid,uuid) to authenticated;
commit;
