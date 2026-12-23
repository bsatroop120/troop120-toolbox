"""Replay repository-owned schema and annual tests in disposable PostgreSQL only."""
import json
import time
from migrations import ROOT, MANIFEST, local_versions, fail
from audit_baseline import CI, CONTAINER, run_local, local_sql
from forward import blob_hash, CATALOG, check_pending_prerequisites, advance_projected_catalog, compare, remaining_scope

def main():
    local, legacy = local_versions()
    registered = json.loads((CI / "forward-manifest.json").read_text())
    if set(r["version"] for r in registered) != local-legacy:
        fail("Forward manifest mismatch.")
    for row in registered:
        if blob_hash(ROOT / row["path"]) != row["git_blob"]:
            fail("Forward migration hash mismatch: "+row["version"])
    try:
        if run_local(["docker","run","-d","--rm","--name",CONTAINER,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"],timeout=240).returncode:
            fail("Could not start disposable PostgreSQL.")
        for _ in range(60):
            if run_local(["docker","exec",CONTAINER,"pg_isready","-U","postgres"],timeout=5).returncode==0:
                time.sleep(2)
                break
            time.sleep(1)
        else:
            fail("Disposable PostgreSQL not ready.")
        local_sql((CI/"reference-auth.sql").read_text(),"reference auth")
        for row in json.loads(MANIFEST.read_text())+[r for r in registered if r["version"]<"20261204011900"]:
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        # Exercise the same preflight and exact manifest-delta checks used for
        # hosted deployment, starting from an isolated pre-calendar schema.
        before=json.loads(local_sql(CATALOG,"reference baseline"))
        projected=dict(before)
        pending=[r for r in registered if r["version"]>="20261204011900"]
        for row in pending:
            check_pending_prerequisites(before,projected,row)
            local_sql((ROOT/row["path"]).read_text(),row["version"])
            result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],(ROOT/row["test"]).read_bytes())
            if result.returncode:
                print(result.stderr.decode(errors="replace")[-3000:])
                fail("Annual calendar regression failed: "+row["version"])
            after=json.loads(local_sql(CATALOG,"reference postconditions"))
            projected=advance_projected_catalog(before,after,projected,row)
            before=after
            print("PASS: "+row["version"],flush=True)
        retired={k for row in pending for k in row.get("drops",[])}
        if retired.intersection(before) or retired.intersection(projected): fail("Retired objects still present.")
        for row in pending:
            scope=remaining_scope(before,retired,row["creates"]+row.get("alters",[]))
            if scope: compare(before,projected,scope,"Projected final postconditions "+row["version"])
        if before!=projected:
            fail("Final projected schema differs from the disposable reference.")
        # Run every annual regression again on the final combined schema to
        # catch later migrations that invalidate an earlier feature.
        for row in pending:
            # A retired feature was tested at its migration step; its absence is
            # explicitly checked by the retirement regression on the final schema.
            if not remaining_scope(before,retired,row["creates"]+row.get("alters",[])) and not row.get("drops"):
                print("Historical feature intentionally retired: "+row["version"],flush=True)
                continue
            result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],(ROOT/row["test"]).read_bytes())
            if result.returncode:
                print(result.stderr.decode(errors="replace")[-3000:])
                fail("Final combined annual calendar regression failed: "+row["version"])
        print("PASS: full migration chain preflight and final combined regression",flush=True)
    finally:
        run_local(["docker","rm","-f",CONTAINER])

if __name__=="__main__":
    main()
