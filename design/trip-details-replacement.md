# Trip Details replacement — approved scope

Replace the standalone Trip Planner with a single event-linked living document. Create only on demand using Upcoming Events > Edit > + Create Trip Details. Once created, show Trip Details alongside Packing List and Meal Plan on desktop and mobile. Everyone in the authorized unit sees the same document immediately; designated permissions control create, edit and delete independently. No separate staff view, no notifications.

## Data and interaction
- Auto-populate event title, dates, destination and map, RSVP Going Scout/adult names and counts, and existing packing/meal plan references. Reuse existing canonical event identity and unit scope, including legacy calendar sources. Existing meal-plan access rules remain in force when opening links.
- Adult Management gains Details tab: contact phone and sharing consent, certification name, issuer, completion and optional expiration dates, driver eligibility and passenger capacity. Include custom certifications. Do not publish private contact data; the common document contains only information approved for troop-wide sharing.
- Trip Coordinator and Emergency Contact are directory dropdowns or manual entries; emergency contact need not attend. Pick drivers manually; do not assign vehicles or passengers automatically.
- Editable inline, with autosave, visible save/error state, optimistic concurrency, and field-level Reset to Automatic. Explicit empty overrides persist. RSVP and other automatic fields update until archive. Departure/pickup defaults configurable per unit; do not silently equate activity start/end with travel times.
- Suggest emergency department address, phone and directions from destination if a reliable no-cost source can be integrated; require human verification and allow manual replacement. Weather if feasible, no paid API or subscription. Never fabricate lookup values or silently claim safety readiness.
- One common unit layout, retaining existing designer placement/resizing capabilities; support adding/renaming/removing/restoring custom fields and sections, preview and publish. Stable field IDs separate labels from values. Responsive layout and print follow same layout; aim for one page without clipping longer records.
- Troop Desk > Trip Details archive. Preserve immutable resolved values and layout as of event completion in Supabase; historical corrections require audit history. Handle cancellations/rescheduling and missed snapshot jobs explicitly.
- Retire old standalone planner, link mechanism, obsolete admin controls and Google Drive synchronization only after replacement is verified. User approved deleting legacy plans; do not delete unrelated Drive files or backups. Inventory dependencies and use a guarded migration for cleanup.

## Implementation gates still outstanding
1. Audit canonical event identity, existing RSVP projections, adult directory, layout persistence, permission model and legacy trip schema.
2. Implement forward-only Supabase migrations, unit-scoped RLS/RPCs, server-side access checks, audited versioned saves and archive snapshot lifecycle. Test cross-unit, pending, scout, parent, adult and admin access; no public contact records or secrets.
3. Implement adult Details and certification admin, per-unit defaults, shared event document, layout editor, archive, and reliable optional lookups.
4. Test event creation, all role combinations, multiple patrol links, live RSVP changes, reset/override, concurrency, archive and print, desktop/mobile light/dark. Verify no additional recurring cost.
5. Run required CI, guarded migration/deployment and production verification. Only then retire old mechanism and delete legacy plan records. Do not bypass safeguards.

The isolated model and unit tests in this branch are a foundation only; they are not yet integrated or deployed.
