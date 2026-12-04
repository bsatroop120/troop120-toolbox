"""Replay repository-owned schema and annual tests in disposable PostgreSQL only."""
import json
import time
from migrations import ROOT, MANIFEST, local_versions, fail
from audit_baseline import CI, CONTAINER, run_local, local_sql
from forward import blob_hash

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
        for row in json.loads(MANIFEST.read_text())+registered:
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        for row in registered:
            if row["version"] >= "20261204011900":
                result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],(ROOT/row["test"]).read_bytes())
                if result.returncode:
                    print(result.stderr.decode(errors="replace")[-3000:])
                    fail("Annual calendar regression failed: "+row["version"])
                print("PASS: "+row["version"],flush=True)
    finally:
        run_local(["docker","rm","-f",CONTAINER])

if __name__=="__main__":
    main()
