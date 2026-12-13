# GitHub Actions cache maintenance

This workflow is separate from production and PR regression consolidation.

- A scheduled sweep runs daily at 05:25 UTC. It deletes only exact `refs/pull/<number>/merge` caches whose PR is confirmed merged and closed, and whose merge, creation and last access are at least 24 hours old.
- All main, ordinary branch, tag, unknown, open-PR and closed-but-unmerged PR caches are retained. Closed unmerged PRs may reopen; they are intentionally not automatically deleted.
- Manual dispatch defaults to dry run; explicit `apply=true` enables the same restricted deletion policy.
- Only trusted main-branch scheduled/manual runs in the Troop 120 repository can delete caches. Pull requests run offline safety tests, never the privileged job. The cleanup job uses the built-in GitHub token with scoped read/write permissions, not production credentials.
- All cache pages and PR states are checked before deletion; API failures stop the run. Deletion by exact numeric ID, no broad key matching. An already-expired cache is harmless. At most 500 caches are deleted per sweep.
- No additional paid infrastructure or packages. No changes to test coverage, database, user records, hosting or deployment workflows.

Review and merge only after the offline tests pass. First perform a manual dry run on main and inspect the eligible count and bytes. To suspend future scheduled deletion, disable this workflow in GitHub Actions or revert its introducing commit. Merged PR reruns may recreate caches; subsequent sweeps handle those after the grace period.
