"""Read-only hosted parent-role comparison and disposable regression test.
Never print production function bodies, connection data, rows, or SQL errors.
"""
import difflib
import hashlib
import json
import re
import time
from migrations import ROOT, MANIFEST, connection, query, local_versions, fail
from audit_baseline import CI, CONTAINER, run_local, local_sql
from forward import FORWARD, CATALOG, history, equivalent, TOKEN, blob_hash

TARGET="20261201009400"
NAMES=("grant_toolbox_member_role","manage_toolbox_administrator_role","approve_toolbox_member_request")

# Diagnostic-only tokenizer accepts PL/pgSQL %ROWTYPE and array brackets.
# The deployment guard is unchanged; this never approves a hosted mismatch.
DIAGNOSTIC_TOKEN=re.compile(TOKEN.pattern+r"|[%\[\]:?]",re.X)
def diagnostic_tokens(body):
    pos=0
    result=[]
    for m in DIAGNOSTIC_TOKEN.finditer(body):
        if m.start()!=pos: return None
        v=m.group()
        pos=m.end()
        if v.isspace() or v.startswith(("--","/*")): continue
        result.append(v if v.startswith(("'",'"')) else v.lower())
    return result if pos==len(body) else None

def safe_diff(expected, actual):
    """Display only tokens drawn from reviewed public repo definitions."""
    fields=[k for k in expected if expected[k]!=actual.get(k)]
    print("  differing attributes:",", ".join(fields),flush=True)
    if "body" not in fields: return
    left=diagnostic_tokens(expected["body"])
    right=diagnostic_tokens(actual["body"])
    print("  expected body SHA256:",hashlib.sha256(expected["body"].encode()).hexdigest())
    print("  hosted body SHA256:",hashlib.sha256(actual["body"].encode()).hexdigest())
    if left is None or right is None:
        print("  Body contains syntax outside the conservative comparison tokenizer.")
        return
    # Hosted tokens not already in the public expected source are never printed.
    if left==right:
        print("  Diagnostic body tokens match; differences limited to formatting/comments (metadata must still be checked).")
    known=set(left)
    matcher=difflib.SequenceMatcher(a=left,b=right,autojunk=False)
    for op,i,j,k,l in matcher.get_opcodes():
        if op=="equal": continue
        print("  "+op+" at expected token "+str(i)+":")
        print("    expected:", " ".join(left[i:j])[:1200] or "(none)")
        print("    hosted:  ", " ".join(v if v in known else "[unrecognized token]" for v in right[k:l])[:1200] or "(none)")

def main():
    _,env=connection()
    local,legacy=local_versions()
    rows=json.loads(FORWARD.read_text())
    target=next(r for r in rows if r["version"]==TARGET)
    if blob_hash(ROOT/target["path"])!=target["git_blob"]:
        fail("Target migration hash mismatch.")
    remote=history(env)
    versions=[r["version"] for r in rows]
    if remote!=set(versions[:len(remote)]) or remote-set(versions):
        fail("Unexpected hosted migration history.")
    print("Target migration recorded:",TARGET in remote,flush=True)
    major=query("select current_setting('server_version_num')::int / 10000;",env)
    if major not in ("15","16","17","18"): fail("Unsupported PostgreSQL version.")
    try:
        p=run_local(["docker","run","-d","--rm","--name",CONTAINER,"-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:"+major],timeout=240)
        if p.returncode: fail("Reference database unavailable.")
        for _ in range(60):
            if run_local(["docker","exec",CONTAINER,"pg_isready","-U","postgres"],timeout=5).returncode==0:
                time.sleep(2);break
            time.sleep(1)
        else: fail("Reference database not ready.")
        local_sql((CI/"reference-auth.sql").read_text(),"reference auth")
        for row in json.loads(MANIFEST.read_text()):
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        for row in rows:
            if row["version"]>=TARGET or row["version"] not in remote: break
            local_sql((ROOT/row["path"]).read_text(),row["version"])
        before=json.loads(local_sql(CATALOG,"pre-094 reference"))
        actual=json.loads(query(CATALOG,env))
        local_sql((ROOT/target["path"]).read_text(),"expected 094 migration")
        after=json.loads(local_sql(CATALOG,"post-094 reference"))
        for name in NAMES:
            keys=[k for k in after if k.startswith("function:public."+name+"(")]
            if len(keys)!=1: fail("Expected one reviewed target function.")
            key=keys[0]
            print("Function:",name,flush=True)
            if key not in actual:
                print("  Hosted function missing.");continue
            if equivalent(after[key],actual[key]):
                print("  Hosted matches expected updated function.")
            elif key in before and equivalent(before[key],actual[key]):
                print("  Hosted matches expected pre-migration function; update not applied.")
            else:
                print("  Hosted differs from both reviewed versions.")
                if key in before: safe_diff(before[key],actual[key])
        print("Executing synthetic unlinked-parent regression in disposable PostgreSQL.",flush=True)
        result=run_local(["docker","exec","-i",CONTAINER,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],(ROOT/target["test"]).read_bytes())
        if result.returncode:
            for line in result.stderr.decode(errors="replace").splitlines():
                if line.startswith("ERROR:"): print("Disposable test:",line[:500])
            fail("Synthetic parent test failed; hosted database untouched.")
        print("PASS: verified unlinked adult and dual-role administrator can receive Parent role; unlinked parent approval succeeds; unrelated Scout read/write denied; later link permits access; removal denies access. All test data rolled back in disposable database.",flush=True)
        print("Hosted database was read-only throughout this audit.",flush=True)
    finally:
        run_local(["docker","rm","-f",CONTAINER],timeout=30)

if __name__=="__main__":
    main()
