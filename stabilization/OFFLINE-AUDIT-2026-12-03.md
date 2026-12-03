# Offline dependency and regression baseline — December 3, 2026

Pinned production source: `b0a79bc40fa8e385bef009604300f1246ba601fe`. Audit commit: `be85cf066d1b97494068fe759799768606b44596`. [GitHub Actions evidence](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47207145063).

The standard GitHub-hosted runner checked out only the stabilization branch, with read-only repository permission and no persisted checkout credentials. Audit and test subprocesses ran as the unprivileged runner with networking disabled and a clean environment. No deployment, migrations, production database, production accounts, live data or external integrations were accessed. Standard public-repository runner compute is free per [GitHub billing documentation](https://docs.github.com/en/actions/concepts/billing-and-usage); no paid runner, artifact or cache storage was used.

## Dependency findings

| Classification | JS/CSS files | Uncompressed bytes |
|---|---:|---:|
| Directly referenced | 109 | 1,569,919 |
| Additional reachable by literal filename | 0 | 0 |
| Older files referenced by executable tests/automation | 46 | 4,231,641 |
| Cleanup candidates | 599 | 47,913,248 |

No direct local JS/CSS references missing. The scan recursively follows known literal asset filenames from index.html and both web manifests and searches other tracked source/test/workflow text. It is a conservative lexical scan, not a full semantic dependency graph. In particular, it cannot prove absence of computed paths, external callers, older cached pages or references in omitted file formats. 159 candidates occur in historical documentation, which should be preserved as historical evidence. No deletion is authorized.

### Older files with active automation references (protect for now)

| File | Referenced by |
|---|---|
| `docs/advancement-v31.js` | `tests/merit-badge-editions.test.cjs` |
| `docs/app-email-auth-v23.js` | `.github/workflows/account-linking-test.yml`, `tests/mobile-photos.test.cjs` |
| `docs/app-email-auth-v27.js` | `tests/mobile-packing-navigation.test.cjs` |
| `docs/app-email-auth-v29.js` | `tests/resource-center.test.cjs` |
| `docs/app-email-auth-v40.js` | `.github/workflows/supabase-migrations.yml` |
| `docs/app-email-auth-v43.js` | `.github/workflows/event-rsvp-tests.yml` |
| `docs/app-email-auth-v44.js` | `tests/event-documents.test.cjs` |
| `docs/app-email-auth-v46.js` | `.github/workflows/managed-chat-tests.yml` |
| `docs/app-email-auth-v49.js` | `tests/managed-chat.test.cjs` |
| `docs/app-email-auth-v50.js` | `tests/mobile-auth-storage.test.cjs` |
| `docs/app-v104.js` | `.github/workflows/packing-lists-sync.yml` |
| `docs/app-v106.js` | `.github/workflows/plc-agendas.yml` |
| `docs/app-v114.js` | `.github/workflows/electronic-policy-refresh.yml` |
| `docs/app-v115.js` | `.github/workflows/eagle-resources-refresh.yml` |
| `docs/app-v140.js` | `.github/workflows/parent-handbook-refresh.yml` |
| `docs/dashboard-v11.js` | `.github/workflows/supabase-migrations.yml` |
| `docs/dashboard-v12.js` | `.github/workflows/event-rsvp-tests.yml` |
| `docs/dashboard-v13.js` | `.github/workflows/event-documents-test.yml` |
| `docs/eagle-resources-v1.js` | `.github/workflows/eagle-resources-refresh.yml` |
| `docs/electronic-policy-v1.js` | `.github/workflows/electronic-policy-refresh.yml` |
| `docs/event-documents-v1.js` | `tests/event-documents.test.cjs`, `tests/event-information.test.cjs` |
| `docs/event-sources-v3.js` | `tests/trip-calendar.test.cjs` |
| `docs/event-sources-v4.js` | `.github/workflows/event-rsvp-tests.yml` |
| `docs/managed-chat-v1.js` | `.github/workflows/managed-chat-tests.yml` |
| `docs/meal-planning-v25.js` | `.github/workflows/supabase-migrations.yml` |
| `docs/meeting-plans-v3.js` | `.github/workflows/meeting-plans.yml` |
| `docs/mobile-shell-v5.css` | `tests/mobile-photos.test.cjs` |
| `docs/mobile-shell-v5.js` | `tests/mobile-photos.test.cjs` |
| `docs/mobile-shell-v6.css` | `tests/mobile-packing-navigation.test.cjs` |
| `docs/mobile-shell-v7.js` | `tests/mobile-packing-navigation.test.cjs` |
| `docs/next-outing-v3.js` | `.github/workflows/supabase-migrations.yml` |
| `docs/next-outing-v4.js` | `.github/workflows/event-rsvp-tests.yml` |
| `docs/next-outing-v5.js` | `.github/workflows/event-documents-test.yml` |
| `docs/packing-lists-v9.js` | `.github/workflows/packing-lists-sync.yml` |
| `docs/plc-agendas-v1.js` | `.github/workflows/plc-agendas.yml` |
| `docs/posts-chats-v3.js` | `.github/workflows/managed-chat-tests.yml` |
| `docs/scoutbook-overlay-v4.js` | `tests/scoutbook-merit-progress.test.cjs` |
| `docs/whats-new-v105.js` | `.github/workflows/managed-chat-tests.yml` |
| `docs/whats-new-v107.js` | `.github/workflows/communication-header-test.yml` |
| `docs/whats-new-v111.js` | `.github/workflows/event-rsvp-tests.yml` |
| `docs/whats-new-v112.js` | `.github/workflows/attendance-confirmation-tests.yml` |
| `docs/whats-new-v114.js` | `.github/workflows/announcement-expiration-tests.yml` |
| `docs/whats-new-v119.js` | `.github/workflows/event-documents-test.yml` |
| `docs/whats-new-v121.js` | `.github/workflows/unit-branding-tests.yml` |
| `docs/whats-new-v94.js` | `.github/workflows/supabase-migrations.yml` |
| `docs/whats-new-v98.js` | `.github/workflows/trip-calendar-test.yml` |

### Largest cleanup-candidate families

| Family | Count | Bytes |
|---|---:|---:|
| `app.js` | 127 | 19,765,644 |
| `app-email-auth.js` | 47 | 11,926,683 |
| `styles.css` | 108 | 7,477,427 |
| `advancement.js` | 30 | 1,304,075 |
| `whats-new.js` | 26 | 1,234,722 |
| `meal-planning.js` | 24 | 1,072,716 |
| `app-scoutbook.js` | 3 | 698,330 |
| `app-quick-access.js` | 2 | 458,676 |
| `app-issue-messages.js` | 1 | 232,266 |
| `app-presence.js` | 1 | 231,807 |
| `app-announcements.js` | 1 | 231,226 |
| `app-whats-new.js` | 1 | 229,181 |
| `app-first-campout.js` | 1 | 228,473 |
| `app-welcome.js` | 1 | 227,954 |
| `app-stationary-nav.js` | 1 | 227,435 |

### Other reachable assets

- `docs/basecamp-bc-favicon-v1.svg`
- `docs/basecamp-icon-192.png`
- `docs/basecamp-icon-512.png`
- `docs/basecamp-mobile-qr-header-v1.svg`
- `docs/basecamp-mobile-qr-v1.svg`
- `docs/basecamp-preview.webmanifest`
- `docs/basecamp.webmanifest`
- `docs/eagle-medal.png`
- `docs/eagle-scout-patch-v1.webp`
- `docs/index.html`
- `docs/landscape-blue-ridge-v1.svg`
- `docs/landscape-burgundy-v1.svg`
- `docs/landscape-cedar-v1.svg`
- `docs/landscape-heather-v1.svg`
- `docs/landscape-mountain-slate-v1.svg`
- `docs/landscape-olive-trail-v1.svg`
- `docs/landscape-riverstone-v1.svg`
- `docs/merit-badge-catalog-v1.json`
- `docs/merit-badge-history-v1.json`
- `docs/toolbox-landscape.svg`
- `docs/troop-logo-v1.png`

Keep both web manifests, mobile install icons, all reachable images, merit badge JSON catalogs, and the SDK connection in the dependency inventory. The mobile preview script dynamically injects its manifest and icon. There is only one tracked HTML entrypoint in this snapshot; external resources and direct links remain to review. No service worker file was identified in the tracked tree.

## Test baseline

- Node v24.22.3; all 58 currently referenced local JavaScript files passed syntax checks.
- 27 test files executed, 20 passed and 7 failed.
- 77/85 individual tests passed; 8 failed, 0 skipped.
- 10 test files reference older retained assets; this excludes tests referencing missing older files.
- The audit workflow correctly concluded **failure** because the full suite was not green. A passing subset is not evidence of full functional coverage.

| Test file | Pass / total | Failed | Notes |
|---|---:|---:|---|
| `tests/announcement-expiration.test.cjs` | 4 / 4 | 0 |  |
| `tests/attendance-confirmation.test.cjs` | 4 / 4 | 0 |  |
| `tests/event-documents.test.cjs` | 2 / 3 | 1 | Older file references: `docs/app-email-auth-v44.js`, `docs/event-documents-v1.js`; Event screen uses safe text rendering and all active scripts are referenced |
| `tests/event-information.test.cjs` | 9 / 9 | 0 | Older file references: `docs/event-documents-v1.js` |
| `tests/event-rsvp.test.cjs` | 7 / 7 | 0 |  |
| `tests/event-sources.test.cjs` | 5 / 5 | 0 |  |
| `tests/guided-leadership-reports.test.cjs` | 1 / 1 | 0 |  |
| `tests/managed-chat.test.cjs` | 3 / 3 | 0 | Older file references: `docs/app-email-auth-v49.js` |
| `tests/meal-event-schedule.test.cjs` | 5 / 5 | 0 |  |
| `tests/meeting-plan-google-preview.test.cjs` | 2 / 2 | 0 |  |
| `tests/meeting-plan-preview.test.cjs` | 3 / 3 | 0 |  |
| `tests/member-positions.test.cjs` | 3 / 3 | 0 |  |
| `tests/merit-badge-editions.test.cjs` | 2 / 3 | 1 | Older file references: `docs/advancement-v31.js`; Active app loads archival catalog and keeps completed notes read-only |
| `tests/mobile-auth-storage.test.cjs` | 2 / 3 | 1 | Older file references: `docs/app-email-auth-v50.js`; Auth choice is shared by Google, email code and password; verification is unchanged |
| `tests/mobile-button-colors.test.cjs` | 1 / 1 | 0 |  |
| `tests/mobile-communications.test.cjs` | 2 / 2 | 0 |  |
| `tests/mobile-install.test.cjs` | 1 / 1 | 0 |  |
| `tests/mobile-login-entry.test.cjs` | 1 / 1 | 0 |  |
| `tests/mobile-packing-navigation.test.cjs` | 0 / 1 | 1 | Older file references: `docs/app-email-auth-v27.js`, `docs/mobile-shell-v6.css`, `docs/mobile-shell-v7.js`; Packing Lists moves from mobile tabs to the authorized account menu |
| `tests/mobile-photos.test.cjs` | 0 / 1 | 1 | Older file references: `docs/app-email-auth-v23.js`, `docs/mobile-shell-v5.css`, `docs/mobile-shell-v5.js`; mobile Photos reuses the authorized album panel |
| `tests/mobile-quick-access.test.cjs` | 0 / 1 | 1 | Mobile Quick Access defaults and desktop independence |
| `tests/personal-announcement-ticker.test.cjs` | 4 / 4 | 0 |  |
| `tests/resource-center.test.cjs` | 0 / 2 | 2 | Older file references: `docs/app-email-auth-v29.js`; Resource Center routes all remaining resource entries and retires Uniform Guide; Troop Desk retains stable resource keys and routes on desktop and mobile |
| `tests/rsvp-source-settings.test.cjs` | 1 / 1 | 0 |  |
| `tests/scoutbook-merit-progress.test.cjs` | 10 / 10 | 0 | Older file references: `docs/scoutbook-overlay-v4.js` |
| `tests/trip-calendar.test.cjs` | 3 / 3 | 0 | Older file references: `docs/event-sources-v3.js` |
| `tests/unit-branding.test.cjs` | 2 / 2 | 0 |  |

### Initial diagnosis of red tests (no changes made)

| Area | Source evidence / next validation |
|---|---|
| Event documents | Legacy test expects retired event-doc-admin-panel and event-documents-v1.js loaded in HTML. Current Event Information uses event-information-v5.js and native editor; preserve historical helper tests where appropriate and test current sanitization, authorization, editing and printing. |
| Merit badge editions | Test pins advancement-v31.js instead of current v32. Current file still contains edition selection and read-only protections. Retest current code without weakening requirements. |
| Mobile auth storage | Integration assertion checks app-email-auth-v50.js in current HTML; active version is v57. Current code retains shared storage, session verification, local sign-out and Google storage locking. Verify all login paths without changing auth. |
| Mobile Packing Lists | Test pins old app and shell versions and a former route. Current shell has five tabs and mobile section cards handle packing. Trace all permitted routes; do not silently remove a feature or simply rewrite assertions to pass. |
| Mobile Photos | Test pins old shell and app and expects six tabs. Current five-tab shell retains Photos routing and the mobile gallery layout. Retest current UI. |
| Mobile Quick Access | Test attempts to read missing quick-access-v12.js. Active v17 retains separate mobile defaults and device storage. Run the full harness against active version with appropriate fixture updates. |
| Troop Desk | Tests attempt to read missing quick-access-v14.js and whats-new-v53.js and assert outdated resource layout counts. Inspect current destinations and preserve stable keys, permissions, external links and navigation. |

The missing historical filenames were checked directly against the pinned Git tree. Test-maintenance defects are confirmed, but this is not proof that every corresponding feature is working in a signed-in browser. Do not mark functional defects resolved or discard historic coverage merely because a test is stale. Before deleting assets, replace brittle version pins with active-index resolution where appropriate, preserve the behavioral intent, review real differences and rerun on the isolated branch. Obtain approval for further implementation.

## Isolated testing environment status

Existing SQL migration automation already exercises rollback-only fictional fixtures in a disposable PostgreSQL reference database using synthetic auth roles. That reference DB is not a complete browser-accessible Supabase environment; existing forward.py also contains live deployment logic and must not be run indiscriminately. The new offline CI audit is repeatable and does not call the production backend. For browser tests, prefer a disposable local/test-only backend in CI or a separately configured isolated instance, with explicit test-only endpoints and blocked production requests. The current frontend has production endpoint and CSP configuration, so a branch URL alone is NOT isolation. Verify $0 feasibility, role fixtures and safe configuration before provisioning. No independent backend or live browser benchmark has been created.

## Remaining Phase 1 actions

- Review and complete route/feature inventory, dynamic references, cached-client compatibility and external dependencies.
- Agree on active-version test repair scope in stabilization branch, without changing production or deleting existing tests/assets.
- Establish fictional browser/test backend fixtures and repeatable cold/warm performance measurements.
- Review weekly encrypted backup feasibility (no backup created/configured).
- Maintain source checkpoint: main observed at `b0a79bc40fa8e385bef009604300f1246ba601fe` at time of recording. Reconcile any subsequent production feature commits before comparing or proposing cleanup.

**No production changes, deletions, database migrations, test repairs, or live deployment performed in this audit.**
