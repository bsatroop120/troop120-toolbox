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
- Static frontend under docs/; entry point docs/index.html. At review it references app-v89.js, styles-v89.css, meal-planning-v13.js, albums-v15.js and album-covers-v17.js. Older versioned assets exist; inspect active references before edits and preserve cache-busting conventions.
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

## Patrol Meal Planning checkpoint (2026-11-28)
- User approved centralized Patrol Management (create, rename, archive/reactivate, assign/transfer/unassign Scouts; also assignment in Accounts & Members) and a Meal Planning tool. Keep stable navigation key menus so existing Appearance order is preserved.
- Saved Patrol Meal Plans default view, patrol filter, upcoming BAND event selection, one plan per event/patrol, Menu / Duty Roster / Shopping List tabs, single save with version conflict detection, drafts retained across tabs and warning on leaving, editable meal rows with Saturday Breakfast, Saturday Lunch, Saturday Supper, Sunday Breakfast defaults, optional duty roster. Duty names have hover/tap responsibilities without underlines. Standard roles: Head Cook, Assistant Cook, Head Cleanup, Assistant Cleanup, Fire & Water, Site Cleanup, Tool Yard; two distinct Shoppers per event. Shopping is one editable/reorderable list (item, quantity, purchased), no categories. Print single section or entire plan on letter paper. Historical plans retain event/patrol name and assigned Scout name snapshots; archived patrols cannot create new plans.
- **Original version 70 stage was adult administrator-only fictional-data testing**, superseded by the version 74 role-scoped preview below. Existing temporary Scout-role/consent gate and peer roster policies are unchanged. Before production or Scout self-service, complete consent/access safeguards and verify the role-scoped access and regression tests introduced in version 74. No actual Scout records during preview.
- Pending: apply `supabase/migrations/20261128002400_patrol_meal_planning.sql` once after prior migrations; expected final booleans true,false,false,false,true. Rollback-only test: `supabase/tests/024b_patrol_meal_planning.sql`. User previously reported completing Appearance SQL; its permission/test result is still unverified.
- Frontend app-v70.js/styles-v70.css/meal-planning-v1.js. Static ID and navigation integration checks performed; database and authenticated browser validation pending; no additional paid services. Patrol emblem upload and patrol ordering not included in this first version. Manually create the shopping list from the menu (no recipe/ingredient automation).

## Patrol Management layout (2026-11-28)
- Compact single-row patrol directory, with name and Scout count left, Edit and Remove right. Remove archives (no deletion); removed patrols are grouped in a collapsed, restorable list. Scoped CSS fixes global full-width buttons. No database changes. Browser verification pending.

- Version 72: Save Patrol button moved to the right of the Patrol Name input. CSS/HTML only; no database changes. Browser verification pending.

- Version 73: Active checkbox moved into the Add/Edit Patrol heading row on the right. HTML/CSS only; no database changes. Browser verification pending.

## Meal Planning role access (version 74, 2026-11-28)
- User approved Scout create/edit/review/print only own patrol, Parent create/edit/review/print linked active Scouts' patrols (own login), Leader read/print all, Administrator full access all. Roles combine: Leader+Parent edits child's patrol(s), reads other patrols. No manual selection when only one patrol is accessible; New Meal Plan only lists writable active patrols. Existing plans for removed patrols can be reviewed/edited by otherwise authorized accounts; new plans require active patrols.
- Additive migration `supabase/migrations/20261128002500_meal_plan_patrol_access.sql` replaces admin-only plan RLS/save gate with scoped checks; existing validation, versioning, audit, event binding, history retained. Dedicated access RPC returns authorized patrols and minimal active youth IDs/display names only for writable patrols; no broader member-directory grants. Rechecks write access after unit lock. Scout approval/consent restrictions unchanged. Fictional records only until production clearance. Existing 024 must be applied first; 025 expected booleans true,false,false,false,true,false,true. Run rollback-only `supabase/tests/025b_meal_plan_patrol_access.sql` after migration. SQL and authenticated browser testing remain pending.
- Frontend app-v74.js/styles-v74.css/meal-planning-v3.js. Parent and leader no longer require adminUnit to load Meal Planning. Read-only views render static content and retain printing; backend remains authoritative.

