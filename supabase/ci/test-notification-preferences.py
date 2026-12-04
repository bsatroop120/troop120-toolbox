"""Isolated database checks; uses repository schema and fictional records only."""
import json
import subprocess
import time
from pathlib import Path
from migrations import ROOT, MANIFEST

name = "basecamp-notification-test"
ci = ROOT / "supabase/ci"
def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)
def sql(path):
    run(["docker", "exec", "-i", name, "psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-U", "postgres"], input=path.read_bytes())
try:
    run(["docker","run","-d","--rm","--name",name,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17"])
    for _ in range(60):
        if subprocess.run(["docker","exec",name,"pg_isready","-U","postgres"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode == 0:
            time.sleep(2)
            break
        time.sleep(1)
    else:
        raise RuntimeError("Isolated database not ready")
    sql(ci / "reference-auth.sql")
    for manifest in (MANIFEST, ci / "forward-manifest.json"):
        for row in json.loads(manifest.read_text()):
            sql(ROOT / row["path"])
    sql(ROOT / "supabase/tests/117b_notification_preferences.sql")
    print("PASS: isolated notification preferences")
finally:
    subprocess.run(["docker","rm","-f",name],check=False,stdout=subprocess.DEVNULL)
