"""Run against disposable qm-ci Docker PostgreSQL only; never uses hosted credentials."""
import json, pathlib, subprocess, sys, time, uuid
from concurrent.futures import ThreadPoolExecutor
ROOT=pathlib.Path(__file__).resolve().parents[1]
CI=ROOT/"supabase/ci"
sys.path.insert(0,str(CI))
import forward
def psql(sql, check=True):
    p=subprocess.run(["docker","exec","-i","qm-ci","psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],input=sql,text=True,capture_output=True)
    if check and p.returncode:
        raise RuntimeError(p.stderr)
    return p
def sql(text): return psql(text).stdout.strip()
def run(path): sql((ROOT/path).read_text())
def read_manifest(path): return json.loads((CI/path).read_text())
def uid(): return str(uuid.uuid4())
def lit(value): return "'"+str(value).replace("'","''")+"'"
def auth(actor,query):
    return "begin; set local role authenticated; select set_config('request.jwt.claim.sub',"+lit(actor)+",true); "+query+"; commit;"
def query_json(actor,query):
    return json.loads(sql(auth(actor,query)).splitlines()[-1])
run("supabase/ci/reference-auth.sql")
for row in read_manifest("manual-baseline.json"):
    run(row["path"])
rows=read_manifest("forward-manifest.json")
qm_index=next(i for i,row in enumerate(rows) if row["version"]=="20261206015050")
for row in rows[:qm_index]:
    run(row["path"])
# Fictional legacy rows include a known tag, unverified suggestion, archived asset, and open checkout.
u,admin,member,patrol,legacy,archived,suggestion,out=map(lambda _:uid(),range(8))
other_admin,other_member=uid(),uid()
sql(f"""
insert into public.units(id,name,slug) values('{u}','Fictional legacy troop','fictional-qm-migration');
insert into auth.users(id,email) values('{admin}','{admin}@example.invalid');
insert into public.profiles(id,display_name) values('{admin}','Fictional admin');
insert into public.members(id,unit_id,display_name,member_type) values('{member}','{u}','Fictional administrator','adult');
insert into public.member_accounts(profile_id,unit_id,member_id) values('{admin}','{u}','{member}');
insert into public.user_roles(profile_id,unit_id,role_code) values('{admin}','{u}','admin');
insert into auth.users(id,email) values('{other_admin}','{other_admin}@example.invalid');
insert into public.profiles(id,display_name) values('{other_admin}','Fictional second admin');
insert into public.members(id,unit_id,display_name,member_type) values('{other_member}','{u}','Fictional second administrator','adult');
insert into public.member_accounts(profile_id,unit_id,member_id) values('{other_admin}','{u}','{other_member}');
insert into public.user_roles(profile_id,unit_id,role_code) values('{other_admin}','{u}','admin');
insert into public.patrols(id,unit_id,name) values('{patrol}','{u}','Fictional patrol');
insert into toolbox_private.quartermaster_items(id,unit_id,name,category,asset_tag,condition,active)
 values('{legacy}','{u}','Fictional tent','Tents','TENT-001','good',true),
 ('{archived}','{u}','Fictional tent','Tents','','fair',false),
 ('{suggestion}','{u}','Fictional suggestion','Tents','','unverified',true);
insert into toolbox_private.quartermaster_items(id,unit_id,name,category,condition,status,assigned_to,checked_out_at)
 values('{out}','{u}','Fictional tent','Tents','good','checked-out','Fictional patrol',now()-interval '2 days');
insert into toolbox_private.quartermaster_history(unit_id,item_id,action,actor_name,note,after_state)
 select unit_id,id,'added','Fictional legacy account','Legacy history',to_jsonb(i) from toolbox_private.quartermaster_items i where unit_id='{u}';
""")
catalog=(CI/"catalog-audit.sql").read_text()
before=json.loads(sql(catalog))
migration=rows[qm_index]
assert forward.blob_hash(ROOT/migration["path"])==migration["git_blob"], "manifest hash mismatch"
run(migration["path"])
after=json.loads(sql(catalog))
forward.advance_projected_catalog(before,after,before,migration)
run(migration["test"])
for row in rows[qm_index+1:]:
    run(row["path"])
d=query_json(admin,f"select public.get_toolbox_quartermaster_v2('{u}')")
assert len(d["assets"])==3 and len(d["suggestions"])==1
items={a["id"]:a for a in d["assets"]}
assert items[legacy]["asset_id"]=="TENT-001"
assert items[archived]["status"]=="retired"
assert items[out]["status"]=="checked-out" and items[out]["checkout"]["expected_return"] is None
assert len({a["asset_id"].lower() for a in items.values()})==3
h=query_json(admin,f"select public.get_toolbox_qm_history('{u}','{legacy}',0)")
assert len(h)==1 and h[0]["details"]["legacy"] and "storage_location" not in h[0]["after_state"]
assert sql(f"select count(*) from toolbox_private.quartermaster_items where unit_id='{u}'")=="4"
print("PASS: additive migration, existing tags, retired assets, legacy checkout and history; suggestion excluded")
# Two separate authenticated connections attempt checkout of the same available item.
# First holds transaction open after its RPC; second must wait and fail stale-version/status check.
cmd=f"""select public.transact_toolbox_qm_assets('{u}','checkout',
'[{{"id":"{legacy}","version":1}}]'::jsonb,
jsonb_build_object('recipient_type','patrol','recipient_id','{patrol}','expected_return',current_date+1))"""
actor_sql="set local role authenticated; select set_config('request.jwt.claim.sub',"+lit(admin)+",true); "
first=subprocess.Popen(["docker","exec","-i","qm-ci","psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","postgres"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
first.stdin.write("begin; "+actor_sql+cmd+"; select 'locked';\n")
first.stdin.flush()
for line in first.stdout:
    if line.strip()=="locked": break
else: raise RuntimeError("First transaction did not lock")
with ThreadPoolExecutor(max_workers=1) as pool:
    future=pool.submit(psql,auth(other_admin,cmd),False)
    time.sleep(.5)
    assert not future.done(), "Second transaction failed to wait for lock"
    first.stdin.write("commit;\n");first.stdin.close()
    first.wait(timeout=10)
    assert first.returncode==0
    second=future.result(timeout=15)
    assert second.returncode!=0 and "Equipment changed" in second.stderr,second.stderr
assert sql(f"select count(*) from toolbox_private.qm_checkouts where unit_id='{u}' and asset_uuid='{legacy}' and closed_at is null")=="1"
print("PASS: simultaneous checkout serialized; exactly one active checkout")
