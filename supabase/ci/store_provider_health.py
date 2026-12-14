"""Persist only bounded provider aggregates on the existing private database.
No raw API payloads, account details or credentials are logged.
"""
import base64
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from migrations import connection, fail

FIELDS = {
    "github": set("day measured_at release_scope repository_kb pages_source_bytes artifact_bytes cache_bytes github_status latest_publish_workflow latest_publish_workflow_at last_deployed_at pages_sync site_http_status workflow_counts repository_private branch_protected security_alerts".split()),
    "cloudflare": set("day measured_at http_status dns_ok tls_ok domain_configured deploy_status deploy_sync last_deployed_at requests errors service_status".split()),
    "brevo": set("day measured_at plan remaining requests delivered hard_bounces soft_bounces blocked relay_enabled api_ok".split()),
    "supabase": set("day measured_at database_ok".split()),
}
SQL = """
begin;
create temporary table provider_health_input(value text not null) on commit drop;
\\copy provider_health_input(value) from stdin
__PAYLOAD__
\\.
create temporary table provider_health_payload on commit drop as
select convert_from(decode(value,'base64'),'UTF8')::jsonb as payload from provider_health_input;
insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
select 'github', (j->>'day')::date, (j->>'measured_at')::timestamptz,j
from jsonb_array_elements((select payload from provider_health_payload)->'history') j
on conflict(provider,day) do nothing;
insert into toolbox_private.provider_health_daily(provider,day,measured_at,metrics)
select j->>'provider',(j->'metrics'->>'day')::date,(j->'metrics'->>'measured_at')::timestamptz,j->'metrics'
from jsonb_array_elements((select payload from provider_health_payload)->'providers') j
on conflict(provider,day) do update set measured_at=excluded.measured_at,metrics=excluded.metrics
where excluded.measured_at>=provider_health_daily.measured_at;
delete from toolbox_private.provider_health_daily where day<(now() at time zone 'UTC')::date-399;
commit;
"""
def validate(value):
    if not isinstance(value,dict) or set(value)!={"history","providers"}:
        raise ValueError()
    rows=value["providers"]
    history=value["history"]
    if not isinstance(rows,list) or len(rows)!=4 or {r["provider"] for r in rows}!=set(FIELDS) or not isinstance(history,list) or len(history)>400:
        raise ValueError()
    for p,m in [(r["provider"],r["metrics"]) for r in rows]+[("github",r) for r in history]:
        if not isinstance(m,dict) or not set(m)<=FIELDS[p] or not {"day","measured_at"}<=set(m):
            raise ValueError()
        if len(json.dumps(m))>8192 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",m["day"]):
            raise ValueError()
    return value

def main():
    try:
        raw=Path(sys.argv[1]).read_bytes()
        if len(raw)>500000: raise ValueError()
        value=validate(json.loads(raw))
        payload=base64.b64encode(json.dumps(value,separators=(",",":"),allow_nan=False).encode()).decode("ascii")
    except (OSError,ValueError,KeyError,TypeError,IndexError):
        fail("Provider aggregate file failed validation.")
    _,env=connection()
    env["PGOPTIONS"]="-c default_transaction_read_only=off -c statement_timeout=15000"
    for key in ("BREVO_API_KEY","GH_TOKEN","CLOUDFLARE_API_TOKEN","CLOUDFLARE_HEALTH_TOKEN","CLOUDFLARE_ACCOUNT_ID","SUPABASE_DB_URL"):
        env.pop(key,None)
    try:
        p=subprocess.run(["psql","-X","-w","-qAt","-v","ON_ERROR_STOP=1"],
                         input=SQL.replace("__PAYLOAD__",payload),env=env,text=True,capture_output=True,timeout=40)
    except (OSError,subprocess.TimeoutExpired):
        fail("Provider health database write unavailable.")
    if p.returncode:
        fail("Provider health database write failed. Verify the migration and connection.")
    print("PASS: sanitized provider readings saved in administrator-only storage.")
if __name__=="__main__":
    main()
