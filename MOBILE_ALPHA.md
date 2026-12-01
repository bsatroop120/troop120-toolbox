# Basecamp mobile alpha preview

Use the existing Pages root with `?mobile=1`. This explicitly enables the mobile interface, and a session flag keeps it through the existing OAuth callback. `?mobile=0` returns to the normal desktop interface. Other browser sessions retain the original desktop layout. The manifest is loaded only in preview mode. No service worker is registered and no user data is cached for offline access.

Both views use the same application HTML and existing authorization, Supabase client, RLS, feature modules, dashboard data, patrol access and advancement workbooks. The preview's bottom navigation exposes Home, My Patrol, Advancement, Leadership and Packing. The cog uses the existing permission-filtered account menu. Admin tools are not granted by the mobile shell. Mobile Quick Access has four independent defaults in order: Attendance, Leadership Reports, PLC Minutes and Chuck Box Packing List. Existing permissions are respected. Personal mobile choices are saved per troop/account on the device; desktop preferences retain their six-shortcut limit and account sync.

Personal packing checks are private to each authenticated account, use hashed list item identities, and require migration 087. No official advancement, shared troop list or patrol inventory is modified. Save errors roll back the checkbox display; simultaneous edits to the same personal list on separate devices are last-write-wins. Use the existing list Refresh button to load current progress.

Before general rollout, test actual Android and iOS sign-in, home-screen launch, parent-linked Scouts, Scout and delegated leadership roles, admin access, packing persistence and layout at small widths. This is opt-in alpha, not a general-release claim.
