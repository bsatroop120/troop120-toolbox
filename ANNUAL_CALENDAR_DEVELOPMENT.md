# Annual Calendar — implementation checkpoint

Status: development branch, not deployed. The original Google Drive calendar and live integrations are unchanged.

## Phase 1 preview
- Troop Desk > Annual Calendar, separate from the existing Troop Calendar.
- Separate optional Quick Access key (desktop and mobile), with a proposed database allow-list migration; do not apply until verified.
- August–July, two columns of six months, regular meeting dates grouped above other events, title-based No Meeting exception, cross-month ranges, Eastern time, overlapping date colors, chronological lists, source and type filters, and print/PDF using current view.
- Reads existing authorized snapshots and global source visibility. No new private feeds or database permissions are introduced.
- Preview reads saved data rather than launching a new provider refresh; reload reads the latest cached snapshot.
- Palette and layout are provisional until the original Google Drive calendar is compared with a real print.

## Release blockers / next phases
1. Existing Google/Scoutbook/BAND importers discard completed events and limit expansion to ~548 days. Design an annual-history snapshot and bounded full-year coverage, with a clear per-source coverage indicator, deletion handling after successful authoritative sync, and no loss of historical events. A source may not publish older data; use the original sheet as explicitly labeled history only if approved. Do not publish an incomplete annual calendar as definitive.
2. Inspect actual Scoutbook ICS CATEGORIES/provider-specific fields and the administrator's category list. Add category ingestion, validated type mappings, admin overrides keyed by source and stable event identity, plus reset-to-source. Preserve overrides across reschedules; handle recurrent occurrence IDs. No Meeting title exception must remain separate even when source category is Meeting.
3. Add extensible Admin > Calendar Sources with multiple ICS feeds, names, defaults, enabled state and per-source visibility Everyone / Adult Leaders Only / Only Me. Store feed addresses server-side, validate HTTPS destinations against SSRF (including redirects and private addresses), restrict membership and enforce RLS/RPC visibility across all calendar surfaces and exports. Use centralized bounded refresh with cached snapshots and failure status; confirm free-tier usage.
4. Implement authorized-source filters and per-account preferences, deduplication without altering RSVP identity, public-only print option, and role-isolation tests. Test dense months and legal-size fallback with no silent truncation. Ensure private calendars are never rendered in a public print.
5. Test active assets, mobile navigation, desktop quick-access save, historical/year coverage, overlapping source identity, parser changes, database policies, and print/PDF at letter landscape. Obtain layout approval before merging to main or deploying.

## Second development checkpoint — annual feed coverage
- Google and Scoutbook now have a separate annual summary parser and proposed private Supabase snapshots covering the previous, current and next scouting years (August–July), with sanitized ICS CATEGORIES when present. The original upcoming snapshot still uses its existing time filter and event IDs.
- The database read path requires active membership, source visibility, enabled status and a matching latest successful refresh timestamp. Older snapshots cannot surface after a feed URL change or newer sync without an annual snapshot.
- Source-provided history is not guaranteed. The importer cannot reconstruct dates a provider omits; historical archival policy and original sheet comparison still need validation. BAND remains upcoming-only at this checkpoint. The UI clearly flags those limitations.
- Parser fixtures and database permission/publication tests are written but not yet executed against Deno/Supabase. Do not deploy until migration, Edge Function and browser tests pass. Deploy the migration before the updated functions.

## Development-only verification
- Added a read-only GitHub Actions workflow to run the model and calendar parser fixtures on the feature branch and relevant pull requests. No Supabase credentials or deployment are used by this workflow.
- The production migration workflow also includes the new annual parser fixtures, if the eventual change is approved for merge. Database and visual print tests are still release gates.

## Third development checkpoint — five-year history
- Approved retention: five completed August–July scouting years, the current year, and future scheduled events within the supported annual import window. Default 5; administrators can choose 1–5 via scoped RPC, with the settings UI to be added in Calendar Sources. Reducing retention purges older records; increasing it cannot reconstruct missing history.
- Scoutbook completed events actually observed in a successful annual snapshot are stored in private history. Current events win by stable key. Disappearance inside the reported rolling one-year lookback removes the stored record; older disappearance is treated as inferred age-out. The exact feed boundary and completeness still need live verification. An administrator can remove an inferred age-out; UI for removal remains pending. Failed syncs do not reconcile history. Replacing the feed clears its old archive; disabling hides it without erasing it.
- Annual UI retrieves one scouting year per request and offers retained years. Archived counts and incomplete coverage are labeled; historical dates not captured before rollout cannot be reconstructed. Google and BAND long-term archive reconciliation remains pending until their feed coverage is verified. No production migration or deployment has been requested or performed.
- Old rows are pruned on successful annual synchronization or retention changes, and out-of-range years are blocked at read time. Scheduled cleanup for long-disabled sources is a future maintenance task. Added secret-free disposable PostgreSQL CI for the three annual migrations and regression fixtures.

## Fourth development checkpoint — persistent classifications
- Per-event type overrides now have a proposed private table and scoped administrator save/reset RPC. Overrides are joined only to already authorized annual events, persist across date and title changes with stable provider IDs, and clear when a feed is replaced. No changes to original feed data or RSVPs. Old overrides follow the archive retention cutoff.
- Annual view allows admin clicks on agenda event names and grouped meeting dates, with an event selector when several meetings share a day. The editor displays the provider category and automatic type, offers reset to automatic, and updates the current calendar after a confirmed save. No Meeting cancellation titles remain authoritative. Print renders plain event labels, not edit controls.
- Current override support is Scoutbook and Google annual snapshots. BAND and additional feeds need their annual identity and permissions before editing is enabled. Actual Scoutbook category values and the final palette still require verification.
- Corrected archive test: retention write and stable read are verified in separate SQL statements, rather than using a single expression with ambiguous snapshot/order semantics. Added regression checks for administrator-only overrides, hidden source, unknown IDs/types, stable reschedules, reset, source replacement, and grouped meeting identity. Database and browser runtime verification remain release gates.