## Meal Planning compact layout (version 75)
- Saved plans are first, with one compact row per plan (event, patrol, date, status and small Open button). Patrol filtering and New/Refresh share a toolbar. New Meal Plan opens a small dismissible dialog instead of expanding a form in the list. Editor keeps three horizontal tabs, shared Save/Print controls at the top, compact menu rows and non-full-width action buttons. Shortened but retained fictional-data/Scout-account preview notice. All changes scoped to Meal Planning; no permissions or database changes. Migration 025 remains required; role and visual browser checks pending.

- Version 76: each active Meal Planning tab has its own explicit Print Menu / Print Duty Roster / Print Shopping List button (no print dropdown). Shared Save Patrol Plan saves all three sections. Small gaps after Assistant Cook and Assistant Cleanup in editable, read-only and printed duty rosters. UI only; browser verification pending.

## Daily campsite duties (version 77)
- Head/Assistant Cook and Head/Assistant Cleanup remain per meal. Fire & Water, Site Cleanup, Tool Yard are one assignment per day. Daily table uses unique meal day labels (case-insensitive) plus saved/additional duty-only days. Shoppers remain two per event. Both editable/review and printed rosters use separate meal and daily tables.
- Additive migration `supabase/migrations/20261128002600_daily_duty_roster.sql` after 025: introduces validated `plan.daily_duties` array; no bulk rewrite, legacy plans are converted in memory and only saved by an authorized editor. Conflicting older assignments are shown and require a deliberate selection before save. Existing name snapshots retain prior assignees in the same day/duty. Cached clients cannot discard converted daily assignments. Existing access, event binding and optimistic locking preserved. Expected grant result true,false,false,false,true. Rollback test `supabase/tests/026b_daily_duty_roster.sql`; SQL/browser testing pending.

- Migration 026 correction: removed a duplicated function tail introduced by JavaScript replacement-string expansion of the UUID regex dollar/quote sequence; restored daily Scout UUID validation. Checked unique function body/return, balanced IF/LOOP delimiters and unchanged downstream SQL against 025. Original 026 failed before commit; rerun the corrected entire migration. Actual PostgreSQL execution still pending.

- Version 78: move section-specific Print Menu / Print Duty Roster / Print Shopping List to their own visible right-aligned section heading below the tabs (read-only and edit). Shared Save Patrol Plan remains in the top toolbar. Editable shopping lists open with at least 10 rows, preserve existing longer lists, and add rows on demand. Completely blank rows are UI placeholders, filtered from the save payload and printed list; partial rows with quantity/checked but no item still require correction. Pure helper tests passed for distinct blanks, filtering, partial rows, and long lists. No new database migration. Authenticated browser/print verification pending.

- Version 79: New Meal Plan's upcoming-event selector excludes meeting titles (including troop, PLC, patrol leaders, parent and committee meetings). Only this selector is affected; BAND calendar and existing saved plans remain unchanged. Title-based classification, 16 synthetic title tests passed. No database changes.

## Account-specific Patrol navigation (version 80)
- Replaced the generic Meal Planning left-nav entry with individual authorized patrol names from `get_toolbox_meal_access` (adds Patrol suffix only if needed; archived patrols labeled). Scout/parent see their permitted patrol(s), staff see all permitted patrols; existing combined role permissions unchanged. Clicking a patrol opens a secondary sidebar like Leadership, initially containing Menu Planning; defaults to selected patrol's saved plan list. No separate patrol filter or choice required, new-plan event picker scoped to selected patrol. Server query filters both unit and patrol, existing RLS and RPC remain authoritative. Unsaved edits prompt before switching patrols. Patrol management changes refresh the account's nav; login reloads permissions. Appearance keeps stable `menus` key and shows Patrols as one reorderable group. Existing plans, permissions, and migration requirements unchanged. No new database migration. Static checks and pure label tests passed; authenticated multi-role/browser checks pending.

