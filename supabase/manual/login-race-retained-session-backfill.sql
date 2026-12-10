-- One-time, idempotent data repair. Run only after the login_race migration.
-- Actual retained auth.sessions only. No estimated/fabricated counts, no
-- pre-membership sessions, and no changes to the tracking start timestamp.
-- The UI must describe pre-tracking totals as incomplete.
begin;
insert into toolbox_private.login_race_events(unit_id,profile_id,session_id,signed_in_at)
select a.unit_id,a.profile_id,s.id,s.created_at
from auth.sessions s
join public.member_accounts a on a.profile_id=s.user_id
join public.members m on m.unit_id=a.unit_id and m.id=a.member_id
join public.user_roles r on r.unit_id=a.unit_id and r.profile_id=a.profile_id and r.role_code='scout'
cross join toolbox_private.login_race_settings cfg
where cfg.singleton and m.active and m.member_type='youth'
  and s.created_at>=greatest(a.linked_at,r.assigned_at)
  and s.created_at<cfg.tracking_started_at
on conflict do nothing;
commit;
