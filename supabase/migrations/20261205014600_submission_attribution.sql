-- Existing records keep unknown attribution. Store the name as it was at
-- submission, alongside the canonical member ID and the server timestamp.
alter table public.toolbox_leadership_reports
  add column submitted_by_member_id uuid,
  add column submitted_by_name text,
  add column submitted_at timestamptz,
  add constraint leadership_report_submission_attribution_complete
    check(num_nonnulls(submitted_by_member_id,submitted_by_name,submitted_at) in (0,3));

alter table public.toolbox_attendance
  add column submitted_by_member_id uuid,
  add column submitted_by_name text,
  add column submitted_at timestamptz,
  add constraint attendance_submission_attribution_complete
    check(num_nonnulls(submitted_by_member_id,submitted_by_name,submitted_at) in (0,3));

create function toolbox_private.set_submission_attribution()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    new.submitted_by_member_id:=old.submitted_by_member_id;
    new.submitted_by_name:=old.submitted_by_name;
    new.submitted_at:=old.submitted_at;
    if tg_table_name='toolbox_attendance' or old.submitted_by_member_id is not null then return new; end if;
    if old.is_submitted then return new; end if;
  else
    new.submitted_by_member_id:=null;
    new.submitted_by_name:=null;
    new.submitted_at:=null;
  end if;
  if tg_table_name='toolbox_leadership_reports' then
    if not new.is_submitted then return new; end if;
  end if;

  -- Administrative imports without a signed-in actor have unknown provenance.
  if auth.uid() is null then return new; end if;
  select a.member_id,a.member_name into new.submitted_by_member_id,new.submitted_by_name
  from toolbox_private.leadership_report_actor(new.unit_id) a;
  if not found then raise exception 'Active submitting member required'; end if;
  new.submitted_at:=clock_timestamp();
  return new;
end;
$$;
revoke all on function toolbox_private.set_submission_attribution() from public,anon,authenticated,service_role;

create trigger leadership_report_submission_attribution before insert or update on public.toolbox_leadership_reports
  for each row execute function toolbox_private.set_submission_attribution();
create trigger attendance_submission_attribution before insert or update on public.toolbox_attendance
  for each row execute function toolbox_private.set_submission_attribution();
