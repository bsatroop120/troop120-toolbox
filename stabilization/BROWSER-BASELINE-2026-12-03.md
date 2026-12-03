# Fictional browser performance baseline — 2026-12-03

Source: [GitHub Actions run 47210525983](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47210525983), commit `8a45eebf3dd5e7347059fac72dfa000ca3188dc4`. Measures the first mobile-correction candidate, not a live production browser or the pristine production revision. Preserve this reference when comparing future performance changes; capture production-pinned source under equivalent conditions separately if needed.

## Method

- GitHub-hosted Linux runner, installed Chrome and pinned playwright-core 1.56.1, real application HTML and JS/CSS; fictional parent identity and local simulated SDK.
- Browser and fixture HTTP server in a separate network namespace with only loopback enabled. Browser additionally blocks non-local HTTP(S) requests; response CSP limits destinations. No production accounts, database, real auth flow, external integrations, secrets or youth data accessed. This is not a live Supabase or RLS verification.
- Desktop viewport 1440 x 900; mobile viewport 390 x 844 with mobile flag/touch emulation. Five fresh contexts and five same-context reloads per device (20 trials). Playwright route interception disables HTTP cache; reload results are not evidence of HTTP-cache hits.
- Dashboard usable = page visible with fictional announcement and at least one Quick Access tile. Not time to every card or production authentication. Resource counts are performance entries plus document, including any failed entries; transferSize includes browser-reported transfer overhead and the fixture SDK instead of the real hosted SDK. Fixture calls are simulated operations, not measured network requests. All timings are local; no internet or database latency. Five trials suffice for initial medians/ranges, not p95 claims.
- Initial overall browser suite failed at a genuine Sign out pointer interception, after all 20 timing trials completed and prior mobile route/setting assertions passed. Do not report the whole run as green.

## Initial results

| Profile | Context | Trials | Median usable (ms) | Min–max (ms) | Resource entries + document | Transfer bytes | Simulated API calls at sample |
|---|---|---:|---:|---:|---:|---:|---:|
| desktop | fresh-context | 5 | 399 | 368–926 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 5 | 261 | 246–296 | 117 | 1824113 | 32 |
| mobile | fresh-context | 5 | 379 | 360–384 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 5 | 239 | 237–249 | 117 | 1824113 | 31 |

### Raw trials

| Device | Context | Usable (ms) | Load event (ms) | Entries + document | Bytes | Fixture calls |
|---|---|---:|---:|---:|---:|---:|
| desktop | fresh-context | 926 | 810 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 296 | 252 | 117 | 1824113 | 32 |
| desktop | fresh-context | 399 | 363 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 261 | 233 | 117 | 1824113 | 32 |
| desktop | fresh-context | 402 | 364 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 251 | 219 | 117 | 1824113 | 32 |
| desktop | fresh-context | 378 | 339 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 246 | 214 | 117 | 1824113 | 32 |
| desktop | fresh-context | 368 | 314 | 117 | 1824113 | 32 |
| desktop | same-context-reload | 265 | 235 | 117 | 1824113 | 32 |
| mobile | fresh-context | 381 | 344 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 249 | 221 | 117 | 1824113 | 31 |
| mobile | fresh-context | 384 | 342 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 247 | 218 | 117 | 1824113 | 31 |
| mobile | fresh-context | 377 | 340 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 237 | 211 | 117 | 1824113 | 31 |
| mobile | fresh-context | 379 | 341 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 239 | 210 | 117 | 1824113 | 31 |
| mobile | fresh-context | 360 | 324 | 117 | 1824113 | 31 |
| mobile | same-context-reload | 238 | 210 | 117 | 1824113 | 31 |

## Browser-discovered defect and candidate repair

The mobile sticky site header has its own stacking context (z-index 20). Its account menu's z-index 30 cannot escape that context, and the fixed bottom nav at z-index 25 intercepted the actual Sign out click. The retry adds a conditional header z-index 30 while the account menu is open, limits scrollable menu height above the bottom nav (including safe-area inset), and contains overscroll. No authentication, permissions, session or database changes. Added a static stacking regression check and real non-forced sign-out clicks on 390x844, 360x640 and 844x390 viewports.

Candidate repair commit `0d02d83639f3a25395995ebc9fd09cba1aab0bb9`. [Offline regression run 47211531801](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531801) and [browser retry 47211531202](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531202) started; see later checkpoint for results. No production release authorized yet.

## Performance work still pending

- Compare against a fixed baseline with identical browser fixture/device/network setup; collect production-realistic latency separately with approved test-only backend and/or authorized read-only real-device measurements.
- Reduce the initial 117 resource entries and approximately 1.82 MB local transfer by on-demand loading and incremental caching; avoid using static repository disk size as a speed metric.
- Measure individual page transitions, event details, routine saves, idle polling, slow/failing integration handling, and real authenticated request timing. Expand fixture role/module coverage. Browser simulation cannot establish live permissions, real authentication, backup recoverability or entire-app correctness.

## Successful validation of the repaired candidate

[Run 47211531202](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531202) passed. Parent menu navigation, all five My Settings panes, local fixture settings saves, Sign out, Scout and pending-account restrictions and desktop parent navigation checks passed. Both compact and landscape menu geometry checks passed with actual pointer clicks. No unexpected external requests and no unhandled page errors. [Offline run 47211531801](https://github.com/bsatroop120/troop120-toolbox/actions/runs/47211531801): 89/89 tests passed and 58/58 active script syntax checks passed. No skipped checks.

| Viewport | Menu bottom (px) | Bottom nav top (px) | Sign out clickable |
|---|---:|---:|---|
| 360 x 640 | 551.5 | 574 | Yes |
| 844 x 390 | 309 | 324 | Yes |

Repeat local timings, same method (do not infer optimization from ordinary run variation):

| Device | Context | Median usable (ms) | Range (ms) | Resource entries + document | Transfer bytes |
|---|---|---:|---:|---:|---:|
| desktop | fresh-context | 369 | 331–923 | 117 | 1824568 |
| desktop | same-context-reload | 217 | 204–230 | 117 | 1824568 |
| mobile | fresh-context | 330 | 323–337 | 117 | 1824568 |
| mobile | same-context-reload | 206 | 203–210 | 117 | 1824568 |

**Release status:** validated candidate on stabilization only. Production unchanged at `b0a79bc40fa8e385bef009604300f1246ba601fe`. Await explicit owner approval. This is fictional local browser validation, not actual live account, RLS or internet performance testing.
