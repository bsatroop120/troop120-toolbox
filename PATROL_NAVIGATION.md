# Patrol navigation

Patrol links are populated from the existing authorized patrol access function. Adult administrators and leaders see a collapsible Patrols group and an overview of active patrols; other members retain the patrols authorized to their account. The group preference is saved per account and unit in browser storage on the current device.

The overview uses the existing authorized patrol roster functions for active scout counts and patrol leadership. The current patrol schema does not contain emblems or adult-to-patrol assignments, so the page shows placeholders for those fields. Archived patrols remain available through their existing links, but are excluded from overview totals.

Quick Access supports patrol centers and the overview in addition to existing patrol tools. Server-side shortcut validation is extended by migration 151; that migration must be installed before saving the new desktop shortcuts. No migration or deployment should be applied without the normal review process.

Patrol access and roles refresh when the app returns to the foreground and at one-minute intervals while visible. Server-side patrol and roster checks remain the authority for data access.

For isolated database verification, install `@electric-sql/pglite@0.6.1` in a temporary test dependency directory and run `tests/patrol-database.cjs` with that directory's `node_modules` on `NODE_PATH`. It replays migrations into an in-memory database and runs the rollback-only patrol authorization test with fictional accounts; it never connects to a hosted database.
