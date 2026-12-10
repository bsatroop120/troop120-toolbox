# Troop 120 Basecamp — development handoff

Snapshot `02f323f9` (2026-12-09). History preserved byte-for-byte in the [archive](project-history/PROJECT_CONTEXT_ARCHIVE_2026-12-09.md).

## Start every new chat here

Read this file, README, GitHub `main` HEAD and its last ten commits. Inspect `docs/index.html`, relevant code and tests. Check older notes against confirmed releases.

## Standing requirements

- Preserve desktop/mobile behavior, design, navigation, role boundaries, auth and data. Use free services and fictional fixtures. GitHub is authoritative.
- Streamline on one `perf/` branch and PR at a time. Never push to main. Include results, live checklist and rollback. The owner reviews, merges and confirms deployment.
- Protect youth/family data. Keep credentials, private calendar URLs and member data out of Git. Streamlining leaves Supabase migrations/functions/tests, RLS, auth, secrets, migration workflow, production data and repository/Pages settings untouched.
- Update What's New for meaningful user-facing changes. Use Eastern dates and verify deployment before claiming availability.

## Verified repository structure

Public `bsatroop120/troop120-toolbox`. GitHub Pages serves `docs/index.html`. Supabase uses `supabase/{migrations,functions,tests,ci,manual}/`. Frontend tests: `tests/`. Scripts: `scripts/`. CI: `.github/workflows/`. Controlled Beta, mobile opt-in via QR or `?mobile=1`. Scoutbook is the official advancement record.

## Resume prompt

Continue the owner-approved step from current main and the relevant archive checkpoint. Preserve functionality, safeguards and zero additional cost. Verify, open the PR and stop.

## Current active assets

Direct `docs/index.html` references at `02f323f9`, in source order by type. Cache queries omitted.

**JavaScript (86 local files and the pinned Supabase JS 2.119.2 CDN script)**

```text
mobile-preview-start-v4.js personal-appearance-v2.js mobile-install-v1.js albums-v15.js photo-upload-v1.js
album-covers-v17.js meal-event-schedule-v1.js event-sources-v6.js supplemental-events-v1.js event-rsvp-v7.js
event-information-v11.js event-chat-v2.js calendar-visibility-v2.js meal-planning-v26.js resources-v14.js
electronic-policy-v2.js parent-handbook-v3.js eagle-resources-v5.js issue-reports-v2.js mobile-packing-checks-v1.js
packing-lists-v11.js plc-agendas-v4.js meeting-plan-preview-v1.js meeting-plans-v5.js submission-attribution-v1.js
leadership-reports-v9.js plc-minutes-v5.js scoutbook-overlay-v9.js merit-badge-editions-v1.js advancement-v38.js
venmo-v3.js personal-themes-v1.js personal-button-colors-v2.js personal-logo-v1.js notification-preferences-v1.js
my-settings-v7.js dashboard-v17.js personal-dashboard-v8.js next-outing-v6.js adult-positions-v4.js
scoutmaster-messages-v5.js issue-messages-v5.js orientation-v1.js quick-access-v22.js patrol-navigation-v1.js
whats-new-v195.js presence-v2.js scoutbook-upload-v6.js scoutbook-mb-upload-v3.js email-auth-config-v3.js
email-auth-v5.js attendance-history-filters-v2.js attendance-v7.js attendance-admin-v3.js quartermaster-model-v1.js
quartermaster-v8.js troop-branding-v5.js basecamp-logo-tooltip-v1.js trip-layout-designer-v5.js trip-planner-v14.js
communication-actions-v1.js posts-chats-v10.js managed-chat-v10.js communication-realtime-v1.js
mobile-auth-storage-v2.js announcement-expiration-v1.js announcement-rich-text-v1.js login-announcements-v3.js
backups-v1.js role-preview-v1.js annual-calendar-release-v1.js annual-calendar-model-v1.js
annual-calendar-preferences-v1.js annual-calendar-v1.js calendar-sources-admin-v2.js admin-navigation-v6.js
leadership-permissions-v5.js unit-admin-roles-v1.js merit-badge-library-v2.js app-email-auth-v196.js
mobile-shell-v16.js mobile-communications-v2.js mobile-section-cards-v7.js mobile-chat-feed-v2.js
document-fullscreen-v1.js advancement-note-sizing-v1.js
```

