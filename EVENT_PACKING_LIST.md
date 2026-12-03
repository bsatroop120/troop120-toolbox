# Event packing list (stabilization)
Requested December 3, 2026: one optional existing published packing list in the Event Information editor; link in the Event Information header before print and refresh only when selected.
- Stable event aliases and packing-list IDs; event text and selection use the same version check and staff permissions.
- Readers see links only within existing membership and packing-list permissions. Deleted lists clear associations; renames are reflected on refresh.
- Existing packing list reader and print behavior reused.
- Existing clients can continue saving event text; the legacy endpoint preserves the association.
- [x] Prepare feature code and migration on separate branch based on production snapshot.
- [ ] Verify fictional JS and disposable PostgreSQL tests; check desktop and mobile interaction.
- [ ] Review production HEAD and backup/recovery readiness before approval.
- [ ] Obtain owner approval for deployment.
No production data changes or secrets used in this branch's test workflow.
