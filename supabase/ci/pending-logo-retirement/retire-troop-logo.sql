-- REVIEW CANDIDATE ONLY: register via the forward-only migration lane.
-- Disable the legacy logo read/upload endpoints, without deleting historic data.
revoke all on function public.get_toolbox_troop_logo() from public, anon, authenticated, service_role;
revoke all on function public.save_toolbox_troop_logo(uuid,integer,text) from public, anon, authenticated, service_role;
