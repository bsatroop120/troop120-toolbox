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

## Configuration checklist (read-only preflight)
1. Register the troop-owned application at https://developers.band.us/ and use My Apps > Connect BAND account for the dedicated adult relay. BAND reviews new application registrations before issuing OAuth client credentials (policy effective September 15, 2025). A calendar subscription is not an Open API access token.
2. Select a separate private adult-only BAND test group. Obtain its Open API band_key (not the numeric web URL ID) and relay user_key through the official Get Bands and Get User Profile APIs.
3. In a secure local environment, supply BAND_POSTS_ACCESS_TOKEN, BAND_POSTS_BAND_KEY and BAND_POSTS_RELAY_USER_KEY as environment variables. Do not paste tokens in GitHub, chat, issue reports, shell history, or app settings. Use a secure secret manager or a private local environment file outside the repository.
4. Run `node integrations/band-posts-bridge/check-connection.mjs`. It checks the relay identity and posting, commenting and content-deletion permissions without reading or changing posts. A successful probe does not enable live synchronization.
5. Configure the group key in CAMPfire Admin > Posts & Chats once the disabled setup release is deployed. No extra permissions are granted to parents, Scouts, or adult leaders.
6. Obtain explicit BAND authorization for persistent cross-platform mirroring, including storage/redistribution under Sections 7 and 9 of its developer terms. The connection check does not establish that authorization.
7. Before activation, implement and verify durable storage, precise identity/audience checks, edit/delete propagation, remote comment ID reconciliation, opt-in notification behavior, and explicit user-visible manual deletion handling when BAND cannot remove a native comment. No automatic sync or historical import is enabled.

The API adapter now also exposes permission-checked post/comment deletion calls, but they are not wired to CAMPfire moderation or used by the pilot runner. A native BAND comment cannot be assumed deletable by this application's credentials.