**CSS (75 files)**

```text
styles-v149.css venmo-v3.css troop-brand-v6.css google-integrations-v1.css google-calendar-v1.css
patrol-admin-v1.css my-settings-v4.css notification-preferences-v1.css family-access-v1.css family-directory-v5.css
meeting-plan-preview-v3.css dashboard-v9.css personal-dashboard-v1.css patrol-checklist-v1.css
profile-toggle-v1.css personal-themes-v2.css shopping-list-v3.css adult-positions-v2.css
scoutmaster-messages-v1.css pending-accounts-v1.css advancement-nav-v10.css leadership-nav-v1.css attendance-v5.css
quartermaster-v5.css mobile-install-v2.css photo-upload-v1.css meal-edit-lock-v1.css event-rsvp-v5.css
event-information-v15.css event-chat-v1.css eagle-mobile-workbook-v1.css orientation-v3.css
stationary-navigation-v1.css welcome-v2.css quick-access-v4.css patrol-navigation-v3.css whats-new-v2.css
trip-planner-v8.css trip-admin-delete-v1.css posts-chats-v3.css managed-chat-v4.css announcement-rich-text-v1.css
login-announcements-v3.css announcement-expiration-v2.css role-preview-v3.css annual-calendar-v1.css
calendar-sources-admin-v1.css admin-navigation-v2.css leadership-permissions-v3.css mobile-auth-storage-v1.css
email-auth-v3.css eagle-patch-v1.css next-outing-header-v11.css issue-messages-v1.css scoutbook-upload-v3.css
scoutbook-overlay-v4.css mobile-shell-v16.css mobile-communications-v4.css resource-center-v9.css
leadership-reports-v3.css mobile-section-cards-v13.css mobile-home-colors-v2.css personal-button-colors-v3.css
mobile-chat-feed-v1.css dashboard-personal-metrics-v5.css posts-feed-v1.css mobile-fullscreen-chat-v2.css
campfire-loading-v2.css communication-actions-v3.css personal-appearance-v2.css document-fullscreen-v1.css
signin-redesign-v5.css member-role-editor-v1.css system-accounts-v1.css roles-permissions-v1.css
```

Direct media and entry route

```text
campfire-favicon-v1.png campfire-icon-180-v1.png campfire-loading-art-v1.webp basecamp-header-logo-v1.webp
basecamp-mobile-qr-header-v1.svg basecamp-mobile-qr-v1.svg campfire-signin-logo-v1.webp
./?mobile=1 eagle-scout-patch-v1.webp troop-logo-v1.png
```

Mobile preview loads `basecamp-preview.webmanifest`; Role Preview loads `role-preview-fixture-v1.js`.

## Streamlining checkpoint (2026-12-09)

- Rollback tag `pre-streamline-2026-12-09` points to `a8c42ac8`. #159 (`4aa50c9`): removed 161 audited superseded JS/CSS assets (5,162,508 bytes); all 13 post-merge workflows passed, 173 live URL checks and a separate service-worker check returned HTTP 200. Preserve the remaining assets until individually audited.
- #160 (`86c9a70`): asset hygiene checker and exact-path allowlist merged; owner independently reproduced the combined positive and negative tests. Pages correctly skipped publication. Temporary allowlist entries from #159 still need review/pruning.
- #163 (`2a3b4c9`): CI cache and cancellation changes merged after the loading-browser fixture correction, owner actionlint validation and green checks. All seven post-merge workflows passed; Pages correctly skipped publication. No protected deployment workflow or Supabase change. Cache performance remains to be measured.
- #162 (`02f323f9`): optimized four image references while retaining originals and icons. All 25 pre-merge checks and 11 post-merge workflows passed; Pages published successfully and owner visually confirmed desktop/mobile graphics. Fresh full live HTTP asset verification remains a release gate; signed-in role/navigation smoke tests not independently verified.
- Archive includes the exact pre-#161 main handoff, including the four checkpoints at lines 30, 35, 41 and 603. Historical pending wording is retained in the archive, not treated as current status. The slim handoff remaps the earlier open-items references to their updated archive lines.

