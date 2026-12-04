"""Rebuild historical SQL locally and compare live schema using read-only queries.
Never publish rows, DB connection strings, raw definitions or database errors.
"""
import json
from collections import Counter
import os
import subprocess
import time
from migrations import ROOT, MANIFEST, connection, query, local_versions, fail

CI = ROOT / "supabase/ci"
CONTAINER = "troop120-baseline-audit"
SEED_CHECK = """
select jsonb_build_object(
 'troop_seed',exists(select 1 from public.units where slug='troop-120'),
 'role_catalog',(select count(*) from public.roles where code in ('admin','leader','parent','scout'))=4,
 'settings_seed',exists(select 1 from public.settings s join public.units u on u.id=s.unit_id where u.slug='troop-120'),
 'album_category_backfill',not exists(select 1 from public.toolbox_albums a cross join lateral unnest(a.categories) t(name)
   where not exists(select 1 from public.toolbox_album_categories c where c.unit_id=a.unit_id and c.name=t.name))
)::text;
"""

def run_local(args, data=None, timeout=120):
    return subprocess.run(args, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          timeout=timeout, check=False)

def local_sql(sql, label, timeout=120):
    result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1",
                      "-U","postgres","-d","postgres"],sql.encode(),timeout)
    if result.returncode:
        # Only this disposable Docker instance is queried by local_sql.
        # The migration is repository-owned SQL with no hosted data or credentials.
        if label == "20261201009200" or (label.isdigit() and label >= "20261204011900"):
            for line in result.stderr.decode(errors="replace").splitlines():
                if line.startswith("ERROR:"): print("Disposable reference migration:",line[:400],flush=True)
        fail("Reference replay/query failed at "+label+". No hosted changes made.")
    return result.stdout.decode().strip()

def main():
    _, env = connection()
    local, baseline = local_versions()
    # Audit the pinned historical files, not future migrations.
    if not baseline.issubset(local):
        fail("Pinned historical baseline is incomplete.")
    print("New migrations excluded from historical replay:",len(local-baseline),flush=True)
    major = query("select current_setting('server_version_num')::int / 10000;",env)
    if major not in ("15","16","17","18"):
        fail("Unexpected hosted PostgreSQL major version.")
    print("Hosted PostgreSQL major version:",major,flush=True)
    image="postgres:"+major
    # No production connection credentials are passed to Docker.
    try:
        p=run_local(["docker","run","-d","--rm","--name",CONTAINER,
                     "-e","POSTGRES_HOST_AUTH_METHOD=trust",image],timeout=240)
        if p.returncode:
            fail("Could not start disposable PostgreSQL.")
        for _ in range(60):
            if run_local(["docker","exec",CONTAINER,"pg_isready","-U","postgres"],timeout=5).returncode==0:
                # Wait for final server (not temporary initialization server).
                time.sleep(2)
                break
            time.sleep(1)
        else:
            fail("Disposable PostgreSQL did not become ready.")
        local_sql((CI/"reference-auth.sql").read_text(),"auth compatibility setup")
        rows=json.loads(MANIFEST.read_text())
        for row in rows:
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        print(f"All {len(rows)} historical migrations replayed in disposable PostgreSQL.",flush=True)
        catalog=(CI/"catalog-audit.sql").read_text()
        prefix="set search_path=public,pg_catalog;\n"
        expected=json.loads(local_sql(prefix+catalog,"reference catalog"))
        # query() uses default_transaction_read_only and no data writes.
        actual=json.loads(query(prefix+catalog,env))
        missing=sorted(set(expected)-set(actual))
        differing=sorted(k for k in expected.keys() & actual.keys() if expected[k]!=actual[k])
        extra=set(actual)-set(expected)
        # Report only names originating from the public repository, never live
        # definitions, arbitrary unexpected live identifiers or private rows.
        print("Expected application objects:",len(expected))
        print("Missing objects:",len(missing))
        for k in missing: print("MISSING",k)
        print("Different definitions/permissions:",len(differing))
        categories=Counter()
        for k in differing:
            left,right=expected[k],actual[k]
            if isinstance(left,dict) and isinstance(right,dict):
                fields=sorted(f for f in left.keys() | right.keys() if left.get(f)!=right.get(f))
                # Exact comparison still blocks reconciliation even if only formatting differs.
                if "body" in fields and isinstance(left["body"],str) and isinstance(right["body"],str):
                    if left["body"].replace("\r\n","\n").strip()==right["body"].replace("\r\n","\n").strip():
                        fields.append("body_matches_after_line_ending_and_outer_whitespace_normalization")
                if "execute_privileges" in fields:
                    fields.extend("execute_"+role+"_expected_"+str(left["execute_privileges"].get(role))+"_actual_"+str(right["execute_privileges"].get(role)) for role in ("anon","authenticated") if left["execute_privileges"].get(role)!=right["execute_privileges"].get(role))
                categories.update(fields)
                print("DIFFERENT",k,"fields:",",".join(fields))
            else:
                categories.update([k.split(":",1)[0]])
                print("DIFFERENT",k)
        print("Difference categories:",json.dumps(dict(categories),sort_keys=True))
        print("Additional hosted objects (review separately):",len(extra))
        print("Additional object kinds:",json.dumps(dict(Counter(k.split(":",1)[0] for k in extra)),sort_keys=True))
        print("Historical feature checks:",query("""
          select json_build_object(
            'leadership_preview_table',to_regclass('public.toolbox_test_leadership_reports') is not null,
            'calendar_original_save',to_regprocedure('public.save_toolbox_troop_calendar_snapshot(uuid,uuid,text,text,jsonb,timestamptz)') is not null,
            'calendar_configurable_save',to_regprocedure('public.save_toolbox_troop_calendar_snapshot(uuid,uuid,text,text,jsonb,timestamptz,timestamptz)') is not null,
            'calendar_source_constraint_configurable',exists(select 1 from pg_constraint where conrelid=to_regclass('public.toolbox_troop_calendar') and conname='toolbox_troop_calendar_source_url_check' and position('[A-Za-z0-9_-]{10,200}' in pg_get_constraintdef(oid))>0)
          )::text;
        """,env))
        seeds=json.loads(query(SEED_CHECK,env))
        print("Seed/backfill checks:",json.dumps(seeds,sort_keys=True))
        if missing or differing or extra or not all(seeds.values()):
            fail("Historical schema requires review before migration history can be repaired.")
        print("PASS: historical schema and checked seed/backfill invariants match.")
        print("This is not proof of every historical data change; review data migrations before repair.")
    finally:
        run_local(["docker","rm","-f",CONTAINER],timeout=30)

if __name__=="__main__":
    main()
