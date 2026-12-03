# Basecamp Stabilization & Optimization

**Approved 2026-12-03.** Tracking branch: `stabilization`. Production: `main`. Baseline production commit: `b0a79bc40fa8e385bef009604300f1246ba601fe`.

This checklist is the cross-computer handoff. Read it, the baseline and current main HEAD before work. Keep it updated in small commits. Do not copy production member information, tokens, secrets, calendar feeds, chat contents or database dumps into this public repository.

## Constraints

- Preserve every existing permitted function, workflow and member record. No feature removals or unintended UI changes.
- Maintain $0 additional startup/recurring cost. Verify actual free-tier limits before adopting services.
- Maintain desktop and mobile access, with device-specific layouts.
- Preserve authentication, role/guardian boundaries and current Scoutbook import behavior unless a specific issue is identified. Retain existing permission tests and add targeted coverage for changes affecting permissions.
- Test major changes in an isolated branch/environment with fictional data only. Summarize results and obtain owner approval before production deployment. Use incremental, reversible releases.
- Continue requested new features without compromising stabilization; record baseline changes.
- Defer distribution to other troops until Troop 120 is stable.
- Meaningful user-facing improvements go into What's New; internal documentation does not.
- Weekly encrypted backups; verify retention, storage, encryption key custody, restore tests and recovery feasibility within $0. Weekly cadence allows up to seven days of potential data loss; recommend pre-migration snapshots for significant database changes.
- Baseline before refactors; compare equivalent measurements and preserve functional regression behavior.

**Current authorization: Phase 1 inventory and baseline measurements only.** Do not delete assets, refactor, provision services, configure backups, deploy fixes or change production data until the next implementation scope is approved.

## Approved decisions

| Area | Decision |
|---|---|
| Old files | Remove only confirmed obsolete published files; preserve Git history |
| Performance | Measure and optimize entire app; essential startup, on-demand modules, smart caching and refresh |
| Code organization | Gradually extract independently tested modules |
| System Health | Detailed admin-only integration, database, deployment and error status; warning indicator and significant failure notifications |
| Testing | Automated regression tests, isolated testing and incremental releases; major production changes require approval |
| Backup | Automated weekly encrypted backups |
| Calendars | Cached display first, background refresh, per-source status; identify potential duplicates and admin-reviewed linking preserving data |
| Errors | Clear messages, retry, unsaved-change warnings and secure draft recovery where appropriate |
| Email | Complete existing integration only if free |
| Auth/permissions | Keep auth unchanged unless issue; retain existing permission tests and address issues discovered |
| Mobile | Maintain access to all permitted features |
| Distribution | Defer |
| Dashboard | Independent cards, available data first, background refresh |
| Communications | Prompt active chat updates; reduce background traffic when elsewhere |
| Scoutbook advancement | Preserve import unless specific issue |
| Shared editing | Detect and prevent silent overwrites |
| Integration failure | Isolate failures; show previously saved data where safe; identify failed integration |
| Development | Separate GitHub branch and isolated environment using fictional data |
| Tracking | GitHub checklist |
| New requests | Continue alongside stabilization |

## Roadmap and checkpoints

### Phase 1 — Foundation and protection (in progress)
- [x] Capture production SHA and latest available Pages deployment result.
- [x] Create separate stabilization branch at production checkpoint.
- [x] Inventory application panels, directly referenced modules, integrations, test and workflow files.
- [x] Record static baseline and known workflow failures in [Baseline](stabilization/BASELINE-2026-12-03.md).
- [ ] Review inventory; distinguish implemented functions, placeholders and roles.
- [x] Run first recursive literal dependency scan, identify protected automation references and candidate groups; [offline audit](stabilization/OFFLINE-AUDIT-2026-12-03.md).
- [ ] Complete semantic/dynamic dependency and external/cached-client review before labeling any files safe to remove.
- [ ] Verify feasibility of isolated environment with independent backend/configuration, no production credentials/data and no extra costs. A branch alone is not an isolated running environment.
- [x] Establish network-disabled offline CI audit; syntax-check 58 active scripts and run all 27 existing JS test files (77/85 passed, 8 failures).
- [x] Repair stale test references in stabilization branch after owner approval; all active-version checks except one direct mobile Packing Lists access regression passed (86/87). [Retest results](stabilization/TEST-REPAIR-2026-12-03.md).
- [x] Implement isolated mobile account links for already-authorized Packing Lists, Troop Desk, New Scouts & Parents, and My Scouts; restore Color Scheme and Navigation Order controls on mobile. Owner approved isolated work; 88/88 offline tests passed.
- [x] Verify mobile account routes, personal settings and sign-out in the isolated fictional browser; 89/89 offline tests and browser smoke checks passed.
- [x] Owner approved mobile release. Production commit `fded5ef81081c90d48459600148e98185efb34ef`; Pages run 47212241401 completed successfully, including build and deploy.
- [ ] Confirm live signed-in mobile workflows with authorized real accounts.
- [x] Establish initial loopback-only fictional browser fixtures, with production network access disabled.
- [ ] Expand backend/role/module fixtures, test real database access controls in isolation, and complete functional regression coverage.
- [x] Capture initial fresh-context/reload render measurements and resource counts using fictional fixtures (HTTP caching disabled; not production latency).
- [ ] Capture production-equivalent and broader workflow performance measurements.
- [x] Document proposed weekly encrypted backup/recovery design and free-tier constraints; [backup plan](stabilization/BACKUP-PLAN.md).
- [ ] Obtain owner decision on storage, retention and key custody; verify capacity and restore design before configuring a live backup.
- [ ] Obtain approval for next implementation scope.

