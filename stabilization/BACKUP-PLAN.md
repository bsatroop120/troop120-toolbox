# Weekly encrypted backup and recovery — proposed design

Owner decision: automated weekly encrypted backups, no additional startup or recurring costs. Storage, retention, credentials, and key custody still need approval. **No live export, storage provisioning, schedule, or restore has been configured.** Do not request secrets in chat or export live data until approved.

## Verified free-tier constraints (December 3, 2026)

- [Supabase free-plan backup FAQ](https://supabase.com/kb/faqs/platform/free-plan-backups) confirms automatic backups are not included on Free; manual CLI backups are supported. [Pricing](https://supabase.com/pricing) lists 500 MB database quota and no automatic backups or native branching on Free. Do not adopt paid services.
- [Supabase CLI backup/restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) describes logical role, schema and data exports. Validate database version, extensions, managed-schema customizations, and consistent snapshot design. Preserve Auth data, role and guardian links, migration history, custom policies/triggers, and application records.
- Storage object bytes are not included in database dumps. Inventory actual bucket use, Edge Function/configuration, Auth/OAuth and SMTP, scheduled jobs, integration settings, migration history and encryption/Vault dependencies. Versioned code is already in Git. Protect required secret material and encryption root keys separately. No secret values in Git, logs or documentation.
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) confirms standard public-repository hosted compute is free. [Artifact permissions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts) follow repository read access. The public Basecamp repository, releases, logs and artifacts are **not approved for production backups, even encrypted**.

## Proposed implementation

Use existing troop-controlled, restricted storage outside the public repository. Prefer a dedicated backup identity and least privilege where feasible, scoped destination access and strong authentication. Explicitly review privileged export access. Store credentials in approved secret storage; never echo credentials or records.

Run weekly (proposed Sunday early morning Eastern Time; schedule to confirm). Export logical backup using TLS verification in a restricted transient environment; ensure consistency across export components. Encrypt and authenticate before uploading with recipient public-key encryption (e.g. age), with private decryption key held separately by authorized troop custodian. No plaintext upload, shared links, or public artifacts. Record non-sensitive timestamp, source version, encrypted bytes, checksum and success/failure. Verify archive and destination; remove transient copies. Fail closed on missing credentials or failed export, encryption, upload, or verification. No production writes. Never prune previous good backups before new archive verification. Future System Health should show non-sensitive backup status.

Proposed retention: eight weekly copies, subject to measured archive size, free storage capacity and owner agreement; allow space for in-flight copy. Weekly cadence allows up to seven days of data loss; recommend approved pre-migration backup. Keep a second encrypted off-device copy when feasible at no cost. Confirm authorized custodian and key recovery.

## Destination choice required

1. Existing troop-controlled private cloud folder (recommended if capacity, permissions and unattended upload can be verified).
2. Existing trusted always-on computer/NAS, with restricted directory and encrypted off-device copy.
3. Separate private repository/artifact service only after quota, permissions, retention and confidentiality review; not the public repository.

Do not use personal, MSP or client storage for youth records without appropriate authorization. Verify current storage capacity and any costs before setup.

## Recovery verification

First prove export, encryption, decryption and restore on fictional data in an independent disposable database. Check counts, constraints, role/guardian isolation, admin protection, Scoutbook overlays and notes, messages, calendar identities, RSVP/attendance, packing, quartermaster and member/account links. Test wrong key and corruption failures. Record restore time, required configuration and recovery steps. Real-data recovery testing requires explicit approval and secure isolated environment; never restore over live DB or use real Scout data in browser fixture tests. Do not claim full recoverability until a representative restore succeeds.

## Required decisions

- Storage destination, authorized custodian, execution host and unattended access.
- Retention within measured free capacity, recovery key custody and second copy.
- Approval to configure weekly export after successful synthetic test.

Status: proposal only. No live backup created, no credentials accessed, and no new cost authorized.
