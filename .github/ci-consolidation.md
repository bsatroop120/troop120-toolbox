# Consolidated pull-request checks

PR #230 validated all eleven standalone suites in three jobs, using the same two pinned Playwright images. This workflow retains those test commands and runs all three groups on every PR (including ready-for-review), with no path-based skips.

- **CI / fast regressions**: workbook, rank emblems, trip layout, personal dashboard, photo upload, plus the suite-parity guard.
- **CI / Playwright 1.58.2**: advancement/resource/packing tests, leadership permissions, member role editor, roles and permissions layout.
- **CI / Playwright 1.56.1**: supervised posts/chats and unit branding.
- The eleven original workflow files retain their existing push and manual triggers and test commands. Their PR triggers alone move to the consolidated workflow.
- Other PR workflows, isolated database/authorization tests, production deployments and repository protection settings remain unchanged.
- Only superseded runs for the same PR may be canceled. Manual runs stay independent. Read-only contents permission and non-persistent checkout credentials are retained.
- A failed suite fails its job; independent subsequent suite steps still run unless setup failed or the job was canceled. No continue-on-error.
- The parity guard fails if a standalone suite's commands drift from its PR equivalent. When updating a suite, update both definitions in the same PR. Do not retire standalone workflows or modify required checks without a separate review.
- Before merging, a repository administrator must verify effective required checks; the branch metadata and ruleset listing indicated no configured required checks at implementation time, but a full administration-level protection read was unavailable. Never bypass a failed or missing required check.
- Benchmark subsequent full PRs against the five-PR audit. The pilot measured runner time, not full PR turnaround. Roll back by reverting this commit if coverage or reliability regresses.

No application code, credentials, member data, database migrations or paid infrastructure are changed.