### Phase 2 — Repository cleanup
- [ ] Correct test references to active files before removal.
- [ ] Validate complete dependency graph and cleanup candidates.
- [ ] Remove verified obsolete assets only in isolated branch; check links, dynamic loading, printing, mobile, cache and stale page sessions; preserve Git history.
- [ ] Compare and approve release.

### Phase 3 — System Health
- [ ] Admin-only status page for integrations, data freshness, database usage, deployments/tests and backups.
- [ ] Warning indicator and significant failure notifications, with secret/member data redaction.
- [ ] Restore existing account email integration only if free, with credentials in secrets, never committed.
- [ ] Review and approve release.

### Phase 4 — Performance
- [ ] Baseline startup and module network/parse time.
- [ ] Load essential modules first and other modules on demand; preserve dependency ordering and navigation.
- [ ] Independent Dashboard cards, safe account-scoped caching and immediate mutation refresh.
- [ ] Reduce unnecessary polling; preserve current responsiveness and access controls.
- [ ] Compare desktop/mobile results and approve release.

### Phase 5 — Functional reliability
- [ ] Per-calendar sync/freshness, cached display and background refresh, admin-reviewed duplicate links preserving stable event identities, RSVPs and event information.
- [ ] Detect conflicts instead of silently overwriting shared edits.
- [ ] Standardize safe errors, retries and unsaved work protections; no insecure storage of sensitive Scout information.
- [ ] Isolate external failures; preserve Scoutbook import unless a defect is identified.
- [ ] Review and approve release.

### Phase 6 — Code organization
- [ ] Incremental module extraction with compatible APIs and regression tests.
- [ ] Reduce duplicated logic without changing functionality; update documentation.
- [ ] Review and approve release.

### Phase 7 — Final validation
- [ ] Compare performance against equivalent baseline conditions.
- [ ] Verify permitted functions and role boundaries on desktop/mobile.
- [ ] Verify encrypted backup restoration in isolation and document recovery procedure.
- [ ] Review remaining defects, regression evidence and release readiness.
- [ ] Only after stabilization, revisit distribution separately.

## Current checkpoint

Latest observed Pages deployment for baseline commit succeeded. Relevant frontend workflows and latest migration workflow succeeded; latest approval email workflow failed due to missing secret. Static metrics are exact for the pinned Git tree. Browser speed, network transfer sizes, signed-in functional checks, backup status and isolated deployment feasibility remain unverified.

Offline audit [results](stabilization/OFFLINE-AUDIT-2026-12-03.md): 109 active JS/CSS, 46 old files referenced by automation, 599 candidates (47.91 MB), all active JS syntax passed, 77/85 tests passed. Missing/stale test references need review. No application files, main branch, production database, authentication, integrations or user settings changed. Stabilization branch now contains documentation plus isolated read-only offline test tooling; no production deploy or asset removal is authorized.

### Test repair checkpoint
Owner approved test repairs. Retest run 47208496515: all 58 active JS syntax checks passed; 27/28 test files and 86/87 tests passed, none skipped. One direct mobile Packing Lists access check remains red. No application files or production branch changed. See [test repair report](stabilization/TEST-REPAIR-2026-12-03.md). Production workflow version-pin cleanup and historical helper retention remain Phase 2 work.

### Mobile parity checkpoint
Stabilization application commit `3dcafc8948cfc1a04edcd01a365dfd24e3eb17cc` (not on main): direct mobile account-menu routes reuse existing permission-gated navigation; all five settings panes are available. [Offline regression run 47210111451](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47210111451): 88/88 individual tests, 28/28 test files, 58/58 active script syntax checks, zero skipped. Browser fixture workflow added separately; no live backend connection, no paid service or production data. A passing offline suite is not signed-in production verification. Production main remains `b0a79bc40fa8e385bef009604300f1246ba601fe`. Await browser evidence and owner approval before merging application changes.

### Browser measurement and sign-out repair checkpoint
Initial fictional browser run completed all 20 local timing trials, then failed when fixed bottom tabs intercepted the mobile Sign out click. See [browser baseline](stabilization/BROWSER-BASELINE-2026-12-03.md). Candidate `0d02d83639f3a25395995ebc9fd09cba1aab0bb9` corrects menu stacking/scroll height and adds compact/landscape click tests. Offline and browser retries initiated; production unchanged. Do not treat simulated local render speed as live site latency or release before validation and owner approval.

