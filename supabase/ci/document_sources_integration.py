"""Real HTTP/Storage integration, using only an isolated local Supabase stack.
No production credentials, hosted project, production data, or Google account.
The existing reference-schema tests remain a separate gate.
"""
import hashlib
import json
import os
import re
from pathlib import Path
import secrets
import shlex
import shutil
import subprocess
import tempfile
import time
import tomllib
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse, urlencode
from urllib.request import Request, urlopen
import uuid

ROOT=Path(__file__).resolve().parents[2]
BUCKET="basecamp-resource-files"
MIMES=["application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document",
       "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
       "application/vnd.openxmlformats-officedocument.presentationml.presentation",
       "image/jpeg","image/png","text/plain"]
MAX=5000000

def require(ok,label):
    if not ok:
        raise RuntimeError(label)

def run(args,cwd,*,stdin=None,timeout=240):
    p=subprocess.run(args,cwd=cwd,input=stdin,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    if p.returncode:
        raise RuntimeError("Local command failed: "+" ".join(args[:2]))
    return p.stdout

def blob_hash(path):
    data=path.read_bytes()
    return hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()

def uid(value):
    return str(uuid.UUID(value))

def quote(value):
    return "'"+value.replace("'","''")+"'"

# Diagnostics are limited to fixed categories and container state. Never emit
# arbitrary gateway/runtime logs, HTTP bodies, tokens or request payloads.
DIAGNOSTIC_PATTERNS={
    "memory_limit":r"memory\s*(?:limit|exhaust|pressure)|out of memory|oom(?:kill| killed)|allocation failed|memory usage exceeded",
    "cpu_limit":r"cpu\s*(?:time|limit|budget)|cpu time exceeded",
    "wall_clock_limit":r"wall.clock|worker timeout|execution time limit",
    "body_limit":r"request body.{0,60}(?:too large|limit|exceed)|payload too large|client intended to send too large body|content length.{0,40}(?:exceed|limit)|body size limit",
    "worker_response":r"invalidworkerresponse|invalid worker response|worker did not respond|worker exited|worker terminated|worker has been terminated|worker request cancelled|worker failed|worker error",
    "upstream_closed":r"upstream prematurely closed|connection reset|broken pipe|unexpected eof|connection closed before|connection refused|upstream timed out|upstream connection",
    "runtime_panic":r"panicked at|fatal error|runtime error|uncaught exception|uncaught \(in promise\)|unhandled promise rejection",
    "bad_gateway":r"bad gateway|http/1\.[01].{0,3}502|status(?:code)?[\" :='-]+502",
    "unsupported_mime":r"invalid mime|mime type.{0,40}(?:not supported|not allowed)|unsupported media type",
    "storage_size_limit":r"entitytoolarge|file size.{0,40}(?:exceed|limit)|object too large",
    "request_timeout":r"request timeout|deadline exceeded|timed out|timeout exceeded",
}
def categories(value):
    return sorted(k for k,p in DIAGNOSTIC_PATTERNS.items() if re.search(p,value,re.I))

def docker_capture(*args,timeout=20):
    p=subprocess.run(["docker",*args],text=True,capture_output=True,timeout=timeout)
    return p.stdout if p.returncode==0 else ""

def container_ids():
    return set(docker_capture("ps","-aq","--no-trunc").splitlines())

def configure_runtime(cwd):
    # CLI v3.4 initializes JSONC. Convert with the pinned CLI rather than
    # editing an unknown format or leaving two competing config files.
    root=cwd/"supabase"
    if (root/"config.jsonc").exists() or (root/"config.json").exists():
        run(["supabase","config","--help"],cwd,timeout=30)
        run(["supabase","config","convert","--help"],cwd,timeout=30)
        run(["supabase","config","convert","--to","toml"],cwd,timeout=30)
    config=root/"config.toml"
    text=config.read_text()
    settings=tomllib.loads(text)
    require("edge_runtime" in settings,"Missing local runtime configuration")
    pattern=r"(?m)^\[edge_runtime\][ \t]*\n"
    start=re.search(pattern,text)
    require(start is not None,"Unexpected local runtime configuration format")
    end=re.search(r"(?m)^\[",text[start.end():])
    finish=start.end()+end.start() if end else len(text)
    section=text[start.end():finish]
    section=re.sub(r"(?m)^[ \t]*(?:enabled|policy)[ \t]*=.*(?:\n|$)","",section)
    text=text[:start.end()]+'enabled = true\npolicy = "per_worker"\n'+section+text[finish:]
    # Match the reviewed production deployment's own JWT validation. The
    # diagnostic route separately accepts only the isolated service key.
    for name in ("resource-document-sources","document-boundary-probe"):
        require(name not in settings.get("functions",{}),"Unexpected preexisting local function settings")
        text+='\n[functions.'+name+']\nenabled = true\nverify_jwt = false\n'
    checked=tomllib.loads(text)
    require(checked["edge_runtime"]["enabled"] is True and checked["edge_runtime"]["policy"]=="per_worker","Runtime policy not configured")
    require(all(checked["functions"][n]["verify_jwt"] is False for n in ("resource-document-sources","document-boundary-probe")),"Function configuration differs")
    config.write_text(text)
    run(["supabase","config","validate","--help"],cwd,timeout=30)
    run(["supabase","config","validate"],cwd,timeout=30)

def runtime_ids(baseline):
    # Inspect image as well as container name; CLI versions name the
    # runtime differently. No credentials or full inspect output are logged.
    matches=[]
    for cid in sorted(container_ids()-baseline):
        identity=docker_capture("inspect","--format","{{.Name}} {{.Config.Image}}",cid).strip()
        if re.search(r"edge[-_]runtime|supabase[-_]functions",identity,re.I):
            matches.append(cid)
    return matches

def capture_diagnostics(baseline,log,phase):
    print("Local diagnostic phase: "+phase,flush=True)
    try:
        if log:
            log.flush()
            log.seek(0)
            output=log.read()
            print("Captured Edge Runtime diagnostic categories: "+json.dumps(categories(output)),flush=True)
            for marker in sorted(set(re.findall(r"DOC_SOURCE_(?:RPC:[a-z_]+:[0-9]{3}:(?:[A-Z0-9]{5}|unknown)|STORAGE_UPLOAD:[0-9]{3}|STAGE:[a-z_]+)",output))):
                print(marker,flush=True)
        for cid in sorted(container_ids()-baseline):
            name=docker_capture("inspect","--format","{{.Name}} {{.Config.Image}}",cid).strip()
            if not re.search(r"edge|function|kong|gateway|storage",name,re.I):continue
            role="edge" if re.search(r"edge|function",name,re.I) else "gateway" if re.search(r"kong|gateway",name,re.I) else "storage"
            state=docker_capture("inspect","--format","{{.State.Status}} {{.State.OOMKilled}} {{.State.ExitCode}} {{.RestartCount}}",cid).strip()
            if not re.fullmatch(r"[a-z]+ (?:true|false) -?\d+ \d+",state):state="unavailable"
            # Docker writes application stderr separately; read both streams.
            proc=subprocess.run(["docker","logs","--tail","250",cid],text=True,capture_output=True,timeout=20)
            output=proc.stdout+proc.stderr
            print(role+" container state="+state+" categories="+json.dumps(categories(output)),flush=True)
            for marker in sorted(set(re.findall(r"DOC_SOURCE_(?:RPC:[a-z_]+:[0-9]{3}:(?:[A-Z0-9]{5}|unknown)|STORAGE_UPLOAD:[0-9]{3}|STAGE:[a-z_]+)",output))):
                print(marker,flush=True)
    except (OSError,subprocess.TimeoutExpired,ValueError):
        print("Local runtime diagnostics unavailable.",flush=True)

def main():
    require(os.environ.get("GITHUB_ACTIONS")=="true","Run only on a disposable GitHub Actions runner")
    require(shutil.which("supabase") and shutil.which("docker") and shutil.which("psql"),"Local CLI, Docker and psql required")
    # Refuse hosted credential configuration, even if accidentally provided.
    require(not any(os.environ.get(k) for k in ("SUPABASE_ACCESS_TOKEN","SUPABASE_DB_URL","SUPABASE_SERVICE_ROLE_KEY","SUPABASE_URL","RESOURCE_DRIVE_ACCOUNTS","RESOURCE_DRIVE_VERIFIED_UNITS")),"Hosted credentials must not be present")
    with tempfile.TemporaryDirectory(prefix="basecamp-documents-ci-") as scratch:
        cwd=Path(scratch)
        runtime_log=None
        log=None
        baseline=container_ids()
        failed=True
        try:
            for args in (["supabase","--help"],["supabase","start","--help"],["supabase","status","--help"],["supabase","stop","--help"]):
                run(args,cwd,timeout=30)
            run(["supabase","init"],cwd,timeout=60)
            configure_runtime(cwd)
            functions=cwd/"supabase/functions"
            functions.mkdir(exist_ok=True)
            shutil.copytree(ROOT/"supabase/functions/resource-document-sources",functions/"resource-document-sources")
            shutil.copytree(ROOT/"supabase/functions/_shared",functions/"_shared")
            # Test-only diagnostic route, created solely in the temporary local
            # project. It exercises the actual parser and validation through the
            # same Edge Runtime and gateway without mutating any database rows.
            probe_dir=functions/"document-boundary-probe"
            probe_dir.mkdir()
            (probe_dir/"index.ts").write_text('''import { readDocumentUpload, validateFile } from "../resource-document-sources/files.ts";
Deno.serve(async req=>{
 if(req.method!=="POST")return new Response(null,{status:405});
 const bearer=req.headers.get("Authorization");
 if(!bearer||bearer!=="Bearer "+Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))return new Response(null,{status:401});
 try{const {fields,data}=await readDocumentUpload(req);
  const valid=validateFile(fields.file_name,fields.mime_type,data);
  return Response.json({size:data.byteLength,valid});
 }catch{return Response.json({invalid:true},{status:400});}
});
''')
            print("Starting isolated Supabase services (no hosted project).",flush=True)
            run(["supabase","start"],cwd,timeout=900)
            # The local stack already serves all functions copied before start.
            # Do not run functions serve afterward: it replaces the runtime
            # with a hot-reload process. Keep one stable runtime for all tests.
            runtime=runtime_ids(baseline)
            require(len(runtime)==1,"Expected exactly one isolated Edge Runtime after start")
            log=open(cwd/"edge-ci.log","w+")
            runtime_log=subprocess.Popen(["docker","logs","--follow",runtime[0]],cwd=cwd,stdout=log,stderr=subprocess.STDOUT)
            print("PASS: one isolated per-worker Edge Runtime started; no hot-reload replacement.",flush=True)
            status=run(["supabase","status","-o","env"],cwd,timeout=60)
            env={}
            for line in status.splitlines():
                if "=" not in line: continue
                key,value=line.split("=",1)
                if key in ("API_URL","DB_URL","ANON_KEY","SERVICE_ROLE_KEY"):
                    parts=shlex.split(value)
                    require(len(parts)==1,"Unexpected local connection parameter")
                    env[key]=parts[0]
            require(set(env)=={"API_URL","DB_URL","ANON_KEY","SERVICE_ROLE_KEY"},"Local legacy test credentials missing")
            api=env["API_URL"].rstrip("/")
            db=env["DB_URL"]
            require(urlparse(api).scheme=="http" and urlparse(api).hostname in ("127.0.0.1","localhost") and urlparse(db).hostname in ("127.0.0.1","localhost"),"Refusing non-local endpoints")
            anon=env["ANON_KEY"]; service=env["SERVICE_ROLE_KEY"]
            def sql(content,label):
                result=subprocess.run(["psql",db,"-X","-qAt","-v","ON_ERROR_STOP=1"],cwd=cwd,input=content,text=True,capture_output=True,timeout=180)
                if result.returncode:
                    # This contains fictional local data only; restrict output to error headlines.
                    for line in result.stderr.splitlines():
                        if line.startswith("ERROR:"): print(line[:350],flush=True)
                    raise RuntimeError("Local schema/test failed: "+label)
                return result.stdout.strip()
            def request(path,method="GET",token=None,body=None,raw=None,ctype="application/json",timeout=30):
                headers={"apikey":service if token==service else anon,"Content-Type":ctype}
                if token: headers["Authorization"]="Bearer "+token
                data=raw if raw is not None else json.dumps(body).encode() if body is not None else None
                req=Request(api+path,data=data,headers=headers,method=method)
                try:
                    with urlopen(req,timeout=timeout) as r: return r.status,r.read()
                except HTTPError as r:
                    with r:
                        data=r.read(8192)
                        if r.code>=500:
                            print("Local HTTP error status="+str(r.code)+" categories="+json.dumps(categories(data.decode("utf-8","replace"))),flush=True)
                        return r.code,data
            def ok(path,method="GET",token=None,body=None,raw=None,ctype="application/json"):
                status,data=request(path,method,token,body,raw,ctype)
                require(200<=status<300,f"Expected success: {method} {path.split('?')[0]} ({status})")
                return data
            def denied(path,method="GET",token=None,body=None,raw=None,ctype="application/json",edge=False):
                status,_=request(path,method,token,body,raw,ctype)
                require(400<=status<500 or edge and status==502,f"Expected rejection: {method} {path.split('?')[0]} ({status})")
            def rpc(name,token,payload):
                return json.loads(ok("/rest/v1/rpc/"+name,"POST",token,payload))
            def action(kind,token,unit,**payload):
                if kind=="upload":
                    file_bytes=payload.pop("file_bytes")
                    meta=json.dumps({"action":kind,"unit_id":unit,**payload},ensure_ascii=False).encode("utf-8")
                    return request("/functions/v1/resource-document-sources","POST",token,raw=len(meta).to_bytes(4,"big")+meta+file_bytes,ctype="application/octet-stream")
                return request("/functions/v1/resource-document-sources","POST",token,{"action":kind,"unit_id":unit,**payload})
            def success(kind,token,unit,**payload):
                status,data=action(kind,token,unit,**payload)
                if not 200<=status<300:
                    stage="unknown"
                    try:
                        candidate=json.loads(data).get("code","")
                        if candidate in ("authentication","request","capabilities","list","upload","reservation","storage_upload","finalization","download","delete"): stage=candidate
                    except (ValueError,AttributeError): pass
                    raise RuntimeError(f"Edge {kind} failed ({status}), stage={stage}")
                return data
            def rejected(kind,token,unit,**payload):
                status,_=action(kind,token,unit,**payload)
                require(400<=status<500,f"Expected clean Edge {kind} rejection, not gateway error ({status})")
            def query(table,token,**params):
                return json.loads(ok("/rest/v1/"+table+"?"+urlencode(params),token=token))
            # Rebuild the exact reviewed application schema in the real local
            # stack, not the obsolete hosted staging project or auth stubs.
            for name in ("manual-baseline.json","forward-manifest.json"):
                for row in json.loads((ROOT/"supabase/ci"/name).read_text()):
                    path=ROOT/row["path"]
                    require(blob_hash(path)==row["git_blob"],"Reviewed migration hash mismatch")
                    sql(path.read_text(),row["version"])
            sql("notify pgrst, 'reload schema';","reload schema")
            # Bucket creation is through the real supported Storage API.
            ok("/storage/v1/bucket","POST",service,{"id":BUCKET,"name":BUCKET,"public":False,
               "file_size_limit":MAX,"allowed_mime_types":MIMES})
            unit=uid(sql("select id from public.units where slug='troop-120';","fixture unit"))
            other=uid(sql("insert into public.units(name,slug) values('Fictional Other Unit','document-ci-other') returning id;","other unit"))
            password="Fixture-"+secrets.token_urlsafe(24)
            users={}
            for label,role,u in (("admin","admin",unit),("parent","parent",unit),("leader","leader",unit),("other","admin",other),("outsider",None,None)):
                email=label+"@example.invalid"
                user=json.loads(ok("/auth/v1/admin/users","POST",service,{"email":email,"password":password,"email_confirm":True}))
                actor=uid(user["id"])
                member=str(uuid.uuid4())
                sql("insert into public.profiles(id,display_name) values("+quote(actor)+",'Fictional CI actor') on conflict (id) do nothing;","profile")
                if role:
                    sql("insert into public.members(id,unit_id,display_name,member_type,active) values("+quote(member)+","+quote(u)+",'Fictional CI member','adult',true);"
                        "insert into public.member_accounts(profile_id,unit_id,member_id) values("+quote(actor)+","+quote(u)+","+quote(member)+");"
                        "insert into public.user_roles(profile_id,unit_id,role_code) values("+quote(actor)+","+quote(u)+","+quote(role)+");","fictional membership")
                token=json.loads(ok("/auth/v1/token?grant_type=password","POST",anon,{"email":email,"password":password}))["access_token"]
                users[label]=(actor,token)
            admin,parent,leader,foreign,outside=[users[k][1] for k in ("admin","parent","leader","other","outsider")]
            def save(token,u,title,kind,visibility,url=None,resource=None,version=0,hidden=False,category="troop-services"):
                return rpc("save_toolbox_resource_card",token,{"p_unit_id":u,"p_resource_id":resource,"p_expected_version":version,
                    "p_category":category,"p_title":title,"p_url":url,"p_body":"Fixture documents" if kind=="native-upload" else "",
                    "p_visible_roles":visibility,"p_hidden":hidden,"p_card_type":kind,"p_description":"",
                    "p_card_icon":"document","p_checklist_items":[]})
            card=save(admin,unit,"Fictional uploaded documents","native-upload",["parent"])
            card_id=uid(card["id"])
            folder=save(admin,unit,"Fictional Drive folder","connected-folder",["parent"],
                        "https://drive.google.com/drive/folders/fixture_folder_12345")
            # Verify the exact reservation function against real Storage
            # metadata before testing the Edge transport. A rollback keeps the
            # direct SQL probe from consuming any document quota.
            reserve_args={"p_unit_id":unit,"p_card_id":card_id,"p_name":"ci-probe.txt","p_mime":"text/plain"}
            sql("begin; set local role authenticated; "
                "select set_config('request.jwt.claim.sub',"+quote(users["admin"][0])+",true); "
                "select (public.reserve_toolbox_resource_file("+quote(unit)+","+quote(card_id)+",'ci-probe.txt','text/plain')->>'state')='pending'; rollback;",
                "real Storage reservation SQL probe")
            # Exercise the actual PostgREST path independently, including its
            # schema cache, permissions and JWT. No actual Storage bytes exist.
            status,body=request("/rest/v1/rpc/reserve_toolbox_resource_file","POST",admin,reserve_args)
            if status!=200:
                try:
                    failure=json.loads(body)
                    # Only the disposable fictional database can reach here.
                    print("Local reservation RPC failure: "+str(failure.get("code",""))[:16]+" "+str(failure.get("message",""))[:240],flush=True)
                except (ValueError,AttributeError): pass
                raise RuntimeError(f"Real reservation RPC failed ({status})")
            probe=json.loads(body)
            require(probe["state"]=="pending" and probe["size_bytes"]==MAX,"Real reservation response invalid")
            probe_id=uid(probe["id"])
            sql("delete from public.toolbox_resource_files where id="+quote(probe_id)+
                " and state='pending' and not exists(select 1 from storage.objects where bucket_id='basecamp-resource-files' and name=toolbox_resource_files.object_name);",
                "remove fictional reservation probe")
            require(query("toolbox_resource_files",admin,select="id",resource_id="eq."+card_id)==[],"Reservation probe cleanup failed")
            print("PASS: real Storage reservation SQL and authenticated PostgREST RPC.",flush=True)
            # Real Edge runtime and its own JWT validation, no Google credentials.
            for attempt in range(60):
                try:
                    status,data=action("capabilities",admin,unit)
                    if status==200:
                        capabilities=json.loads(data)
                        require(capabilities=={"native_upload":True,"connected_folder":False},"Capability gate differs")
                        break
                except (URLError,TimeoutError,ConnectionError):
                    pass
                require(runtime_log.poll() is None and runtime_ids(baseline)==runtime,"Local Edge runtime stopped or was replaced unexpectedly")
                time.sleep(2)
            else: raise RuntimeError("Local document Edge Function did not become ready")
            rejected("capabilities",None,unit)
            rejected("capabilities",parent,unit)
            rejected("capabilities",foreign,unit)
            rejected("drive-status",None,unit)
            rejected("drive-status",parent,unit)
            rejected("drive-status",foreign,unit)
            require(json.loads(success("drive-status",admin,unit))=={"status":"missing_credentials","service_account_email":None},"Disconnected Drive status must expose no credentials")
            # Distinguish authorization failure from an authorized member
            # encountering an unconfigured optional Google connection.
            status,response=action("list",outside,unit,resource_id=folder["id"])
            require(status==404 and json.loads(response)=={"error":"Resource unavailable"},"Unauthorized folder metadata exposed")
            status,response=action("list",parent,unit,resource_id=folder["id"])
            require(status==503 and json.loads(response)=={"error":"Folder connection not configured"},"Disconnected Google provider did not fail closed")
            # Navigation folder listing uses the member-view RPC, not the
            # privileged Google identity or a URL supplied by the browser.
            nav_button=str(uuid.uuid4())
            nav_layout=[{"id":str(uuid.uuid4()),"label":"Fictional folder page","icon":"book","hidden":False,"roles":["everyone"],"sections":[{"id":str(uuid.uuid4()),"label":"Documents","hidden":False,"buttons":[{"id":nav_button,"label":"Folder","icon":"file","hidden":False,"roles":["parent"],"kind":"google-folder","target":"https://drive.google.com/drive/folders/fixture_folder_12345?usp=sharing"}]}]}]
            initial=rpc("get_toolbox_admin_navigation_layout",admin,{"p_unit_id":unit,"p_edit":True})
            rpc("save_toolbox_admin_navigation_layout",admin,{"p_unit_id":unit,"p_expected_revision":initial["revision"],"p_items":nav_layout})
            rejected("list-navigation-folder",None,unit,button_id=nav_button)
            rejected("list-navigation-folder",foreign,unit,button_id=nav_button)
            rejected("list-navigation-folder",leader,unit,button_id=nav_button)
            rejected("list-navigation-folder",parent,unit,button_id=str(uuid.uuid4()),target="https://drive.google.com/drive/folders/fixture_folder_12345")
            rejected("list-navigation-folder",parent,unit,button_id=nav_button,folder_path=["bad/id"])
            rejected("list-navigation-folder",foreign,unit,button_id=nav_button,folder_path=["fixture_nested_12345"])
            rejected("list-navigation-folder",leader,unit,button_id=nav_button,folder_path=["fixture_nested_12345"])
            nested_status,nested_response=action("list-navigation-folder",parent,unit,button_id=nav_button,folder_path=["fixture_nested_12345"])
            require(nested_status==503 and json.loads(nested_response).get("code")=="drive_not_ready","Nested listing cannot bypass verified connection")
            status,response=action("list-navigation-folder",parent,unit,button_id=nav_button)
            require(status==503 and json.loads(response)=={"error":"Folder connection not configured","code":"drive_not_ready"},"Authorized navigation folder must fail closed when disconnected")
            print("PASS: real Auth, admin capabilities, navigation-folder authorization and optional Drive fail-closed behavior.",flush=True)
            data=b"Fictional PLC minutes for local CI.\n"
            upload={"resource_id":card_id,"file_name":"minutes.txt","mime_type":"text/plain","file_bytes":data}
            rejected("upload",parent,unit,**upload)
            rejected("upload",foreign,unit,**upload)
            rejected("upload",admin,unit,**{**upload,"file_name":"forged.pdf","mime_type":"application/pdf"})
            try:
                require(json.loads(success("upload",admin,unit,**upload))=={"uploaded":True},"Upload response differs")
            except RuntimeError:
                # This database contains only the fictional CI fixture. Emit
                # counts and equality checks, not filenames, object keys or bytes.
                diagnostic=sql("""select json_build_object(
                  'pending_reservations',count(*) filter(where f.state='pending'),
                  'stored_objects',count(o.id),
                  'matching_mime',count(*) filter(where o.metadata->>'mimetype'=f.mime_type),
                  'valid_size',count(*) filter(where coalesce(o.metadata->>'size','') ~ '^[0-9]{1,7}$'))
                  from public.toolbox_resource_files f left join storage.objects o
                  on o.bucket_id='basecamp-resource-files' and o.name=f.object_name;""","upload diagnostic")
                print("Fictional upload diagnostic: "+diagnostic,flush=True)
                raise
            files=query("toolbox_resource_files",admin,select="id,object_name,state,size_bytes",resource_id="eq."+card_id)
            require(len(files)==1 and files[0]["state"]=="ready" and files[0]["size_bytes"]==len(data),"Actual Storage object metadata not verified")
            file_id=uid(files[0]["id"]); path=files[0]["object_name"]
            require(path==unit+"/"+card_id+"/"+file_id,"Unexpected object key")
            require(success("download",admin,unit,file_id=file_id)==data,"Admin download byte mismatch")
            require(success("download",parent,unit,file_id=file_id)==data,"Authorized parent download byte mismatch")
            print("PASS: real native upload and authorized administrator/parent byte downloads.",flush=True)
            for token in (leader,foreign,outside,None):
                rejected("download",token,unit,file_id=file_id)
            require(query("toolbox_resource_files",foreign,select="id",resource_id="eq."+card_id)==[],"Cross-unit metadata leak")
            for token in (parent,admin,None):
                denied("/storage/v1/object/authenticated/"+BUCKET+"/"+path,token=token)
                denied("/storage/v1/object/sign/"+BUCKET+"/"+path,"POST",token,{"expiresIn":3600})
            denied("/storage/v1/object/public/"+BUCKET+"/"+path)
            denied("/storage/v1/object/"+BUCKET+"/"+path,"POST",admin,raw=data,ctype="text/plain")
            rejected("delete",parent,unit,file_id=file_id)
            rejected("delete",foreign,unit,file_id=file_id)
            # Verify revocation through the existing real resource visibility API.
            card=save(admin,unit,"Fictional uploaded documents","native-upload",["parent"],resource=card_id,version=card["version"],hidden=True)
            require(query("toolbox_resource_files",parent,select="id",id="eq."+file_id)==[],"PostgREST still exposes hidden file")
            rejected("download",parent,unit,file_id=file_id)
            print("PASS: real PostgREST and Edge both revoke access to hidden files.",flush=True)
            card=save(admin,unit,"Fictional uploaded documents","native-upload",["parent"],resource=card_id,version=card["version"])
            require(success("download",parent,unit,file_id=file_id)==data,"Restored visibility not honored")
            # Fill only fictional reservation metadata, not 250 MB of objects.
            # This tests the real HTTP upload gate without wasting disk/bandwidth.
            actor=users["admin"][0]
            sql("insert into public.toolbox_resource_files(unit_id,resource_id,file_name,mime_type,size_bytes,created_by) "
                "select "+quote(unit)+","+quote(card_id)+",'quota-fixture.txt','text/plain',5000000,"+quote(actor)+" from generate_series(1,50);","quota fixture")
            rejected("upload",admin,unit,**upload)
            require(len(query("toolbox_resource_files",admin,select="id",resource_id="eq."+card_id))==51,"Rejected upload unexpectedly created a reservation")
            sql("delete from public.toolbox_resource_files where resource_id="+quote(card_id)+" and state='pending' and file_name='quota-fixture.txt';","remove fictional reservations")
            require(json.loads(success("delete",admin,unit,file_id=file_id))=={"removed":True},"Delete response differs")
            require(query("toolbox_resource_files",admin,select="id",resource_id="eq."+card_id)==[],"File metadata remained after removal")
            denied("/storage/v1/object/authenticated/"+BUCKET+"/"+path,token=service)
            rejected("download",parent,unit,file_id=file_id)
            print("PASS: real Storage bytes, restrictive policies, signed URL denial, audience revocation, quota and verified removal.",flush=True)
            # Test the raw binary transport against the actual Edge runtime
            # at the exact maximum and one byte above it.
            boundary=b"x"*MAX
            boundary_upload={**upload,"file_name":"boundary.txt","file_bytes":boundary}
            try:
                require(json.loads(success("upload",admin,unit,**boundary_upload))=={"uploaded":True},"Maximum size upload rejected")
            except RuntimeError:
                # Capture the failure before terminating the serve process;
                # earlier CI destroyed the runtime before collecting its logs.
                capture_diagnostics(baseline,log,"maximum upload failure")
                print("Boundary database state: "+sql("""select json_build_object(
                  'pending',count(*) filter(where f.state='pending'),
                  'ready',count(*) filter(where f.state='ready'),
                  'stored_objects',count(o.id),
                  'stored_at_limit',count(*) filter(where o.metadata->>'size'='5000000'))
                  from public.toolbox_resource_files f left join storage.objects o
                  on o.bucket_id='basecamp-resource-files' and o.name=f.object_name;""","boundary state"),flush=True)
                # Independent real Edge Runtime parser probe. Never treat a
                # successful diagnostic as a passing production-function test.
                try:
                    meta=json.dumps({"file_name":"boundary.txt","mime_type":"text/plain"}).encode()
                    frame=len(meta).to_bytes(4,"big")+meta+boundary
                    status,body=request("/functions/v1/document-boundary-probe","POST",service,raw=frame,ctype="application/octet-stream")
                    verified=status==200 and json.loads(body)=={"size":MAX,"valid":True}
                    print("Independent gateway/parser probe: HTTP "+str(status)+", verified="+str(verified),flush=True)
                    # Probe direct local Storage multipart transport using a
                    # new reservation, not the original failed reservation.
                    reserved=rpc("reserve_toolbox_resource_file",admin,{"p_unit_id":unit,"p_card_id":card_id,"p_name":"storage-probe.txt","p_mime":"text/plain"})
                    object_name=reserved["object_name"]
                    require(object_name==unit+"/"+card_id+"/"+uid(reserved["id"]),"Invalid diagnostic reservation")
                    multipart_boundary="basecamp-diagnostic-"+secrets.token_hex(12)
                    prefix=("--"+multipart_boundary+"\r\nContent-Disposition: form-data; name=\"cacheControl\"\r\n\r\n0\r\n--"+multipart_boundary+"\r\nContent-Disposition: form-data; name=\"\"; filename=\"resource\"\r\nContent-Type: text/plain\r\n\r\n").encode()
                    suffix=("\r\n--"+multipart_boundary+"--\r\n").encode()
                    direct_status,_=request("/storage/v1/object/"+BUCKET+"/"+object_name,"POST",service,raw=prefix+boundary+suffix,ctype="multipart/form-data; boundary="+multipart_boundary)
                    print("Independent exact-limit Storage multipart probe: HTTP "+str(direct_status),flush=True)
                    if 200<=direct_status<300:
                        finalized=rpc("finish_toolbox_resource_file",admin,{"p_unit_id":unit,"p_file_id":reserved["id"]})
                        print("Independent Storage size verified="+str(finalized.get("state")=="ready" and finalized.get("size_bytes")==MAX),flush=True)
                except (RuntimeError,ValueError,URLError,TimeoutError,ConnectionError,KeyError):
                    print("Independent diagnostic probe could not complete.",flush=True)
                capture_diagnostics(baseline,log,"independent boundary probes")
                raise
            boundary_rows=query("toolbox_resource_files",admin,select="id,size_bytes,state",resource_id="eq."+card_id,file_name="eq.boundary.txt")
            require(len(boundary_rows)==1 and boundary_rows[0]["state"]=="ready" and boundary_rows[0]["size_bytes"]==MAX,"Maximum size reservation not finalized")
            boundary_id=uid(boundary_rows[0]["id"])
            require(success("download",parent,unit,file_id=boundary_id)==boundary,"Maximum size download byte mismatch")
            status,response=action("upload",admin,unit,**{**upload,"file_bytes":b"x"*(MAX+1)})
            require(status in (400,413),f"Oversized file must be rejected cleanly, not crash the gateway ({status})")
            require(success("download",parent,unit,file_id=boundary_id)==boundary,"Oversized upload affected authorized download")
            require(len(query("toolbox_resource_files",admin,select="id",resource_id="eq."+card_id))==1,"Boundary rejection created a reservation")
            require(json.loads(success("delete",admin,unit,file_id=boundary_id))=={"removed":True},"Maximum size cleanup failed")
            require(query("toolbox_resource_files",admin,select="id",resource_id="eq."+card_id)==[],"Boundary cleanup left file records")
            print("PASS: exact 5 MB upload/download, clean oversized rejection, and subsequent download.",flush=True)
            require(runtime_ids(baseline)==runtime and runtime_log.poll() is None,"Isolated Edge Runtime changed during integration test")
            failed=False
        finally:
            if failed:
                capture_diagnostics(baseline,log,"before isolated runtime shutdown")
            if runtime_log:
                runtime_log.terminate()
                try: runtime_log.wait(timeout=15)
                except subprocess.TimeoutExpired: runtime_log.kill();runtime_log.wait(timeout=10)
            if log:log.close()
            # Only the fresh temp project's stack is stopped; never --all.
            try: run(["supabase","stop","--no-backup"],cwd,timeout=120)
            except Exception: print("Local stack cleanup failed; disposable runner will be removed.",flush=True)

if __name__=="__main__":
    main()
