# Retire legacy troop emblem database API — pending migration generation

The current frontend no longer calls the two legacy logo functions. The candidate revokes execution for all API roles; it does not remove historic audit records or delete a previously uploaded image. The private table remains inaccessible to API roles. Troop-number RPCs, BASE C.A.M.P. assets and patrol patches are unaffected.

Before deployment, create a new migration with the pinned Supabase CLI (`supabase migration new retire_legacy_troop_logo`), copy the contents of `retire-troop-logo.sql` into that generated file, and register its actual Git blob SHA and generated version in `supabase/ci/forward-manifest.json`. Copy the fixture-only regression test to `supabase/tests/197b_retired_troop_logo.sql` and reference it from the manifest. The manifest requires exact function keys:
- `function:public.get_toolbox_troop_logo()`
- `function:public.save_toolbox_troop_logo(p_unit_id uuid, p_expected_version integer, p_logo_png text)`

List both in `requires` and `alters`; leave `creates` empty. Use the reviewed forward-only pipeline, never apply the candidate directly. Verify execution privileges after deployment and verify the public troop-name read still works. Preserve historical migrations and tests.

The CLI and a disposable PostgreSQL runtime were unavailable in the editing session. This candidate is intentionally outside the migrations directory until the CLI-generated migration and manifest are ready.
