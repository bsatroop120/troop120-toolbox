# Active-version regression test repair — December 3, 2026

Owner approved the recommended automated-test repairs after the first offline audit. Work confined to stabilization branch; no live site/application changes. Production SHA: `b0a79bc40fa8e385bef009604300f1246ba601fe`. Test commit: `c81cca881d34c84210095ffee32e48f38ff2e146`. [Network-isolated run 47208496515](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47208496515).

## Changes

- Shared resolver in tests/active-assets.cjs selects exactly one matching version from docs/index.html and fails on missing or ambiguous assets. It does not choose the highest numbered file.
- All 27 original test files updated to resolve current referenced script/style versions where appropriate; legacy event-document helper tests retained, and the former event screen integration check now tests the actual native rich-text editor, authorization, sanitization and versioned saves.
- Mobile Photos checks the five-tab layout and authorized gallery route. Troop Desk checks the required resource destinations, access gating and stable keys rather than obsolete fixed card/back-link counts.
- Mobile Packing Lists tests verify the remaining permitted shortcut route and keep the former direct account-menu access requirement as a separate failing check. Do not waive that requirement without owner review.
- Added resolver regression test and isolated CI trigger for changes to tests. No production workflows changed; older workflow pins still require Phase 2 attention.

## Results

| Metric | Initial offline run | Retest |
|---|---:|---:|
| Active JavaScript syntax | 58/58 | 58/58 |
| Test files passing | 20/27 | 27/28 |
| Individual tests passing | 77/85 | 86/87 |
| Failures | 8 | 1 |
| Test files with retained old asset references | 10 | 2 |
| Older assets protected by automation references | 46 | 34 |
| Lexical cleanup candidates (not approved for removal) | 599 | 611 |

Two tests added: active asset resolver and direct mobile Packing Lists entry check. Retest executed with networking disabled, no production credentials, no skipped tests. Overall CI remains red due to one unresolved access requirement.

| Test file | Passed / total | Findings |
|---|---:|---|
| `tests/active-assets.test.cjs` | 1/1 | Passed |
| `tests/announcement-expiration.test.cjs` | 4/4 | Passed |
| `tests/attendance-confirmation.test.cjs` | 4/4 | Passed |
| `tests/event-documents.test.cjs` | 3/3 | Passed; retained historical reference: `docs/event-documents-v1.js` |
| `tests/event-information.test.cjs` | 9/9 | Passed; retained historical reference: `docs/event-documents-v1.js` |
| `tests/event-rsvp.test.cjs` | 7/7 | Passed |
| `tests/event-sources.test.cjs` | 5/5 | Passed |
| `tests/guided-leadership-reports.test.cjs` | 1/1 | Passed |
| `tests/managed-chat.test.cjs` | 3/3 | Passed |
| `tests/meal-event-schedule.test.cjs` | 5/5 | Passed |
| `tests/meeting-plan-google-preview.test.cjs` | 2/2 | Passed |
| `tests/meeting-plan-preview.test.cjs` | 3/3 | Passed |
| `tests/member-positions.test.cjs` | 3/3 | Passed |
| `tests/merit-badge-editions.test.cjs` | 3/3 | Passed |
| `tests/mobile-auth-storage.test.cjs` | 3/3 | Passed |
| `tests/mobile-button-colors.test.cjs` | 1/1 | Passed |
| `tests/mobile-communications.test.cjs` | 2/2 | Passed |
| `tests/mobile-install.test.cjs` | 1/1 | Passed |
| `tests/mobile-login-entry.test.cjs` | 1/1 | Passed |
| `tests/mobile-packing-navigation.test.cjs` | 1/2 | Mobile users retain a direct Packing Lists account-menu entry without needing a customized shortcut |
| `tests/mobile-photos.test.cjs` | 1/1 | Passed |
| `tests/mobile-quick-access.test.cjs` | 1/1 | Passed |
| `tests/personal-announcement-ticker.test.cjs` | 4/4 | Passed |
| `tests/resource-center.test.cjs` | 2/2 | Passed |
| `tests/rsvp-source-settings.test.cjs` | 1/1 | Passed |
| `tests/scoutbook-merit-progress.test.cjs` | 10/10 | Passed |
| `tests/trip-calendar.test.cjs` | 3/3 | Passed |
| `tests/unit-branding.test.cjs` | 2/2 | Passed |

## Outstanding functionality concern

The active app builds a Packing Lists navigation entry for desktop, and a permitted mobile dashboard shortcut can open Packing Lists. The former direct mobile account-menu entry is not present in the active app source. Because the mobile sidebar is hidden, users may depend on a customized shortcut or another indirect route. This is a source-level finding and failing regression check, not yet a signed-in browser observation. Restore direct authorized mobile access in a separate approved test-branch application change; test generic packing list navigation and existing custom shortcuts, roles and unsaved work, then review before production. Do not modify authentication or permissions to restore it.

Additional mobile review: the existing mobile stylesheet contains rules hiding Color Scheme and parts of Navigation Order in My Settings. Determine whether intentional mobile restrictions or regressions in the newer settings submenu during the browser parity review; no changes made here.

## Limits and next checkpoint

The test repairs are isolated, not merged. Full browser/device and backend fixture validation, actual performance metrics, weekly encrypted backup planning, workflow version cleanup and complete dependency validation remain pending. No asset deletion authorized. Production remains `b0a79bc40fa8e385bef009604300f1246ba601fe`.
