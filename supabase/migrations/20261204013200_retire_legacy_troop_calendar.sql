-- Retire only the spreadsheet-based Troop Calendar.
-- Preserve historical snapshots for recovery and audit. Do not change the
-- Google, Scoutbook, BAND or supplemental event feeds or annual calendar.
begin;
alter policy calendar_read_member on public.toolbox_troop_calendar using (false);

-- Fail closed even when a cached client calls the formerly deployed Edge Function.
create or replace function public.can_refresh_toolbox_troop_calendar(p_unit_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select false;
$$;

-- Also prevent an already-running refresh from writing after retirement.
create or replace function public.save_toolbox_troop_calendar_snapshot(
  p_unit_id uuid,p_actor_id uuid,p_source_url text,p_title text,
  p_calendar jsonb,p_source_modified_at timestamptz,
  p_expected_refreshed_at timestamptz
)
returns timestamptz language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'The legacy Troop Calendar has been retired';
end;
$$;
commit;