## Centered sign-in redesign (2026-12-09)

- Owner approved a single-column login on desktop and mobile with the existing optimized C.A.M.P.fire logo and embedded tagline, no large scenic image. Keep the sign-in form, help, install entry, approval note, and dynamic unit identity; desktop uses the footer unit label, mobile uses the label above the form. Retain the loading screen, personal header logos, home-screen icons and all auth/permission logic. Expanded account creation, OTP, help, errors and short/zoomed screens may scroll naturally.
- Reuse the existing logo and active stylesheet/What's New filenames with new cache-busting queries; no extra image requests or new dependencies. Preserve the previous scenic artwork for recovery. Updated existing browser assertions for the centered layout and the active logo while retaining authentication and header checks. CI and live visual verification pending.

## Open pending items

Numbers cite archive lines. Check later evidence before acting on historical release notes.

- 6,20,27,52,56 Confirm hosting, URL, auth, deployed schema/functions and test state. Inspect Leadership Reports wiring/access.
- 60,63,66 Leadership / Home / Upcoming Events — Verify Leadership navigation, Home dashboard and Upcoming Events live/Pages.
- 71–72 Appearance — Check Appearance grants/RLS, SQL and signed-in browser.
- 77–86 Patrol Meal Planning / Management — Confirm Patrol Meal Planning 024, consent and scoped tests. Check Patrol Management stack, name editing and disclosures.
- 90–104 Meal Planning roles, compact layout and duties — Confirm Meal Planning 025/026, roles, compact editor, duty conflicts and authenticated print.
- 109–114 Patrol navigation / Roster — Check patrol switching, roster scope and 027b.
- 117–130 Meal Plan remove / headcount — Check 028/029, 028b/029b, remove/stale/auth, count save/clear, narrow rows and print.
- 132–148 Migration automation / Resource Management — Reconcile schema/ledger audit and connection. Check resource navigation, actual policy source and 030 SQL/browser release.

### Forward-only automated database deployment (archive section at line 150)

- 151–168 Confirm drift, Resource 030 and PLC rename, 031 position, 032 Issue Reports and 033 Camping Gear. Authorize Google mailer and test fictional delivery.
- 169–181 Check PLC & Leadership, Bylaws/Resource Management, admin order, rebrand and Scoutbook Plus. Refresh installed mailer wording.
- 183–205 Confirm 034/later SQL, Drive sync/access and first approved import. Review token renewal, packing-list labels/categories, browser/print, PDF export and rollback deployment.
- 207–221 Check access-loading refresh, certificate link and resource order. Configure PLC/Meeting Plans Viewer folders. Verify 038/039, Edge/Pages, year/preview/print.
- 223–233 Check 040/041 SQL, protected admin and role UI. Verify announcement ticker/slide timing and release.
- 235–243 Verify policy import/preview, Road to Eagle source setup/publish and Camping Gear Sheets preview, regression/deploy.
- 245–255 Verify Reports assignment/parent/monthly/ASPL flow, CI/DB. Check PLC Minutes nav, archive setup/spec, SQL and release.
- 257–279 Check Advancement rank/workbook/catalog SQL/UI and 048 startup fix. Recheck 049 pilot/prerequisites, consent, role-first approvals, family picker, duplicate deletion and UID linking.
- 281–299 Check consent panel, inactive members/deletion, roster fallback, 055/056 SQL and parent/staff edits. Later hosted success recorded; signed-in check remains.
- 301–321 Check badge selector/remove and parent edit/import fixtures, resource registration, handbook sync, orientation sizing, stationary nav and Eagle Workbook iframe.
- 325–353 Check Welcome/First Campout, PLC Minutes dashboard, What's New, bugle/outing, Quick Access rollout/catalog, drag, responsive grid and defaults.
- 355–376 Verify announcement delegation, presence and 067/068; Issue Messages 069/070 and legacy inbox. Verify Scoutbook BIAR/redacted mapping and 071–075, rank/badges and dashboard card.
- 378–414 Check badge/rank UI and release notes, email delivery/password/recovery/returning OTP/Google UID/denials. Turnstile deferred. Run shared-parent SQL and verify Family/My Scouts, directory and avatar/profile cleanup.
- 416–434 Check Attendance 076–079 types/delete/history/Quick Access and notes, 080 approval mail setup/send and note, and Scoutbook partial/requirement reports and admin publish.

