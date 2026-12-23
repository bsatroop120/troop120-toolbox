"""Forward-only migration lane for an existing manually migrated database.
Historical SQL is a pinned reference, NOT pending deployment and NOT falsely
marked applied. Only explicitly registered post-baseline files reach db push.
Public CI logs contain no credentials, live definitions, or personal records.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from migrations import ROOT, MANIFEST, connection, query, local_versions, fail
from audit_baseline import CI, CONTAINER, run_local, local_sql

FORWARD = CI / "forward-manifest.json"
CATALOG = "set search_path=public,pg_catalog;\n" + (CI/"catalog-audit.sql").read_text()

def blob_hash(path):
    data=path.read_bytes()
    return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()

def history(env):
    exists=query("select to_regclass('supabase_migrations.schema_migrations') is not null;",env)
    if exists=="f": return set()
    if exists!="t": fail("Unexpected migration history state.")
    return set(query("select version from supabase_migrations.schema_migrations order by version;",env).splitlines())

def keys_for(data,prefixes):
    return {k for k in data if any(k==p or (p.endswith((".", "(", "_")) and k.startswith(p)) for p in prefixes)}

# Restricted formatting-only comparison for existing plain SQL/PLpgSQL bodies.
# String/quoted identifier content is preserved. Unrecognized/dollar-quoted
# syntax fails closed rather than guessing semantic equivalence.
# Recognize PL/pgSQL %ROWTYPE, array brackets and PostgreSQL JSON/regex operators as exact tokens.
TOKEN=re.compile(r"""'(?:''|[^'])*'|"(?: "" | [^"] )*"|--[^\r\n]*|/\*[\s\S]*?\*/|%[Rr][Oo][Ww][Tt][Yy][Pp][Ee]\b|[a-zA-Z_][a-zA-Z0-9_$]*|[0-9]+(?:\.[0-9]+)?|::|<>|!=|<=|>=|:=|\|\||\#>>|\#>|->>|->|\?&|\?\||!~\*|!~|~\*|~|\?|[\[\](),.;=*<>+\-/]|\s+""",re.X)
def tokens(body):
    pos=0; out=[]
    for m in TOKEN.finditer(body):
        if m.start()!=pos: return None
        v=m.group();pos=m.end()
        if v.isspace() or v.startswith(("--","/*")): continue
        out.append(v if v.startswith(("'","\"")) else v.lower())
    return out if pos==len(body) else None

def equivalent(left,right):
    if left==right: return True
    if not isinstance(left,dict) or not isinstance(right,dict): return False
    if not {"body","definition"}.issubset(left) or set(left)!=set(right): return False
    if any(left[k]!=right[k] for k in left if k not in ("body","definition")): return False
    # Definition wrapper, including signature and function options, must match.
    if left["body"] not in left["definition"] or right["body"] not in right["definition"]: return False
    if left["definition"].replace(left["body"],"<body>",1)!=right["definition"].replace(right["body"],"<body>",1): return False
    a,b=tokens(left["body"]),tokens(right["body"])
    return a is not None and b is not None and a==b

def compare(expected,actual,prefixes,label):
    ks=keys_for(expected,prefixes)
    if not ks: fail("Empty verification scope: "+label)
    bad=sorted(k for k in ks if k not in actual or not equivalent(expected[k],actual[k]))
    extra=keys_for(actual,prefixes)-ks
    for k in bad: print("Dependency or postcondition differs:",k)
    if extra: print("Unexpected objects in verification scope:",len(extra))
    if bad or extra: fail(label+" did not match the reviewed schema. No further migration applied.")
    print(label+": "+str(len(ks))+" matching objects.",flush=True)

def remaining_scope(before,retired,scope):
    # Only skip an historical scope if an explicit verified removal retired it.
    return [p for p in scope if p not in retired and (keys_for(before,[p]) or not keys_for(dict.fromkeys(retired),[p]))]

def check_pending_prerequisites(before,projected,row):
    # The projected catalog starts as the real hosted catalog. Only a verified
    # earlier migration may add or replace a dependency in the projection.
    compare(before,projected,row["requires"],"Projected hosted prerequisites for "+row["version"])
    if keys_for(projected,row["creates"]) or keys_for(before,row["creates"]):
        fail("Unrecorded target objects already exist for "+row["version"])