## Patrol Roster (version 81)
- Adds Patrol Roster beside Menu Planning in each selected patrol's secondary nav. Displays active youth only, leadership first then alphabetical, name and position; read-only users receive no member IDs or contacts. Reuses existing patrol membership; read access uses `can_read_meal_patrol`, administrator-only leadership updates use lifecycle lock and optimistic previous-position check. Admin can assign or clear PL/APL from active Scouts in the current active patrol; transferring/deactivating a Scout clears their position. Same Scout cannot hold both positions; no change to family access or Scout activation safeguards. Membership remains managed through Patrol Management. Apply additive migration `supabase/migrations/20261128002700_patrol_roster.sql` after 025 (026 still required for daily duty save). Expected grants false,true,false,true,false. Static integration checks pending browser/SQL testing. Fictional data only.

- Rollback-only integration test `supabase/tests/027b_patrol_roster.sql` staged for scope and data minimization, admin-only saves, invalid/stale assignments, position ordering, transfers and deactivation. Run after migration 027. No Scout login gate changes and no real data. Not yet executed.

## Remove a saved meal plan (version 82)
- Saved Meal Plans lists a compact Remove action beside Open for accounts with existing edit rights on that patrol (admin, authorized parent/Scout); read-only accounts cannot remove. Explicit confirmation names event and patrol and explains permanent deletion of all three sections. Existing BAND event and other patrols' plans are unchanged. Same upcoming event can be planned again. During removal disable list actions and guard navigation; refresh on failed/stale authorization/version. Server RPC checks unit/patrol/id and expected plan version, acquires lifecycle lock and rechecks authorization, deletes and audits atomically. No direct DELETE grants. Apply additive migration `supabase/migrations/20261128002800_remove_meal_plan.sql`; expected grants false,true,false. Static checks passed; DB/browser tests pending. Rollback test `supabase/tests/028b_remove_meal_plan.sql`.

- 028b rollback test staged: verifies admin and linked-parent removal, denied read-only and out-of-patrol removal, stale version/wrong patrol rejection, unaffected other patrol, audit entries and available unique event/patrol slot. Not executed. Version 82 UI uses compact stacked actions on narrow screens.

- Version 83: replace saved meal plan Remove text with a small trash-can icon beside Open, with descriptive aria-label, tooltip and focus indicator. Existing confirmation, authorization and removal RPC unchanged; migration 028 still required. UI only, static wiring verified; browser verification pending.

## Meal plan attending headcount (version 84)
- Each patrol/event plan has an optional manually entered Attending count (people eating with the patrol, 0–500 whole number; blank is unknown). Shared header visible across Menu, Duty Roster and Shopping List; saved-list summary and print header show count. Existing plans without a count display Not set; no assumption based on roster size. Existing BAND calendar snapshot imports event title, location, time and link only, not RSVP responses. No individual attendance records or automatic RSVP sync added. Existing edit rights and single Save Patrol Plan apply. Additive migration `supabase/migrations/20261128002900_meal_plan_attending.sql` replaces corrected 026 save RPC with optional validated `plan.attending`; retains saved count if older client omits it and explicit null clears it. No data rewrite or permission changes. Expected grant booleans same as 026 true,false,false,false,true. 15 frontend helper tests passed, static wiring/SQL checks performed; live SQL/browser tests pending. Rollback test `supabase/tests/029b_meal_plan_attending.sql`.

- 029b rollback test staged for legacy plans, saving and clearing counts, rejecting invalid counts, preservation on older-client saves, and no unrelated plan changes. Not run against Supabase.