### Beta and later checkpoints

- 440 Beta release — Verify general-release gates: sign-in/OTP, iOS/Android install/launch, role scope, deployed migrations, backup/restore.
- 444,448 Troop Settings / Resource Center — Confirm 088 and real logo/device tests. Verify Resource Center deployment and signed-in routing.
- 452–458 Guided Leadership Reports — Verify guided Reports labels/selector/archive and signed-in release, plus autosave SQL/deploy.
- 462–496 Trip Planner — Authorize/update Drive worker and verify private end-to-end sync. Check layout/publish 093 and guarded 094/095 deployment retries.
- 502 Beta housekeeping — Investigate failed approval-mail run and confirm delivery.
- 507–508 Administration Backups — Check server setup/live auth and isolated restore before scheduling/retention.
- 511–517 View As / Dark-mode contrast — Verify iframe Exit/Escape clearing, role-aware dashboard and contrast PR/Pages/live.
- 521–529 Quartermaster draft / overview / mobile — Reconcile #85/#86 and sequence. Verify SQL/concurrency, UI/roles/manifest, legacy loans/repair state, CI and release approval.
- 533–544 Patrol navigation / admin roles — Verify #85 migration/regression/Pages, grouped/corrected patrol nav and #92 reconciliation, plus #91 role SQL/browser/deploy.
- 547 Compact Accounts & Members — Check compact role editor desktop/mobile and release.
- 551–552 Independent appearance — Reconcile #86 and confirm migration/Pages and signed-in preferences.
- 557–563 Permanent admin / System Accounts — Review legacy links/assignments before clearing. Verify system-account exclusions and System Accounts access/release. #97 migration recorded.
- 567–574 Leadership Permissions draft / defaults — Verify CI/deploy for draft/defaults and scope, Drive sharing, revocation and rollback before enforcement.
- 577–590 Leadership Permissions resolver — Review scoped document/Minutes/Reports/Attendance/Quartermaster gates. Verify Drive grants, Attendance UI and system-account exclusion before release.
- 594–601 Leadership Permissions final / simplified — Check committee placeholder/announcement scope and #108 reconciliation. Verify CI/DB/Pages, Site Admin activation/rollback, member access and simplified Save Changes.


