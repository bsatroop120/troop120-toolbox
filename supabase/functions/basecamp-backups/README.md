# Basecamp Backups setup

The Administration → Backups panel works with the existing manual workflow in the private backup repository. Until the function and token are ready, administrators can use the panel's GitHub link for dispatch and logs.

1. In GitHub, create a fine-grained personal access token owned by the backup repository owner. Select only `bsatroop120/basecamp-backups`, grant **Actions: Read and write** (and GitHub's required read-only metadata), and set an expiration. Do not grant Contents or Administration access.
2. In the production Basecamp Supabase project, use **Edge Functions → Secrets** to save the token as `BASECAMP_BACKUPS_GITHUB_TOKEN`. Paste directly in Supabase. Never store it in GitHub Pages, source code, a chat, or a client configuration.
3. Deploy the `basecamp-backups` Edge Function from this revision with the Supabase CLI using the intended Basecamp project reference. The function validates the caller with Supabase Auth, then checks active adult Troop 120 admin membership server-side. Keep gateway JWT verification enabled where supported by the project's signing configuration.
4. Open Basecamp as an administrator and check that history lists the existing runs. Verify that a non-admin cannot call history or dispatch. A click on **Run backup** requests a real, read-only production export to private Drive. Inspect the selected run in GitHub for the checksum result.
5. Rotate the token before it expires. GitHub keeps detailed logs private. Basecamp receives only the run ID, start time, status, and conclusion.

Scheduling and Drive retention cleanup remain disabled until an isolated restore succeeds. This integration uses the existing Supabase project and backup workflow.
