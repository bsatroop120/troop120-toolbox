"""Main-only Pages publication gate. Never write to Supabase or log row data."""
import json
import time
from migrations import ROOT, connection, query, fail

def main():
    version = "20261211160504"
    manifest = json.loads((ROOT / "supabase/ci/forward-manifest.json").read_text())
    if not any(row["version"] == version for row in manifest):
        return
    _, env = connection()
    deadline = time.monotonic() + 900
    while time.monotonic() < deadline:
        recorded = query("select exists(select 1 from supabase_migrations.schema_migrations where version='20261211160504');", env)
        if recorded == "t":
            active = query("select count(*)=1 from cron.job where jobname='basecamp-event-packing-expiry' and active and schedule='* * * * *' and database=current_database() and username='postgres' and command like 'select toolbox_private.purge_expired_resource_event_packing();%';", env)
            if active != "t":
                fail("Resource migration recorded but expiration job is missing or inactive. Pages not published.")
            tick = query("select exists(select 1 from cron.job_run_details d join cron.job j using(jobid) where j.jobname='basecamp-event-packing-expiry' and d.status='succeeded' and d.end_time>now()-interval '10 minutes');", env)
            if tick == "t":
                print("PASS: resource migration recorded and scheduled expiration verified. Pages may publish.", flush=True)
                return
        print("Waiting for the database release and a successful expiration job.", flush=True)
        time.sleep(15)
    fail("Resource database release not verified. Pages not published.")

if __name__ == "__main__":
    main()
