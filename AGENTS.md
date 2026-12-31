# BASE C.A.M.P. — repository instructions

## Scope and authority
- Apply these instructions throughout the repository. Read relevant feature documentation and any more specific AGENTS.md before editing.
- BASE C.A.M.P. (AnyTroop) is a troop management application. Preserve independent unit ownership, portability and low operating costs.
- Consult PROJECT_CONTEXT.md, README.md, relevant feature release playbooks, .github/release-readiness.md, .github/release-readiness.json, .github/cloudflare-migration.md and supabase/ci/README.md as applicable.
- Historical notes may be stale. Verify against active code, workflows and manifests. Surface conflicting instructions rather than silently weakening safeguards.

## Development workflow
- Inspect git status and current branch first. Preserve unrelated changes; never discard user work.
- Use a focused branch based on current main and follow feature-specific branch rules. Documentation-only work should use a `docs/` branch. Never push directly to main.
- Make the smallest complete change that satisfies the request. Reuse existing modules, helpers, styles and tests. Avoid unrelated refactoring, new dependencies and recurring costs.
- Keep one coherent change per PR. Explain material tradeoffs and blockers. Do not claim implementation, testing or deployment without evidence.
- Do not commit, push, merge or deploy unless authorized by the task. Respect feature-specific approval requirements.

## Application architecture and UI
- The static application entry point is docs/index.html. Resolve active versioned JS/CSS assets from that file; do not assume the highest filename version is active.
- Preserve modular architecture, asset versioning and cache invalidation conventions.
- Reuse compact controls: desktop buttons must be content-width, not oversized or full-width unless explicitly requested. Preserve adequate mobile touch targets.
- Keep responsive wrapping, accessibility, keyboard focus, light/dark themes and existing unit branding consistent.
- Preserve navigation, drag-and-drop, destinations, permissions, visibility, dashboard configuration, saved data and unrelated features.
- Avoid arbitrary delays or reload workarounds for initialization races. Load independent nonessential data without blocking essential UI.
- Review docs/learning-center-v1.md whenever a feature, permission or workflow changes. Update affected guides in the same PR, keep examples unit-neutral and safe for public distribution, and bump the Markdown cache key in the active Learning Center script and its script URL when content changes.
- Update What's New for meaningful user-facing changes using the existing mechanism.

## Security, data and integrations
- Enforce authorization server-side with RLS and permission-checked RPCs/Edge Functions; UI visibility is not a security boundary.
- Preserve unit isolation, guardian-to-Scout relationships, role permissions, youth safeguarding and consent requirements. Never broaden access as a shortcut.
- Do not assume general multi-unit onboarding is enabled. Preserve current provisioning constraints while designing portable unit-scoped features.
- Never expose credentials, tokens, private calendar feeds, youth/family data or production secrets in source, logs, tests or shared artifacts.
- Use the documented forward-only Supabase migration lane and manifest/dependency checks. Do not replay legacy migrations or make destructive production changes without explicit approval and recovery planning.
- Scoutbook is authoritative for imported advancement and calendar data. Preserve workbook notes and existing records; do not infer completion credit.
- Keep troop-owned documents in that troop's Google Drive where applicable. Use unit- and feature-scoped folders, least privilege and existing verified integration patterns. Do not assume a shared folder grants unrestricted application access.
- Avoid unnecessary database/storage growth. Prefer existing repository-backed static catalogs and troop-owned document storage where appropriate.

## Testing and release
- Run focused automated tests for changed behavior and regressions. Follow the active readiness manifest for suite selection; core regressions always run, while feature suites run when the full PR diff matches their declared paths. CI infrastructure changes may select every suite. Do not skip a selected or otherwise mandatory check to save time.
- Use disposable environments for database tests. Never run destructive tests against production.
- If local tooling is missing, report it and use approved CI checks where appropriate; do not install unnecessary tooling without authorization.
- Before merging, verify `CI / Release Readiness` succeeded for the exact PR merge tree and all applicable database/function gates selected by the manifest. A docs-only change does not imply every feature suite ran. Do not assume GitHub branch protection enforces this.
- Follow the guarded Cloudflare production workflow and verify deployment/live asset hashes when deployment is authorized. Keep native Cloudflare branch builds disabled as documented. Do not change DNS without separate authorization.
- Distinguish automated checks from signed-in, physical-device or manual visual checks. Leave manual visual verification to the owner unless requested; flag outstanding mandatory checks rather than claiming they passed.
- Follow documented recovery procedures; prefer reviewed compensating migrations over destructive rollback.

## Efficient execution and reporting
- Scale local work to the actual risk. For copy, sizing or styling changes, inspect only affected code and run a quick focused check. For functional changes, test the feature and its affected dependencies. For authorization, youth safeguarding, unit isolation, database, authentication, integration or release-infrastructure changes, perform thorough relevant security and regression checks.
- Use the existing automatic Release Readiness suite selection rather than creating a second release pipeline or manually running every feature suite. Keep core checks, selected checks, exact-tree release proof and guarded deployment verification mandatory. Broad shared-file changes can still require more suites; never bypass them.
- Avoid duplicating CI checks locally unless needed to diagnose or validate a change. Batch related inspections and tests; reuse results for the same unchanged commit.
- GitHub Actions runs independently. Do not repeatedly poll pending checks, re-fetch unchanged logs, or repeat completed checks. When only implementation/PR creation is requested, open the PR and stop; when merge/deployment is authorized, wait a meaningful interval based on typical workflow duration before checking and inspect failures only when necessary. Verify the final release once, using the existing guarded workflow evidence.
- Use the lowest practical reasoning effort and smallest reliable tool workflow. Keep manual visual verification with the owner and do not add new paid services or dependencies for release automation.
- Read only relevant files and instructions, avoid repeated inspections and planning, and batch related operations where safe.
- Proceed with approved implementation without repeatedly asking for confirmation. Stop for genuine blockers, ambiguous material requirements or required approvals.
- Report changed files, tests and actual outcomes, branch/PR/commit identifiers when applicable, deployment status and outstanding risks. Be concise.
