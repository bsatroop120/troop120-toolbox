# Predefined roles and delegated unit administration

The production migration is `supabase/migrations/20261206015150_unit_admin_permissions.sql`. The preceding foundation-only draft is superseded. Do not apply any old stabilization SQL separately.

Existing `admin` accounts remain Site Admin. `unit_admin` is scoped to the assigned unit and dynamically labeled for its type. Assignment additionally grants Adult Leader if absent; removal does not revoke that role. Members are not automatically reclassified. Pending remains an account request status.

Site Admin alone grants/revokes Unit Admin and configures delegated capabilities. Members is required; the remaining capabilities can be disabled without changing independently held role permissions. Integrations, backups, permanent member deletion, system-only configuration and protected administrator management remain Site Admin only. Scout/parent restrictions, adult verification and supervised communication checks remain enforced.

SQL authorization, isolation and regression checks must pass on the integrated commit before merge; confirm hosted migration and Pages deployment before declaring live. No real member data is used in tests.
