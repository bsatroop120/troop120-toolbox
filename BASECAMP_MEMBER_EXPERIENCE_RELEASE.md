# Base C.A.M.P. member experience release

This branch starts from `f137342` on `main`. It is for review and requires explicit production approval. No hosted database writes, deployment, or production-account testing were performed.

## Changes

| Improvement | Behavior |
| --- | --- |
| Adult chat verification | Room edits preserve the verifier and expiration of unchanged, valid proof. Loss of the qualifying staff role, verified account link, active adult membership, or email confirmation invalidates proof and the open room edit. Supervised rooms still require two qualified adults and a qualified female leader where required. |
| Appearance | My Settings saves Light Mode, Dark Mode, or System Default to the signed-in account. System Default is the initial choice and follows device settings. Personal color scheme and button palette preferences remain independent. |
| Calendar to Trip Planner | Event Details shows View Trip Plan when the caller can access both the visible event and its plan. The plan opens read-only. Existing editors can enter editing mode. The latest updated plan is selected if multiple plans point to the same event. |
| Live Posts & Chats | Supabase Realtime sends per-account change signals for posts, replies, moderation, chat messages, and read-cursor advances. Existing authorized reads supply the conversations and counts. Polling remains available on reconnect or if the channel is unavailable. |
| Chat membership | An administrator can search approved accounts, filter by role, and select several people by canonical member ID. The picker identifies people already assigned. The server still enforces eligibility and uniqueness. |
| US federal holidays | Annual Calendar generates nationwide recurring dates and weekend observances for its August–July range. A configured US Holidays filter takes precedence when available. Otherwise the built-in US Holidays filter is saved separately from the Holiday event-type filter. |
| Submission attribution | New attendance records and first leadership report submissions record the authenticated canonical member ID, name at submission, and server timestamp. Later edits retain the original attribution. Historical attribution is omitted when the system has no verified submission record. |

## Migration checklist

| Version | Purpose |
| --- | --- |
| `20261205014100` | Preserve verification provenance and invalidate it when the existing eligibility rules change. |
| `20261205014200` | Add account-scoped appearance with an owner-only read policy and an actor-bound save. |
| `20261205014300` | Add the permission-checked event-to-plan lookup and retain unambiguous legacy BAND links in a private mapping. |
| `20261205014400` | Publish account-scoped change signals. Keep message content and read markers in their existing private tables. |
| `20261205014500` | Save the generated holiday source preference. The original read endpoint keeps its existing response for older clients. |
| `20261205014600` | Capture immutable report and attendance submission attribution on the existing write paths. |

Each migration has a rollback-only fixture and an entry in the guarded forward manifest. The migration sequence can be replayed with fictional data and the Supabase auth reference schema. The Realtime table exposes a random row ID and a revision for the currently authorized account. It contains no room IDs, post IDs, text, author details, or unread counts. The existing Scouts, guardian, staff, administrator, SPL, and ASPL permissions remain the authorization gates for their respective features.

## Verification

- The full Node test suite passed 169 tests. The calendar release check passed 43 tests and checked active script syntax. The pre-existing newline-sensitive calendar assertion now works with both Windows and Linux checkouts.
- The disposable PostgreSQL-compatible engine replayed 159 migration files. The integrated run checked 28 catalog transitions and ran 69 SQL fixtures, including permission and youth-safeguarding checks. The two migration projection unit tests also passed.
- Fourteen Deno calendar parser and refresh-handler tests passed, and the supplemental refresh service passed type checking.
- Desktop Chrome and mobile-sized touch profiles exercised the appearance preference, chat roster picker, event-to-trip navigation, and calendar filters. Sampled dark-mode form, event, menu, and calendar text exceeded a 4.5:1 contrast ratio. The browser calendar suite checked normal and crowded PDF output plus restricted-calendar confirmation.
- Role checks used fictional accounts. Physical-device and installed-PWA testing, hosted Supabase WebSocket delivery between real sessions, and a full authenticated staging walkthrough remain release checks. Realtime applies while Basecamp is open. It does not add operating-system push or a paid provider.
- Older BAND records can be associated when the snapshot supplies the same stable reference or gives an unambiguous legacy date-and-title match. A legacy event with no stable identifier or a previously moved event with no matching snapshot cannot be recovered by guessing.

## Production deployment and recovery

1. In staging, apply the guarded forward migrations and verify fresh sign-in, member administration, navigation, dashboards, calendar sync, RSVP, communication, reports, attendance, advancement, and settings. Include the administrator, adult leader, linked parent, ordinary Scout, SPL, and ASPL access checks. Confirm reconnect, resume, and read clearing with two independent sessions, plus Safari on iPhone and Chrome on Android where available.
2. Before approving a merge into `main`, verify a recent restorable backup for the correct Supabase project, including the database and any required Storage objects. Review the backup job and validate restore into an isolated project. Record the backup timestamp, previous Pages revision, current migration version, and release commit.
3. Recheck concurrent changes and migration preflight against the actual release base. The repository automatically runs guarded migrations after a merge into `main`, and Pages publishes independently. Coordinate their order, verify the recorded migrations, and check the Pages build before announcing the release. Confirm the existing Supabase plan can support the observed volume and retain the polling fallback during rollout.
4. If the frontend needs to be rolled back, publish the last known-good frontend assets and keep applied migrations recorded. Those database additions are backward compatible with older clients.
5. If a database change needs to be reversed, use a reviewed compensating migration and retain verification, attribution, and preference records. If Realtime is the problem, remove the signal table from the publication or disable its signal triggers through that migration while polling continues. Retain all applied migration history. Reserve a backup restore for data recovery and reconcile any valid writes made since the backup before restoring.

The holiday dates follow the [Office of Personnel Management federal holiday schedule](https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/). Realtime uses the existing [Supabase Postgres Changes service](https://supabase.com/docs/guides/realtime/postgres-changes).