### Validated mobile release candidate — owner review required
Candidate application commit `0d02d83639f3a25395995ebc9fd09cba1aab0bb9`. [Offline tests](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531801): 89/89 passed, all 58 active JS syntax checks passed, none skipped. [Fictional browser checks](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531202): passed all tested mobile/desktop routes and settings, parent sign-out at three viewport sizes, Scout/pending/parent account menu gating, 20 local performance measurements, zero unexpected external requests and unhandled page errors. This does not verify real Supabase authorization, real-device Safari/Chrome, full functional coverage or production latency. Production remains `b0a79bc40fa8e385bef009604300f1246ba601fe`. Release approval pending. Weekly backup design, real backend/role fixtures, remaining feature tests, performance optimization and full dependency review are not complete.

### Approved production release verified
Owner explicitly approved the tested mobile corrections. Candidate `1eeba5a778fe6aca9e3e133d796f0da0b47642f0` added What's New and passed [89/89 offline tests](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47212047710) and [fictional browser tests](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47212047709). Production `fded5ef81081c90d48459600148e98185efb34ef` copies four active frontend files and 28 changed/new test and support files; no deletions. [Pages build and deployment](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47212241401) completed successfully, as did nine triggered frontend test workflows. Excluded `tests/event-sources.test.cjs` deliberately because its path triggers the live Supabase migration workflow; main retains the prior working test against unchanged event-sources-v6.js. One existing [Meeting Plans deployment workflow](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47212244748) automatically redeployed the unchanged archive Edge Function after the meeting-plan test change and succeeded. No schema migrations or intended data edits. No fictional fixtures or audit runner released. Previous production `b0a79bc40fa8e385bef009604300f1246ba601fe` is rollback checkpoint (forward revert, not force push). Real signed-in phone validation remains pending. Reconcile subsequent main changes into stabilization before further testing.

## Requested event packing list (2026-12-03)
- [x] Feature committed and corrected on [stabilization-event-packing-list](https://github.com/bsatroop120/troop120-toolbox/tree/stabilization-event-packing-list); tested candidate `8c7369cb02cac572c7a225e72ea2bfdb39250a1c`.
- [x] JavaScript and disposable PostgreSQL tests passed (alias, permissions, stale edits, rename, clearing and deletion).
- [x] All five fictional real browser cases passed: desktop/mobile leaders, desktop/mobile parents and mobile Scout; direct list and print access verified in [isolated CI](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47228987747).
- [x] Owner approved production deployment conditional on verification.
- [x] Successful encrypted production backup with upload and ciphertext checksum verification confirmed before migration; full restore test remains outstanding.
- [x] Promoted exact tested assets, migration, manifest and regression tests to main at `4c17076d278802bdbc6df5c214c4804cab2c7acd`; prior production checkpoint `1cbbec6e2ad25ca9636eb291941fdd6c1ddc6ca5`. Kept fictional browser runner and fixture outside production.
- [x] Production verified: [Pages deployment](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47229185118) succeeded; [hosted database migration](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47229188306) applied and recorded version `20261203011500`, verified 69 prerequisites and 5 postconditions. All five production workflows completed successfully. No unrelated calendar deployment.
- [ ] Real signed-in member spot-check, without altering unrelated event data.

### Event packing button appearance refinement
- User confirmed the event packing list link appears in production and requested a smaller button shifted slightly left.
- Compact 32px minimum height, 12px font and 56px desktop right spacing; mobile retains responsive wrapping and no added margin.
- [x] [Isolated desktop/mobile geometry and interaction tests](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47230106113) passed; promoted versioned CSS and its HTML reference only at `e0d401f21448439960801e81d52f9a8e4a1dae67`. No database changes.

## Posts & Chats rollout — 2026-12-03
- [x] Owner requested opening Posts & Chats to all approved linked active troop members.
- [x] Implemented on [stabilization-communications-rollout](https://github.com/bsatroop120/troop120-toolbox/tree/stabilization-communications-rollout), verified candidate `6c7fc9080cdc1f8b34c38d8db82f8f03f4318149`.
- [x] JavaScript and disposable PostgreSQL tests passed, including legacy pilot privacy, new shared posts access, moderation, unread boundaries and supervised chat permissions.
- [x] [Eight isolated browser cases passed](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47231689433): desktop/mobile leader, parent and Scout, denied pending and signed-out access.
- [x] Promoted verified frontend, database migration and regression test changes to main at `7582e0ef4be4c0e913a702589f6e0cf5eb6f80b7` (previous production checkpoint `e0d401f21448439960801e81d52f9a8e4a1dae67`).
- [x] Production verified: [hosted migration](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47231848299) applied and recorded `20261203011600`, with 47 matching prerequisites and 15 postconditions; [Pages publication](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47231847135) and all five production workflows succeeded.
- [ ] Signed-in production spot-check. Pilot posts and chat history remain private; chat-room assignments and supervisor attestations remain administrator-managed.
