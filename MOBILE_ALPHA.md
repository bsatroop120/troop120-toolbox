# Basecamp mobile alpha

This branch adds a phone-specific presentation to the existing GitHub Pages entrypoint. At up to 760 CSS pixels, authorized members get a bottom navigation and compact dashboard; larger screens retain the desktop layout. The same HTML entrypoint, authentication callbacks, Supabase client, RLS, existing navigation guards, and feature modules are used. No separate build or database deployment is required for this shell.

The PWA is online-only: no application or user data is cached by the service worker. Browser installation and sign-in must be tested on real Android and iOS devices before merge. The install location is the existing GitHub Pages root after merge. Admin and delegated tools continue to rely on existing authorization, not CSS visibility.

Remaining alpha work: add account-scoped personal packing-list checkmarks with online persistence; test small-screen content overflow and interactions (including roster, meal, attendance, advancement, quartermaster and administrator screens); verify shared shortcuts and parent accounts; run browser and device tests; confirm installation and Google/email sign-in in standalone mode. Do not merge until these checks pass. Desktop-only shortcut filtering affects mobile display only; stored preferences are unchanged.