- Version 85: streamline the Menu Planning editor header. Back is a low-emphasis text link beside the retained fictional-data notice; duplicate page/section headings hidden visually in editor mode; event title and patrol/date share a compact header with the attending field directly beside metadata. Save and status occupy the right of that header; underlined tabs and the active section's labeled Print button share a single toolbar. Accessible attendance explanation and section heading retained, responsive wrap for smaller screens. HTML/CSS only, no SQL changes. Static markup/ID checks passed; visual browser verification pending.

- Version 86: Menu tab meal-row Remove buttons replaced with compact red trash icons matching saved-plan removal. Existing confirmation, minimum-one-meal protection and dirty-state behavior unchanged. Accessible label and tooltip retained. Only Menu rows affected; shopping/daily actions unchanged. No database changes. Static icon/handler/asset checks passed; live visual verification pending.

## Database migration automation (setup pending)
- Added guarded GitHub Actions workflow `.github/workflows/supabase-migrations.yml`, read-only preflight and pinned 42-file manual baseline in `supabase/ci/`. Documentation: `supabase/ci/README.md`. Requires user to enter the project Session pooler URI as GitHub Actions secret SUPABASE_DB_URL; never paste credentials in chat or repo. No live schema changes yet. Initially check only. Reconcile actual manually applied schema before recording versions; do not blindly replay or mark them all applied. Automatic main-branch db push is disabled until SUPABASE_MIGRATIONS_READY=true and all historical versions are recorded with no unknown entries. Public logs show version IDs and schema metadata only. Standard GitHub Actions runners remain free. GitHub Pages deployment remains independent. No new app version. Workflow and live database connection not yet tested.

- Database automation connection check passed (GitHub run 46226750468): 42 baseline files, zero recorded remote versions, all five preliminary schema checks true. Added read-only `audit` mode to replay baseline in disposable PostgreSQL and compare catalog tables, columns, constraints, indexes, RLS, policies, triggers, functions and effective anon/authenticated privileges; check unit/role/settings seeds and category consistency. Does not publish raw hosted definitions/data, repair ledger, or enable deployment. Minimal reference auth stubs do not replicate all managed Supabase behavior. Differences and historical data operations need review. Audit execution pending. User should run workflow mode audit on main.

- First schema audit run 46227338407 replayed all 42 files in PostgreSQL 17, then safely blocked reconciliation: 26 missing objects (test Leadership Reports and newer calendar-save signature), 50 differences, 3 additional objects. Seed/backfill checks all true. Added field-level diagnostics (no raw hosted definitions or personal data), additional object kind counts, and explicit historical feature checks. While not enabled, audit-script pushes trigger a read-only audit automatically. Corrected future CLI deployment flag to --db-url. No live changes; reconcile discrepancies before enabling.

- Version 87: remove standalone PLC Agendas and Meeting Planning entries from primary navigation and Appearance. Existing Leadership submenu now labels its corresponding sections PLC Agendas and Meeting Planning; Reports remains default. Existing planned placeholders and permissions unchanged. Existing saved nav orders automatically ignore the retired primary keys; no SQL or migration automation changes. Static navigation/markup checks passed; live verification pending.

- Version 88: move standalone Quartermaster equipment-management placeholder into Leadership submenu immediately after Reports. Retire its primary navigation and Appearance key; saved orders ignore it automatically. Preserve existing Quartermaster reporting role, permissions, planned status and Reports default. No SQL changes. Static routing and markup checks passed; live verification pending.

- Version 89: Resources now opens its own secondary sidebar with Troop Bylaws (default) and Electronic Use Policy. Remove standalone Troop Bylaws from main navigation and Appearance. Retain existing bylaws reader, sync, permissions and separate admin Bylaws entry; resource submenu hidden in Administration. Electronic Use Policy is a clearly labeled placeholder pending the actual troop document, not a fabricated policy. No SQL changes. Static DOM, routing and asset checks passed; browser verification pending.
