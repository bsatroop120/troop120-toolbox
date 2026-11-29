"""Guarded Supabase migration deployment. Public logs contain no credentials or row data."""
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qsl, urlencode, urlunsplit

ROOT = Path(__file__).resolve().parents[2]
PROJECT_REF = "vionsmadqxigjmygqtoe"
MANIFEST = ROOT / "supabase/ci/manual-baseline.json"

def fail(message):
    print("ERROR: " + message, file=sys.stderr)
    raise SystemExit(1)

def connection():
    raw = os.environ.get("SUPABASE_DB_URL", "")
    if not raw:
        fail("Configure SUPABASE_DB_URL as a GitHub Actions secret.")
    try:
        uri = urlsplit(raw)
        params = dict(parse_qsl(uri.query, strict_parsing=True))
        if (uri.scheme not in ("postgres", "postgresql")
                or unquote(uri.username or "") != "postgres." + PROJECT_REF
                or not uri.hostname or not uri.hostname.endswith(".pooler.supabase.com")
                or uri.port != 5432 or uri.path != "/postgres" or uri.fragment
                or not uri.password or "[YOUR" in unquote(uri.password)
                or set(params) - {"sslmode"}
                or params.get("sslmode", "require") not in ("require", "verify-ca", "verify-full")):
            fail("Use this project's Session pooler URI (port 5432), with its database password URL-encoded.")
        params.setdefault("sslmode", "require")
        url = urlunsplit((uri.scheme, uri.netloc, uri.path, urlencode(params), ""))
        env = os.environ.copy()
        env.update(PGHOST=uri.hostname, PGPORT="5432", PGDATABASE="postgres",
                   PGUSER=unquote(uri.username), PGPASSWORD=unquote(uri.password),
                   PGSSLMODE=params["sslmode"], PGCONNECT_TIMEOUT="15",
                   PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15000")
        return url, env
    except (ValueError, TypeError):
        fail("Invalid Session pooler connection URI. Check the secret without sharing it.")

def query(sql, env):
    try:
        p = subprocess.run(["psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", sql],
                           env=env, capture_output=True, text=True, timeout=30, check=False)
    except (OSError, subprocess.TimeoutExpired):
        fail("Read-only database connection failed (or psql unavailable).")
    if p.returncode:
        fail("Read-only database query failed. Check the connection secret and database availability.")
    return p.stdout.strip()

def local_versions():
    rows = json.loads(MANIFEST.read_text())
    baseline = {r["version"]: r for r in rows}
    local = {}
    for p in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        m = re.fullmatch(r"(\d{14})_.+\.sql", p.name)
        if not m or m[1] in local:
            fail("Invalid or duplicate migration filename.")
        local[m[1]] = p
    for version, row in baseline.items():
        p = local.get(version)
        if p is None or p.relative_to(ROOT).as_posix() != row["path"]:
            fail("A historical migration was removed or renamed: " + version)
        content = p.read_bytes()
        sha = hashlib.sha1(b"blob " + str(len(content)).encode() + b"\0" + content).hexdigest()
        if sha != row["git_blob"]:
            fail("A historical migration changed: " + version)
    if any(v <= max(baseline) and v not in baseline for v in local):
        fail("Unexpected migration inserted into the manual baseline.")
    return set(local), set(baseline)

def inspect(env, local, baseline):
    history_exists = query("select to_regclass('supabase_migrations.schema_migrations') is not null;", env)
    remote = set()
    if history_exists == "t":
        remote = set(query("select version from supabase_migrations.schema_migrations order by version;", env).splitlines())
    elif history_exists != "f":
        fail("Could not establish migration history state.")
    if any(not re.fullmatch(r"\d{14}", v) for v in remote):
        fail("Unexpected remote migration version format.")
    missing = sorted(baseline - remote)
    unknown = sorted(remote - local)
    pending = sorted(local - remote - baseline)
    print(f"Repository migrations: {len(local)}; manually installed baseline: {len(baseline)}")
    print(f"Recorded remote versions: {len(remote)}")
    print("Historical versions not recorded:", ", ".join(missing) or "none")
    print("Unexpected remote versions:", ", ".join(unknown) or "none")
    print("New pending versions:", ", ".join(pending) or "none")
    # Schema metadata only, never member/event contents. These are preliminary
    # signals, NOT proof that all legacy migrations have been applied.
    signals = query("""
      select json_build_object(
        'patrol_roster_rpc',to_regprocedure('public.get_toolbox_patrol_roster(uuid,uuid)') is not null,
        'meal_remove_rpc',to_regprocedure('public.remove_toolbox_meal_plan(uuid,uuid,uuid,integer)') is not null,
        'meal_save_rpc',to_regprocedure('public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb)') is not null,
        'attending_validation',coalesce((select position('Invalid attending count' in p.prosrc)>0 from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.save_toolbox_meal_plan(uuid,uuid,integer,uuid,text,jsonb)')),false),
        'patrol_position',exists(select 1 from information_schema.columns where table_schema='public' and table_name='patrol_members' and column_name='patrol_position')
      )::text;
    """, env)
    print("Preliminary schema checks:", json.dumps(json.loads(signals), sort_keys=True))
    if missing:
        print("Legacy audit incomplete; legacy files are excluded from the separate forward-only deployment lane.")
    if unknown:
        print("Automatic deployment blocked: unknown remote history entries.")
    return remote, missing, unknown, pending

def deploy(url, env, local, baseline):
    if os.environ.get("SUPABASE_MIGRATIONS_READY") != "true":
        fail("Automatic migrations are not enabled.")
    remote, missing, unknown, pending = inspect(env, local, baseline)
    if missing or unknown:
        fail("Migration history requires reconciliation; no SQL was applied.")
    if remote and any(v < max(remote) for v in pending):
        fail("Pending migration precedes an applied migration; resolve manually.")
    if not pending:
        print("No new database migrations required.")
        return
    # Do not show full CLI output in a public repository: database error detail
    # could contain personal data. Never upload a database dump or debug log.
    def cli(args):
        try:
            result = subprocess.run(["supabase", *args], cwd=ROOT,
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    timeout=360, check=False)
        except (OSError, subprocess.TimeoutExpired):
            fail("Supabase CLI could not complete. Inspect migration history before retrying.")
        if result.returncode:
            fail("Supabase CLI reported an error. Diagnostic output withheld from public logs. Recheck history before retrying.")
    cli(["db", "push", "--db-url", url, "--dry-run", "--yes"])
    cli(["db", "push", "--db-url", url, "--yes"])
    after, missing_after, unknown_after, pending_after = inspect(env, local, baseline)
    if missing_after or unknown_after or pending_after or not local.issubset(after):
        fail("Migration history did not confirm all changes. Do not assume deployment succeeded.")
    print("Database migration history confirms all repository migrations.")

if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--apply"]):
        fail("Use check mode or --apply.")
    url, env = connection()
    local, baseline = local_versions()
    if sys.argv[1:] == ["--apply"]:
        deploy(url, env, local, baseline)
    else:
        inspect(env, local, baseline)