def advance_projected_catalog(before,after,projected,row):
    alters=row.get("alters",[])
    for k in alters:
        if k not in before or k not in after or equivalent(before[k],after[k]):
            fail("Expected explicit alteration not found: "+k)
    created=keys_for(after,row["creates"])
    drops=set(row.get("drops",[]))
    if any(k not in before or k in after for k in drops):
        fail("Declared removal was not present before and absent after: "+row["version"])
    affected=created|set(alters)|drops
    changed={k for k in set(before)|set(after) if before.get(k)!=after.get(k)}
    # A projection must not silently absorb unreviewed objects or removals.
    if not affected or changed!=affected or any(k not in after for k in changed-drops):
        unexpected=sorted(changed-affected)
        missing=sorted(affected-changed)
        for k in unexpected: print("Undeclared schema change:",k)
        for k in missing: print("Declared schema change missing:",k)
        fail("Unexpected reference schema change in "+row["version"])
    result=dict(projected)
    for k in drops:
        result.pop(k,None)
    for k in affected-drops:
        result[k]=after[k]
    return result

def cli(args,cwd):
    try:
        proc=subprocess.run(["supabase",*args],cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                            timeout=240,check=False)
    except (OSError,subprocess.TimeoutExpired):
        fail("Supabase CLI did not complete; inspect recorded versions before retry.")
    if proc.returncode:
        # Avoid printing connection URIs or database error text to public logs.
        fail("Supabase CLI failed in "+("initialization" if args[0]=="init" else "dry run" if "--dry-run" in args else "deployment")+". Check recorded history before retry.")
    return proc

def verify_packing_cron(env):
    active=query("select count(*)=1 from cron.job where jobname='basecamp-event-packing-expiry' and active and schedule='* * * * *' and database=current_database() and username='postgres' and command like 'select toolbox_private.purge_expired_resource_event_packing();%';",env)
    if active!="t": fail("Event packing cleanup job is missing or inactive.")
    print("PASS: hosted event packing expiration job is active.",flush=True)

def verify_trip_details_cron(env):
    active=query("select count(*)=1 from cron.job where jobname='basecamp-trip-details-archive' and active and schedule='* * * * *' and database=current_database() and username='postgres' and command like 'select toolbox_private.archive_trip_details();%';",env)
    if active!="t": fail("Trip Details archive job is missing or inactive.")
    print("PASS: hosted Trip Details archive job is active.",flush=True)

