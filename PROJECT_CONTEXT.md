# Troop 120 Toolbox — development handoff

Last reviewed: 2026-11-28. This is a living handoff, not a substitute for checking the current repository or deployed environment.

## Start every new chat here
Read this file, README.md, current main HEAD and recent commits. Inspect docs/index.html to identify active versioned assets, and inspect relevant migrations/functions/tests before editing. Reconcile prior chat decisions against actual code. Do not repeat completed work or assume a committed migration is deployed. Ask only for essential missing information. Continue in small, verifiable steps; explain any manual actions and wait for their actual result before marking them complete.

## Standing requirements
- Troop management, planning, reporting and resources for Scouts, parents and leaders; desktop and mobile usability.
- Zero additional startup or recurring cost. Do not introduce paid services without explicit approval.
- GitHub is the source of truth for code; development must work across computers and Chat sessions.
- Preserve existing functionality, navigation, design, role boundaries, authentication, and data. Avoid unnecessary rewrites, resets, destructive migrations or service changes.
- Protect youth and family data. Public repository: never commit credentials, private calendar URLs, access tokens, personal member records or production data. Enforce authorization at the backend, not merely in the UI.

## Verified repository structure (2026-11-28)
- Repository: bsatroop120/troop120-toolbox; default branch main; public.
- Static frontend under docs/; entry point docs/index.html. At review it references app-v69.js, styles-v69.css, albums-v15.js and album-covers-v17.js. Older versioned assets exist; inspect active references before edits and preserve cache-busting conventions.
- Supabase backend: supabase/migrations/ (ordered SQL), supabase/functions/ (album-preview, band-events-refresh, bylaws-refresh, troop-calendar-refresh), supabase/tests/ (SQL security and lifecycle tests), supabase/manual/ (manual bootstrap).
- GitHub Actions under .github/workflows/ include album cover import and album cover/date tests.
- Confirm actual hosting configuration, live URL, authentication settings, deployed migration/function state and test results when needed; these have not been independently verified in this handoff.

## Recent decisions and checkpoint
- Dashboard announcements managed in Admin; smooth announcement transitions.
- Upcoming events should show all applicable events except regular troop meetings, not a fixed 12-item limit.
- Eagles Nest displays Troop 120 Eagle honor roll, four across on suitable screens, consistent eagle icon; Admin Eagle Honor Roll allows adding/editing names.
- Latest known user request: Leadership Reports for Scouts holding leadership positions to submit reports to the ASPL.
- Repository inspection confirms a Leadership Reports heading in docs/index.html and migration 20261128002200_test_leadership_reports.sql. Inspect active JS, migration and permissions and establish actual functional/deployed state before further changes. Do not treat presence of these files as proof of deployment or completion.
- Earlier Backend Setup chat (2026-11-27) is additional historical context; recover relevant decisions when available. Do not rely on complete chat recovery.

## Development and handoff procedure
1. Refresh repository HEAD before changes; check for concurrent changes. If working locally, pull before editing and push verified changes afterward.
2. Scope each change to requested behavior. Follow existing implementation conventions; use additive migrations where appropriate. Review role access, RLS, privacy, regressions, responsive behavior and free-tier impact.
3. Test where possible; distinguish tests actually run from proposed tests. Never claim deployment or completion without evidence.
4. Commit related changes with descriptive messages, including active asset references as appropriate. Follow existing deployment workflow and verify the live result where possible.
5. Update this document alongside significant changes and before moving to a new chat: current checkpoint, relevant commit, completed and verified work, pending manual steps, decisions, blockers, and next action. Keep it concise; use Git history for detail.
6. If a prior chat ends abruptly, compare this checkpoint with latest commits and recover the current state before proceeding. Never put secret values or personal Scout data in this document.

## Resume prompt
Continue development of Troop 120 Toolbox. Read PROJECT_CONTEXT.md in bsatroop120/troop120-toolbox on main, inspect the latest commits and active code, reconcile with the previous project conversation if available, and continue from the verified checkpoint without restarting or repeating completed work. Preserve the existing workflow, functionality, design, security and zero-cost requirement. Update PROJECT_CONTEXT.md after significant changes. State any unverified deployment steps or missing context.

## Leadership navigation checkpoint (2026-11-28)
- Leadership replaces Leadership Reports as the primary navigation label. Secondary navigation immediately to its right on desktop: Reports (default), PLC, Troop Meetings. On smaller screens it stacks.
- Existing report preview and authorization unchanged. PLC and Troop Meetings are placeholders only; no database changes. Browser and deployment verification pending.

## Home dashboard checkpoint (2026-11-28)
- Removed the Troop toolbox heading, explanatory text and visible tool cards from Home. Left navigation remains unchanged. Retained a hidden dashboard-tools container for existing JavaScript compatibility. Live browser verification pending.

## Upcoming Events navigation (2026-11-28)
- Renamed Home to Upcoming Events in the primary navigation, using the calendar icon. Existing dashboard behavior unchanged. Active JavaScript app-v68.js; stylesheet styles-v67.css. Live verification pending.

## Appearance checkpoint (2026-11-28)
- Administration > Appearance: drag/drop and accessible Up/Down buttons for primary troop navigation, Save Changes, Reset to Default (then save), Reload. Only active adult administrators can access the editor. Includes role-conditional My Scouts; existing authorization remains authoritative and nonvisible tools cannot be exposed by order. Secondary, account, and admin navigation unchanged.
- Frontend app-v69.js and styles-v69.css. Reads the shared order after sign-in; if unavailable, uses default order without blocking other tools. New items append automatically; unknown and duplicate keys ignored. Other sessions pick up the order on reload.
- New additive migration `supabase/migrations/20261128002300_navigation_appearance.sql` uses an RLS member-read table, admin-only RPC and audit logging. **Pending: apply this migration once to the existing Supabase project, after previous migrations.** Use Supabase SQL Editor and verify the final grant/RLS result; expected true,true,false,false,false,true in displayed column order. Do not reset or recreate the database.
- Rollback-only SQL regression test: `supabase/tests/023b_navigation_appearance.sql`. Run after migration; SQL test and live authenticated browser checks not yet run. Six pure JavaScript order/normalization tests passed during code generation; manual checks still needed for drag/drop, save, reset, reload on another account, and non-admin access.
