"""Replay reviewed schema locally. Never connect to production or use secrets."""
import json
import time
from migrations import ROOT, MANIFEST, local_versions, fail
from audit_baseline import CI, CONTAINER, run_local, local_sql
from forward import FORWARD, blob_hash

def main():
    local,legacy=local_versions()
    rows=json.loads(FORWARD.read_text())
    versions=[row["version"] for row in rows]
    if versions!=sorted(set(versions)) or set(versions)!=local-legacy:
        fail("Unreviewed migration inventory.")
    for row in rows:
        if blob_hash(ROOT/row["path"])!=row["git_blob"]:
            fail("Migration hash mismatch: "+row["version"])
    try:
        result=run_local(["docker","run","-d","--rm","--name",CONTAINER,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"],timeout=240)
        if result.returncode: fail("Disposable database could not start.")
        for _ in range(60):
            if run_local(["docker","exec",CONTAINER,"pg_isready","-U","postgres"],timeout=5).returncode==0:
                time.sleep(2)
                break
            time.sleep(1)
        else:
            fail("Disposable database not ready.")
        local_sql((CI/"reference-auth.sql").read_text(),"reference auth")
        for row in json.loads(MANIFEST.read_text())+rows:
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],(ROOT/"supabase/tests/account_linking.sql").read_bytes())
        if result.returncode:
            for line in result.stderr.decode(errors="replace").splitlines():
                if line.startswith("ERROR:"): print("Disposable test:",line[:500])
            fail("Account linking regression failed.")
        local_sql((ROOT/"supabase/tests/20261224161437b_scoutbook_merit_badge_creation_guard.sql").read_text(),"Scoutbook merit badge creation guard")
        print("PASS: Scoutbook-only workbook creation and edition validation.")
        print("PASS: parent approved before Scout; both stored reports publish to roster-only Scout; parent can read official rank and badges and save notes; later verified Scout login retains UID and access; duplicate account and consent bypass blocked; patrol, position, leadership history, attendance, and Scoutbook matches preserved. All fictional data rolled back.",flush=True)
    finally:
        run_local(["docker","rm","-f",CONTAINER],timeout=30)

if __name__=="__main__":
    main()
