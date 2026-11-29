# Supabase migration automation

The existing 42 SQL files are a pinned legacy reference. The live audit showed
that their full contents were not all installed: the test leadership report
schema and configurable calendar change are absent, and some older function
bodies differ. Do NOT replay them or mark them all applied.

Starting with 030, reviewed new migrations use a **forward-only** deployment
lane. The existing SUPABASE_DB_URL repository secret is used; no new secrets
or manual SQL copying are needed. The GitHub workflow runs on main changes
to migrations or the forward manifest. It verifies the legacy file hashes,
requires a complete manifest of forward versions, verifies existing hosted
dependencies against a disposable reference database, runs rollback-only
regression tests there, and constructs a temporary CLI project containing
only the forward migration files. The CLI performs a dry run and applies
only pending forward migrations, recording their real versions in
supabase_migrations.schema_migrations. The workflow verifies the recorded
versions and expected schema afterward. No legacy migrations are recorded as
applied. Fail closed on unexpected history, changed files, missing or changed
dependencies, unrecorded existing targets, test failures or CLI errors.
The legacy audit remains available in manual audit mode; unresolved older
features are a separate remediation task and not silently restored.

For new work append a timestamped SQL file with no explicit transaction
commit or rollback, add its Git blob hash and precise dependency and output
selectors to supabase/ci/forward-manifest.json, and a rollback-only test for
the new behavior and authorization. Do not edit pinned files. The script
compares definitions exactly except conservative token-based normalization
of simple function-body formatting. A mismatch requires review; do not
weaken security checks to force deployment. For a migration altering existing objects, include exact existing catalog
keys in both requires and alters. The worker verifies the old definitions,
requires the expected changes in the reference database, and compares the
new definitions after deployment. Use creates only for newly introduced
objects. Migration 033 adds a resource category by widening one existing check.

To pause automatic deployment set repository variable SUPABASE_MIGRATIONS_PAUSED
to true. Never share credentials or live database content in this public repo.
GitHub Pages is still independent; verify the database workflow before
announcing a release as ready. Audit/check modes are read-only on Supabase.
Only the deployment step writes to Supabase.