def main(preflight=False):
    url,env=connection()
    local,legacy=local_versions()
    registered=json.loads(FORWARD.read_text())
    versions=[r["version"] for r in registered]
    if versions!=sorted(set(versions)) or set(versions)!=local-legacy:
        fail("Each post-baseline migration must have exactly one reviewed manifest entry.")
    for row in registered:
        p=ROOT/row["path"]
        if (p.parent!=ROOT/"supabase/migrations" or not p.name.startswith(row["version"]+"_")
                or blob_hash(p)!=row["git_blob"] or not row["requires"] or not (row["creates"] or row.get("alters"))
                or not (ROOT/row["test"]).is_file()):
            fail("Unreviewed or changed forward migration: "+row["version"])
        alters=row.get("alters",[])
        if not isinstance(alters,list) or len(set(alters))!=len(alters) or any(not isinstance(k,str) or k not in row["requires"] or k.endswith((".", "(", "_")) for k in alters):
            fail("Altered objects must be named exactly and checked as prerequisites: "+row["version"])
        drops=row.get("drops",[])
        if not isinstance(drops,list) or len(set(drops))!=len(drops) or any(not isinstance(k,str) or k not in row["requires"] or k.endswith((".","(","_")) or k in alters for k in drops):
            fail("Removed objects must be named exactly and checked as prerequisites: "+row["version"])
    remote=history(env)
    if remote-set(versions) or remote!=set(versions[:len(remote)]):
        fail("Unexpected migration ledger; no old migrations will be replayed or marked applied.")
    pending=[r for r in registered if r["version"] not in remote]
    print("Legacy SQL files preserved, not replayed on hosted database:",len(legacy))
    print("Forward migrations already recorded:",len(remote))
    print("Forward migrations pending:",", ".join(r["version"] for r in pending) or "none",flush=True)
    packing_version="20261211160504"
    packing_registered=packing_version in versions
    packing_pending=any(row["version"]==packing_version for row in pending)
    if packing_registered:
        cron_ready=query("select exists(select 1 from pg_available_extensions where name='pg_cron') and current_setting('cron.database_name',true)=current_database() and current_user='postgres';",env)
        if cron_ready!="t": fail("Event packing requires the existing hosted pg_cron worker. No migration applied.")
        if not packing_pending: verify_packing_cron(env)
    trip_archive_version="20261215042000"
    if trip_archive_version in remote: verify_trip_details_cron(env)
    if not pending and not preflight: return
    major=query("select current_setting('server_version_num')::int / 10000;",env)
    if major not in ("15","16","17","18"): fail("Unsupported PostgreSQL version.")
    try:
        p=run_local(["docker","run","-d","--rm","--name",CONTAINER,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:"+major],timeout=240)
        if p.returncode: fail("Could not start reference PostgreSQL.")
        for _ in range(60):
            if run_local(["docker","exec",CONTAINER,"pg_isready","-h","127.0.0.1","-U","postgres"],timeout=5).returncode==0:
                time.sleep(2);break
            time.sleep(1)
        else: fail("Reference database not ready.")
        local_sql((CI/"reference-auth.sql").read_text(),"reference auth")
        for row in json.loads(MANIFEST.read_text()):
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        # Reconstruct the reviewed forward history locally.
        for row in registered:
            if row["version"] not in remote: break
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        before=json.loads(local_sql(CATALOG,"reference dependencies"))
        actual=json.loads(query(CATALOG,env))
        projected=dict(actual)
        if preflight:
            retired={k for row in registered if row["version"] in remote for k in row.get("drops",[])}
            if retired.intersection(actual): fail("Previously removed objects have reappeared.")
            for row in registered:
                if row["version"] in remote and row["version"] >= "20261204011900":
                    scope=row["creates"]+row.get("alters",[])
                    remaining=remaining_scope(before,retired,scope)
                    if remaining: compare(before,actual,remaining,"Recorded annual calendar postconditions "+row["version"])
        # Verify ALL pending work in the reference DB first. Later migrations
        # can depend on earlier verified changes without treating them as
        # already deployed. Unchanged objects still come from the real host.
        for row in pending:
            check_pending_prerequisites(before,projected,row)
            old_catalog=before
            local_sql((ROOT/row["path"]).read_text(),row["version"])
            # This is the isolated reference database with fictional fixtures.
            # Print only its error headline, never production CLI output.
            result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt",
                              "-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],
                             (ROOT/row["test"]).read_bytes())
            if result.returncode:
                for line in result.stderr.decode(errors="replace").splitlines():
                    if line.startswith("ERROR:"): print("Disposable test:",line[:500])
                fail("Disposable regression test failed for "+row["version"]+". No hosted changes made.")
            print("PASS: disposable regression test "+row["version"],flush=True)
            before=json.loads(local_sql(CATALOG,"reference postconditions"))
            projected=advance_projected_catalog(old_catalog,before,projected,row)
        expected_after=before
        if preflight:
            if history(env)!=remote or json.loads(query(CATALOG,env))!=actual:
                fail("Hosted history or schema changed during read-only preflight.")
            print("SUCCESS: read-only hosted preflight; no migration applied and no CLI deployment invoked.",flush=True)
            return
        # A fresh temporary CLI project contains ONLY reviewed forward files,
        # not the 42 historical scripts, seed files, roles, or vault settings.
        # Supabase itself records successful forward versions in its ledger.
        with tempfile.TemporaryDirectory(prefix="toolbox-forward-") as work:
            cli(["init"],work)
            dest=Path(work)/"supabase/migrations"
            dest.mkdir(parents=True,exist_ok=True)
            for row in registered:
                source=ROOT/row["path"]
                shutil.copyfile(source,dest/source.name)
            if history(env)!=remote or json.loads(query(CATALOG,env))!=actual:
                fail("Hosted migration history or schema changed during preflight. No hosted changes made.")
            args=["db","push","--remote="+url,"--skip-vault","--yes"]
            cli(args+["--dry-run"],work)
            if history(env)!=remote or json.loads(query(CATALOG,env))!=actual:
                fail("Hosted migration history or schema changed after dry run. No hosted changes made.")
            print("Forward-only dry run passed. Applying reviewed files.",flush=True)
            cli(args,work)
        if history(env)!=set(versions):
            fail("Hosted migration ledger did not confirm expected forward versions.")
        actual=json.loads(query(CATALOG,env))
        for row in pending:
            compare(expected_after,actual,row["creates"]+row.get("alters",[]),"Hosted postconditions for "+row["version"])
            if set(row.get("drops",[])).intersection(actual): fail("Declared removal was not confirmed: "+row["version"])
        if packing_registered: verify_packing_cron(env)
        if trip_archive_version in versions: verify_trip_details_cron(env)
        if any(row["version"]=="20261129004100" for row in pending):
            protected=query("select toolbox_private.permanent_administrator_ready(id) from public.units where slug='troop-120';",env)
            if protected=="t":
                print("Permanent administrator protection: verified active and linked.",flush=True)
            else:
                print("Permanent administrator protection: not ready; administrator removal remains disabled.",flush=True)
        print("SUCCESS: forward migrations applied, recorded and verified.",flush=True)
    finally:
        run_local(["docker","rm","-f",CONTAINER],timeout=30)

if __name__=="__main__":
    if sys.argv[1:] not in ([],["--preflight"]):
        fail("Use no arguments for apply, or --preflight for read-only verification.")
    main(preflight=sys.argv[1:]==["--preflight"])
