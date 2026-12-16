# Administration design foundation — Batch 1

The shared Administration density tokens live in `docs/admin-navigation-v2.css`,
loaded before `docs/administration-workspace-v1.css` by `docs/index.html`.
Use these tokens when extending existing Administration components instead of
adding a new compact/phone override for each workflow.

| Component | Desktop minimum | Narrow screen or coarse pointer minimum |
| --- | --- | --- |
| Standard action, Save/Cancel, toolbar | 32 px | 44 px |
| Inline visibility action (compact exception) | 26 px | 44 px |
| Tabs and navigation picker | 34 px | 44 px |
| Module row and text field | 36 px | 44 px |
| Legacy sidebar row | 40 px | 44 px |
| Back action | 36 px | 44 px |

These are minimum heights, not fixed heights. Allow longer labels to wrap.
Preserve native 18 px checkbox controls and enlarge the containing label's
hit area. Reuse the existing drag/reorder controls and accessible names.
Use `--bc-admin-icon-size`, `--bc-admin-action-padding`,
`--bc-admin-action-gap`, `--bc-admin-action-radius`, and
`--bc-admin-toolbar-gap` for ordinary shared controls. Keep scrollable tab
navigation on one row, keyboard focus visible and existing primary, secondary,
destructive, selected and disabled states intact.

Continue to use the application's `--theme-*` and `--night-*` values through
its existing `--admin-*` surfaces. Do not hard-code a unit name or impose the
personal card-button palette on functional controls. Preserve the existing
back destinations and dialog semantics; use their existing components. Keep
status/alert roles and their text, including error messages, and use a readable,
wrapping status treatment. Keep the Admin-only sibling header, toolbar and back
rules gated on a visible Administration workspace so member pages retain their
own appearance. Feature-specific layouts and dialog workflows remain unchanged
unless separately approved.

## Regression coverage

`tests/administration-design-browser.cjs` loads the exact active styles from the
application entry point. It exercises compact desktop controls, 390/320 px
phones and a wide coarse-pointer viewport, including nine theme palettes,
eleven personal card palettes and both appearance modes. It verifies selection
contrast, minimum heights, native checkbox sizing, visible focus, dialog fit,
left-aligned back navigation and scoped styling. The existing
`tests/admin-navigation-browser.cjs` calls it before the existing full workspace
browser scenario, so the existing guarded CI pipeline exercises both.

No application JavaScript, permissions, migrations, deployment settings or
runtime dependencies change in Batch 1. Broader feature-level redesigns and
live authenticated production verification are intentionally separate from this
presentation foundation.
