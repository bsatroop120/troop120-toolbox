# Annual calendar release and rollback

Status: **troop-wide activation candidate**. Owner approved production release and deferred the isolated restore and administrator-only pilot. The initial backend merge is 43556b9b5b1e4179322b037c88dc88b060bab027. This activation change must not merge until the production migration and all three Edge Function smoke checks succeed.

## Gate and scope

The active annual-calendar release asset supports `off`, `admin-pilot`, and `everyone`. Only approved active adult administrators are eligible for the pilot. Every eligible account must also receive an exact true result from the actor-bound readiness RPC installed by migration 131. Missing RPC, network failure, unknown mode, or an ineligible account leaves annual routes hidden. All actual source data remains protected by the existing server authorization; the rollout switch is not a security boundary.

When off, the Annual Calendar, its Troop Desk shortcut and Calendar Sources admin entry are hidden, Quick Access cannot navigate to it, and Dashboard/Upcoming Events use the original event-loading branch without any supplemental reads or refresh requests. This also avoids exposing the feature during independent GitHub Pages publication. The original troop calendar and existing integrations stay available. Users reload/reopen Basecamp after mode changes; old browser tabs may retain the previously loaded mode until refreshed. Do not use the UI switch to revoke source-level permissions; use the existing server-enforced source settings.

## Stage 1 — backend installation (requires owner approval)

1. Recheck draft PR head, all current CI results, mergeability, and main's exact commit. Confirm the active release asset is `off`. Verify the existing backup mechanism is healthy, and that the existing SUPABASE_DB_URL and SUPABASE_ACCESS_TOKEN secrets are configured without disclosing values. Do not create a paid resource.
2. The main-only Supabase workflow already runs on merge/push. It first performs read-only catalog verification, isolated replay/regression tests, and a CLI dry run; only then applies reviewed forward migrations. Approve the merge explicitly before triggering this workflow. Main Pages can publish the off-mode frontend during this process.
3. Verify that all migrations are recorded with expected postconditions and that all three refresh services deploy, then pass anonymous rejection smoke checks. The new manual `preflight` workflow mode runs read-only against main and verifies recorded annual objects as well as pending forward dependencies, without invoking deployment.
4. If any gate fails, keep the switch OFF. Diagnose the failed stage; never mark an unapplied migration as applied, replay legacy SQL, delete data or downgrade the schema to force a green result. Rerun only the corrected reviewed workflow.

## Stage 2 — administrator pilot (requires owner approval)

Change the active release asset to `admin-pilot`, bump its URL version (also the app asset version if needed), and verify the change in development before pushing the approved activation commit. Verify signed-in administrator and nonadministrator views. Admin should see Annual Calendar and Calendar Sources; parent/scout accounts should still see their existing calendar experience. Inspect actual Scoutbook feed categories privately without copying subscription URLs or event data into public GitHub. Test sync, one-page portrait print, category persistence, permission-limited print, account-specific preferences, and read-only supplemental events using a fictional isolated subscription first. Remove test sources after verification.

## Stage 3 — troop access (requires owner approval)

After the pilot and account-role isolation tests pass, change the release asset to `everyone`, bump its URL version, rerun CI, and publish the approved activation commit. Verify authenticated parent/scout/leader views, allowed/hidden source data, Dashboard and mobile. Keep BAND disabled; its existing upcoming-only integration is not part of historical retention. No actual provider coverage prior to first successful capture is guaranteed.

## Rollback

If the user interface fails, return release mode to `off` in a reviewed frontend commit and bump the asset URL; confirm the original calendar and RSVP behavior remain available. Existing signed-in tabs need a reload. To immediately restrict actual source visibility, use the existing server-side source controls rather than the UI switch. Keep captured data and applied forward migrations intact, unless the owner separately approves a verified restore or targeted correction. No automatic restore or destructive rollback. Existing backups remain the recovery mechanism; check actual backup integrity before release.

## Release readiness review — December 4, 2026

- **Passed:** release switch OFF; all three development jobs (calendar, print-browser and archive-database) passed at development commit `a0357a3c95959ec83683390d59e8061b0168ba1e`. Draft PR #4 remains unmerged and mergeable against main `c2abf7f4cabf1d50bd91dac7460c00ad2c61fd05`. Main's latest Pages deployment also passed.
- **Backup integrity evidence:** the separate private backup workflow's two latest manual runs succeeded December 3. The latest log explicitly confirms encrypted upload and read-back checksum verification. This establishes that the export workflow and encrypted transfer succeeded, not that the data is recoverable. Backup scheduling and cleanup are still off. No new production backup or restore was initiated by this review.
- **Recovery gate outstanding:** verify the separately held age recovery key can decrypt the selected backup and successfully restore it into an isolated local Supabase stack. Do not put the key, SQL, Auth records, or backup content into ChatGPT, GitHub, or shared artifacts. Use a trusted local computer and keep all recovered content private. Never restore to production for this test. The dump does not include Storage object bytes, Edge Functions or full project configuration; retain separate recovery procedures for these items.
- **Before backend merge:** record an isolated restore result (checksum, successful decryption, roles/schema/data restore, representative integrity and access-policy checks, missing coverage) without identifying individual members. Run a fresh encrypted backup immediately before the approved production migration. Verify success and ensure the off-mode frontend is still selected. If recovery cannot be verified, stop and resolve the recovery gap before deployment.
- The new hosted preflight workflow mode is not installed on main yet; no candidate migration has been applied to production or checked against the live hosted catalog in this review. The merge-triggered guarded migration lane will perform the hosted read-only preflight before any write.

## Pending verification

- Hosted database preflight, existing backup verification, live deployed Edge Functions, and actual signed-in pilot have not been performed on this development branch.
- Offline fixtures are not a substitute for the real Scoutbook category list, live provider coverage, and actual account/browser verification.
- Legacy BAND historical support is deferred, not implemented.

## Approved direct-release exception — December 4, 2026

- Owner directed skipping the isolated restore and moving to troop-wide release. This also bypasses the separate admin-only pilot. Latest encrypted backup and read-back checksum were verified December 3; no fresh backup was dispatched. Recoverability, live signed-in role behavior and actual provider history coverage remain unverified. Do not describe them as passed.
- PR #4 merged with the switch OFF. Production deployment run: https://github.com/bsatroop120/troop120-toolbox/actions/runs/47383151154 . The activation candidate sets `everyone`, preserves the per-account readiness check and source permissions, bumps asset versions, and updates What's New. Merge only after that backend run and activation CI pass. Verify the published Pages revision and retain the non-destructive OFF rollback.
