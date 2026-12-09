# BAND Bridge: Phase 1 pilot foundation

This draft integrates the setup into Admin > Posts & Chats and adds a BAND provenance label to existing post/comment rendering. It includes a server-only BAND Open API adapter and an injectable, fixture-testable bidirectional synchronization engine. **No live data is synchronized by this draft.**

## Scope and next implementation slice
- Keep existing troop feed, native composer, comments and notifications; do not change any group chat.
- Confirm the BAND board and CAMPfire feed contain only the intended audiences. Manage memberships separately.
- Use a dedicated BAND relay account and explicitly attribute its outbound text to the original CAMPfire author. Do not impersonate a BAND user.
- Store credentials server-side only. Do not commit a token, client secret, group roster, or message contents.
- Implement the production unit-scoped storage adapter: atomic idempotent import into toolbox_private.posts_chat_entries, remote post/comment keys, durable outbox with a unique local entry ID, lease, explicit activation time and manual reconciliation for ambiguous writes. Set source='band' on imports; native rows are 'campfire'. Use existing access checks and signal triggers, never give direct table access to clients.
- Add an authenticated/admin-checked Edge Function and a bounded scheduled worker only after database integration, authorization and a sandbox test pass. No GitHub Actions polling.
- The existing 2,000-character/4,000-byte text limit applies; photos, attachments, audio, mentions, reactions, edits and deletes need separate handling. Do not enable a real troop feed before moderation/delete behavior and audience controls are end-to-end tested. Never expose a removed post by reimporting it.
- The BAND API write-comment response does not include a comment key. A dedicated relay account plus durable delivery state avoids reimporting its own echoes; exact comment reconciliation and deletion propagation are not implemented yet. Ambiguous writes must not be auto-retried.
- Run the fixture tests with node --test tests/band-posts-bridge.test.mjs. Fixtures contain no troop data.
- BAND's terms restrict storage and redistribution of API-derived data. Obtain applicable permission before activating persistent mirroring. See https://developers.band.us/develop/policy/terms and https://developers.band.us/develop/guide/api.
