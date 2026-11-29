# Supabase migration automation

This is a free GitHub Actions workflow for the existing hosted Troop 120 database.
It is not enabled yet. No old migration will be replayed automatically.

## One-time setup

1. Open the Supabase project dashboard and choose **Connect**. Select the
   **Session pooler** URI (port 5432) for project vionsmadqxigjmygqtoe.
   Replace the password placeholder with the URL-encoded database password.
   Keep the completed URI private. Do not post it in ChatGPT, a commit, an issue,
   a screenshot, or workflow logs. No Supabase personal access token is needed.
2. In this repository's Settings > Secrets and variables > Actions, add
   a repository secret named `SUPABASE_DB_URL` containing the completed URI.
3. In Actions > Supabase database migrations, Run workflow on main with
   mode **check**. This only queries migration history and a few schema
   metadata signals. It does not write to the database.
4. Run the workflow again in **audit** mode. It replays the 42 files in disposable PostgreSQL matching the hosted major version, compares catalog definitions and selected seed/backfill invariants using a read-only production connection, and reports differences without row data. Review the result with the maintainer. The 42 existing historical migration
   files were manually run (or need verification); their timestamps are not
   automatically evidence of application. Reconcile every historical migration
   against the actual hosted schema, grants, and relevant data initialization.
   Only after verifying each already-applied migration, use the Supabase CLI's
   migration repair procedure to record its version as applied. Missing changes
   must be resolved explicitly. Never blindly mark every migration applied,
   reset production, or run the entire historical SQL directory.
5. Only once reconciliation and tests are complete, set repository variable
   `SUPABASE_MIGRATIONS_READY` to `true`. Run check again, then the apply mode.
   The workflow also independently rejects deployment if any of the 42 baseline
   versions are absent from the remote ledger or unknown remote entries exist.

## Future changes

New timestamped migration files are appended in supabase/migrations; do not
edit, remove, rename, or squash applied files. Use CLI-compatible migrations
without manually committing inside the file. Keep migrations atomic and
backward-compatible; verify permission checks and test locally or with safe
fictional fixtures before committing. Never add secrets or live Scout data to
this public repo. Only main-branch migration changes can trigger deployment.
Until enabled, changes to the audit scripts also trigger a read-only audit on main. The workflow checks the pinned baseline, validates the remote history, runs
a dry run, applies pending migrations, and verifies the resulting history.
It serializes jobs. A failure stops the job. Full DB errors are not logged
publicly because they may contain personal data. The check workflow gives
only version IDs and schema metadata.

The current GitHub Pages branch deployment remains independent; a page change
may be published before a database migration finishes. For now use compatible
UI changes and check the database workflow before declaring a release ready.
A later separately configured Pages deployment may enforce database-first order.

Remove the ready variable or disable the workflow to pause automation.
Rotate the database password and update the secret if access is compromised.
Do not reset the password solely for this setup unless the existing password
is unavailable; a reset can disrupt other direct database clients.
