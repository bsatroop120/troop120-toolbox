"""Persist only bounded provider aggregates on the existing private database.
No raw API payloads, account details or credentials are logged.
"""
import base64
import datetime
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from migrations import connection, fail

FIELDS = {
    "github": set("day measured_at release_scope repository_kb pages_source_bytes artifact_bytes cache_bytes github_status latest_publish_workflow latest_publish_workflow_at last_deployed_at pages_sync site_http_status workflow_counts repository_private branch_protected security_alerts".split()),
    "cloudflare": set("day measured_at http_status dns_ok tls_ok domain_configured deploy_status deploy_sync last_deployed_at requests errors service_status pages_status cdn_status advisories".split()),
    "brevo": set("day measured_at plan remaining requests delivered hard_bounces soft_bounces blocked relay_enabled api_ok api_error report_error".split()),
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
COUNTS = set("repository_kb pages_source_bytes artifact_bytes cache_bytes site_http_status security_alerts http_status requests errors remaining delivered hard_bounces soft_bounces blocked".split())
FLAGS = set("release_scope repository_private branch_protected dns_ok tls_ok domain_configured relay_enabled api_ok database_ok".split())
TIMESTAMPS = {"measured_at","latest_publish_workflow_at","last_deployed_at"}
ENUMS = {
    "github_status": {"none","minor","major","critical","maintenance"},
    "service_status": {"none","minor","major","critical","maintenance"},
    "pages_status": {"operational","degraded_performance","partial_outage","major_outage","under_maintenance"},
    "cdn_status": {"operational","degraded_performance","partial_outage","major_outage","under_maintenance"},
    "latest_publish_workflow": {"success","failure","cancelled","skipped","timed_out","action_required","startup_failure","neutral","pending","stale"},
    "pages_sync": {"in_sync","out_of_sync"},
    "deploy_sync": {"in_sync","out_of_sync"},
    "deploy_status": {"success","failure","active","idle","canceled","cancelled","skipped"},
    "plan": {"free","other"},
    "api_error": {"missing_key","unauthorized","forbidden","rate_limited","http_error","invalid_response","unreachable"},
    "report_error": {"missing_key","unauthorized","forbidden","rate_limited","http_error","invalid_response","unreachable"},
}
def nonnegative(v):
    return type(v) is int and 0<=v<=9007199254740991
def time_value(v):
    if not isinstance(v,str) or len(v)>40:
        raise ValueError()
    parsed=datetime.datetime.fromisoformat(v.replace("Z","+00:00"))
    if parsed.tzinfo is None:
        raise ValueError()
    return parsed.astimezone(datetime.timezone.utc)
def valid_advisories(rows, measured_at):
    if not isinstance(rows,list) or len(rows)>30:
        raise ValueError()
    seen=set()
    for row in rows:
        if not isinstance(row,dict) or set(row)!={"incident_id","episode_id","impact","affects_monitored_service","title","updated_at"}:
            raise ValueError()
        iid=row["incident_id"]
        if not isinstance(iid,str) or not re.fullmatch(r"[a-z0-9]{12}",iid) or iid in seen:
            raise ValueError()
        seen.add(iid)
        updated=row["updated_at"]
        if not isinstance(updated,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z",updated):
            raise ValueError()
        if row["episode_id"]!=iid+":"+updated or time_value(updated)>time_value(measured_at)+datetime.timedelta(minutes=5):
            raise ValueError()
        if not isinstance(row["impact"],str) or row["impact"] not in {"none","minor","major","critical","maintenance"}:
            raise ValueError()
        if row["affects_monitored_service"] is not None and type(row["affects_monitored_service"]) is not bool:
            raise ValueError()
        title=row["title"]
        if not isinstance(title,str) or not 1<=len(title)<=160 or re.search(r"[\x00-\x1f\x7f-\x9f<>]",title):
            raise ValueError()
def valid_fields(m):
    for key,value in m.items():
        if value is None and key not in ("day","measured_at"):
            continue
        if key=="day":
            if not isinstance(value,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",value): raise ValueError()
        elif key in TIMESTAMPS:
            time_value(value)
        elif key in COUNTS:
            if not nonnegative(value): raise ValueError()
        elif key in FLAGS:
            if type(value) is not bool: raise ValueError()
        elif key in ENUMS:
            if not isinstance(value,str) or value not in ENUMS[key]: raise ValueError()
        elif key=="advisories":
            valid_advisories(value,m["measured_at"])
        elif key=="workflow_counts":
            if not isinstance(value,dict) or set(value)!={"successful","failed","pending","other"} or not all(nonnegative(n) for n in value.values()) or sum(value.values())>100: raise ValueError()
        else:
            raise ValueError()
    if time_value(m["measured_at"]).date().isoformat()!=m["day"]: raise ValueError()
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
        if len(json.dumps(m))>8192:
            raise ValueError()
        valid_fields(m)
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
    for key in ("BREVO_API_KEY","BREVO_HEALTH_API_KEY","GH_TOKEN","CLOUDFLARE_API_TOKEN","CLOUDFLARE_HEALTH_TOKEN","CLOUDFLARE_ACCOUNT_ID","SUPABASE_DB_URL"):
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
