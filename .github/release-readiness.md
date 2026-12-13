# Release readiness and branch protection (draft)

This is a staged CI-only pilot based on the permanent consolidation and cache maintenance work. No GitHub protection or rulesets are activated by these files.

## Gate

- The PR-only workflow has no path or branch filter. Core regressions always execute, and all existing PR feature workflows are called as local reusable workflows at the exact tested commit. Previous non-PR push/manual/scheduled triggers are retained.
- The manifest preserves the audited PR path filters. A full local three-dot diff avoids GitHub's path-filter file-list limit. Changes to shared CI infrastructure force every suite; database and function changes additionally force isolated database/security suites.
- Each reusable workflow exports the exact result of every inner job. The final gate runs after all called suites, even if a job fails. A required suite or inner job must report success. Missing, failed, canceled, neutral, timed-out or unexpectedly skipped results fail the gate. Only explicitly nonapplicable suites may skip.
- The two workflows that contain privileged Pages deployment or cache deletion are never called by PRs. Their PR validation is extracted into read-only test-only workflows. The Pages prepare/deploy code and trusted cache safety/preview/deletion jobs are unchanged.
- No production credentials or data are supplied to the gate. Same-repository PRs are required because the existing isolated patrol and View As browser tests deliberately restrict their execution. External contributions must be reviewed and moved to an internal branch before release. The gate does not weaken those restrictions.
- The fixture tests validate selection, inventory, disabled ruleset proposal, and negative gate outcomes. GitHub Actions must additionally validate real reusable output propagation, an all-suite run and representative narrow-path runs before the gate is eligible to become required. Never merge if a failed or missing check is unresolved.
- The proposed ruleset is a file only, disabled, with main-only scope, no bypass actors, strict up-to-date checks, PR-only merges, no force push/deletion and the stable Release Readiness status. Confirm the actual check context and its GitHub Actions source before applying. Required checks alone cannot defend against intentional modifications of the gate or tests by a writer; protect workflow and policy edits with explicit human review (and preferably a second reviewer when available). Do not enable rules until the administrator approves.

## Direct-to-main automation audit

1. import-album-covers.yml generates docs/album-covers-v17.js and currently pushes HEAD:main.
2. merit-badge-catalog.yml generates docs/merit-badge-catalog-v1.json and docs/merit-badge-history-v1.json from a pinned public source and currently pushes HEAD:main.
3. github-system-health.yml commits only to system-health-history; keep that branch outside the proposed main-only ruleset.
4. publish-pages.yml deploys a Pages artifact rather than committing code. Its trusted main-only publish, resource database release gate and deployment permissions remain unchanged.

Before activation, convert the two generators to trusted-main runs that push unique generated branches and submit reviewed PRs instead of main. Use the built-in token, exact generated-file allowlists and no new PAT or paid service. If repository settings prevent automatic PR creation or require approval of resulting CI, have an administrator open/approve the generated PR; never bypass the gate or auto-merge generated content. Test both workflows with fictional generated outputs and no actual photo/member data. Keep all deployment and migration paths unchanged.

## Rollout

First finish and verify PR #231 and #232, including the live cache preview and explicit activation. Then retarget this stacked draft to the resulting main, verify all suite commands and outcomes, review the direct-push conversions, and test enforcement on a disposable branch or through offline policy fixtures. Do not create or activate production protection without explicit approval. Rebenchmark actual elapsed CI on representative PRs; this all-suite CI-change pilot is not representative of ordinary application PRs.

## Generated-content conversion pilot

Both generators now publish only their allowlisted generated outputs to unique `generated/` branches, never `main`, and attempt to open reviewed PRs with the built-in token. Existing main-only push and manual generation triggers are retained. The pinned public catalog source and Google Photos host checks remain unchanged. If PR creation or bot-triggered CI requires administrator permission, the generated branch is retained and the workflow reports the manual review route; do not create an elevated PAT or bypass CI. Offline fixtures exercise file staging, trusted run identity, unexpected edits, deletion, symlinks, stale main, no-op updates, branch-only push and PR creation failure. The live generators have not been executed as part of testing. The production branch protection proposal remains disabled.