### PLC minutes and leadership reports — PR #173 (2026-12-10, draft checkpoint)
- Owner authorized production publication only after all release gates pass. PR targets main and was reconciled with main b09eb3391b8dfe30d48afca9a0b078c2e7ee96a3; 142 preexisting manifest entries retained.
- Current structured role enforcement uses verified leadership resolver and consent; approved access excludes PL except their own submitted reports, archive worker remains disabled/unpaired in production. Current QM hybrid assets, verified attendance and published Scoutbook BIAR earned dates feed the structured reports. No personal Scout data or production credentials committed.
- GitHub run 48478948248 passed complete PostgreSQL migration replay, catalog projection and five PLC SQL permission/workflow fixtures. All 24 other workflows passed; browser locator was ambiguous and is corrected here. New browser result still required. Agenda changes now preserve notes on removed topics, and refresh stops after the meeting date.
- Remaining gates: complete administrator-configurable report templates/expected positions, deadlines/reminder delivery, comprehensive browser and accessibility verification, hosted migration preflight, actual private Apps Script authorization and Drive PDF archive tests, What's New entry and final deployment verification. Do not merge or claim production release yet. No hosted database changes, Google Drive uploads, or extra paid services performed.

- Report configuration added after the checkpoint above: administrator defaults and expected positions, 3-question templates for four report types (SPL/ASPL shared), versioned per-meeting deadlines, immutable report question labels, submission timestamps, in-app reminders on the report screen and Scout dashboard, expected-report checklist. Defaults are all current leadership positions, one day before PLC, reminders two days before the due date; administrator can change these for future meetings. No external reminder delivery configured. New tests pending; the older five-fixture pass is not a claim that these latest changes pass. Private Drive worker installation and hosted verification are still outstanding.

### PLC release validation checkpoint (2026-12-10)
- At head 17b5892042312f58e26f664125209a2c92e6f45c all 25 workflows passed; branch 0 commits behind main. Dedicated run 48479860200 completed syntax/model/importer tests, isolated PostgreSQL replay and authorization checks, and desktop/mobile browser workflows. Approved destination ownership and existing individual-only sharing were verified through the troop Drive connection. No private folder ID, grantee identity or data included in the repository.
- This batch adds targeted light/dark contrast, keyboard and approved read-only browser assertions, desktop right-hand notes, a draft What's New release entry, and a manual owner-only Apps Script archive smoke test using wholly fictional PDFs in a newly created test folder separate from production; also handles same-title/revision collisions and long PDF filenames. New current-head checks must pass before merge. Test results on older head do not prove new changes.
- Existing outbound Web Push remains unreleased (PR #32); production notification preferences reserve email for a future feature. No outbound delivery enabled or external reminders sent. In-app reminders are available in the draft. Do not enable email or bypass opt-in/consent. The hosted migration workflow is restricted to main and the current connector cannot dispatch it or use hosted credentials. Do not expose secrets to a draft-branch workflow or weaken main-only deployment protections.
- Remaining gates: authorize private Apps Script under troop account, run verifyPlcArchiveSandbox and inspect returned PDFs/permissions, perform approved read-only hosted preflight for exact candidate and resolve any drift, complete outbound notification requirement without weakening safeguards, and final hosted/live deployment validation. After publication pair the actual archive key and verify first real approved record without fictional production records. Production remains unchanged. No added paid services.

### Live Google Apps Script archive sandbox — 2026-12-10
- Troop owner created and authorized the private standalone Apps Script, enabled Drive v3 and saved the reviewed code with the one Apps Script compatibility fix (replace logical nullish assignment with equivalent conditional group initialization). Owner execution log confirms verifyPlcArchiveSandbox returned PASS and completed successfully.
- Independently read back the isolated test destination through the troop Drive connection: exactly three fictional PDFs, correct year/month/Reports hierarchy, original and corrected minutes retained, expected report question and response present. All seven files/folders have only the troop owner permission. No production records or permanent archive were touched. Sandbox execution also verified retry idempotency and PDF headers; PDF text readback performed, not visual rendering. No private file IDs or connection keys stored here.
- This change aligns the GitHub source with the successful live script and adds a parser compatibility regression guard. The preceding candidate passed all 25 CI workflows and scoped read-only hosted schema comparison; rerun current-head checks. Live production pairing and trigger still deferred until release, and external notification delivery remains a gate. No new recurring costs.
