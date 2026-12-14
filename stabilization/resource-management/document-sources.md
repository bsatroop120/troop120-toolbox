# Document sources — implementation and release gate (PR #244)

The existing admin resource placement and audience controls are reused. Direct links remain independent of Google credentials. Native files are private, download-only attachments. Connected Google Drive folder listing is optional: metadata only, no Apps Script, no public sharing requirement, no fallback across units. Only resource-only folders should be shared with a unit's dedicated read-only Google service account. The file names themselves become visible to the selected resource audience; Google still checks access when a file is opened.

The draft uses 5 MB per file, 250 MB per unit, and an 800 MB project-level reservation ceiling including other buckets. These are conservative design limits, not a guarantee of remaining organization-wide billing allowance. Existing project storage is not migrated. File format screening is not malware scanning. Incomplete reservations may require administrator cleanup after 15 minutes. Native upload cards may be moved; copying uploaded files is not yet supported.

## Testing

The existing unit-admin CI job first runs the pinned baseline and forward manifest with fictional authorization fixtures in disposable PostgreSQL. It then runs Edge Function type checking and unit tests and a separate local Supabase stack using the repository's pinned CLI (3.4.0). The latter uses actual Auth, Storage and Edge Function HTTP requests; no hosted secrets or member data are used. The application schema is reconstructed from hash-verified reviewed migrations, not the obsolete hosted staging schema. It checks native file bytes, unsupported files, limits, audience changes, other-unit access, direct object and signed-URL denial, deletion and disconnected Google behavior. The optional real Google credential test and enabled-source desktop/mobile tests still need to pass before the relevant features can be enabled.

## Release

The candidate SQL is intentionally outside the production migration directory until these gates pass. Generate the migration using the pinned CLI, register its reviewed object scope and blob hash, and extend the forward preflight to verify the restrictive Storage policies. Provision the private bucket via the supported Storage API with exact limits; do not directly modify Storage objects. Register the new Edge Function with the existing exact-tested-PR deployment process and verify hosted settings and access before enabling it. Do not remove or migrate the existing Troop 120 resources during this release.
