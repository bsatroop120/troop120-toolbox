import {historianOperation} from "./historian_operations.ts";
function assert(ok:unknown,msg="assertion failed"):asserts ok{if(!ok)throw Error(msg);}
const unit="00000000-0000-4000-8000-000000000001",rid="00000000-0000-4000-8000-000000000002",actor="00000000-0000-4000-8000-000000000003",op="00000000-0000-4000-8000-000000000004",attendanceId="00000000-0000-4000-8000-000000000005";
const rootId="historyroot000",yearId="historyyear000",docId="historydoc000",driveId="sharedrive000",fm="application/vnd.google-apps.folder",dm="application/vnd.google-apps.document";
const marker="basecamp_historian_operation_"+op.replace(/-/g,"");
const meta={title:"Test Camp",starts_at:"2025-02-01T13:00:00Z",ends_at:"2025-02-01T14:00:00Z",location:"",category:"Campout",tags:[],album_links:[],attendance_id:attendanceId,attendance_version:1,attendance_unavailable:false,scout_count:1,adult_count:null,status:"published"};
const key=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
const private_key="-----BEGIN PRIVATE KEY-----\n"+btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8",key.privateKey))))+"\n-----END PRIVATE KEY-----";
const account={type:"service_account",client_email:"unit@fixture.iam.gserviceaccount.com",private_key} as const;
function fixture(){
 const state={level:2,row:{...meta,id:rid,unit_id:unit,calendar_event_key:null,folder_id:rootId,version:1,state:"ready",file_id:docId,google_revision:"base",pending_operation:op,operation_kind:"save",pending_metadata:meta,pending_base_revision:"base",attendance_dirty:false} as any,revision:"written",namedRanges:{[marker]:{namedRanges:[{namedRangeId:"marker",ranges:[{startIndex:1,endIndex:2}]}]},basecamp_historian_attendance:{namedRanges:[{namedRangeId:"attendance",ranges:[{startIndex:10,endIndex:25}]}]},basecamp_historian_narrative:{namedRanges:[{namedRangeId:"narrative",ranges:[{startIndex:60,endIndex:100}]}]}} as any,blank:false,failFinish:false,attendance:{id:attendanceId,event_date:"2025-02-01",version:1,attendees:[{member_type:"youth",display_name:"Fictional Scout"}],adult_attendance_recorded:false} as any,requests:[] as {method:string;url:string;body:any}[]};
 const fetcher=async(url:string,opts:RequestInit={})=>{
  const u=new URL(url),method=opts.method||"GET",body=opts.body&&u.hostname!=="oauth2.googleapis.com"?JSON.parse(String(opts.body)):null;state.requests.push({method,url,body});
  const res=(data:unknown,status=200)=>Response.json(data,{status});
  if(u.hostname==="oauth2.googleapis.com")return res({access_token:"mock-token"});
  if(u.hostname==="api.fixture.invalid"){
   if(u.pathname.endsWith("/toolbox_google_feature_folders"))return res([{folder_id:rootId,resource_key:null,shared_drive:true}]);
   if(u.pathname.endsWith("/toolbox_historian_archive")){assert(u.searchParams.get("unit_id")==="eq."+unit);return res([state.row]);}
   assert(body.p_unit_id===unit,"unit scope");
   if(u.pathname.endsWith("/claim_toolbox_historian_recovery")){assert(body.p_operation===op);return res(state.row);}
   if(u.pathname.endsWith("/stage_toolbox_historian_operation")){assert(!("narrative" in body.p_metadata));state.row.pending_metadata=body.p_metadata;return res(true);}
   if(u.pathname.endsWith("/finish_toolbox_historian_operation")){assert(JSON.stringify(body.p_metadata)===JSON.stringify(state.row.pending_metadata),"staged metadata");if(state.failFinish){state.failFinish=false;return res({},503);}Object.assign(state.row,body.p_metadata,{pending_operation:null,pending_metadata:null,operation_kind:null,attendance_dirty:false,version:state.row.version+1,google_revision:body.p_google_revision});return res(state.row);}
   if(u.pathname.endsWith("/release_toolbox_historian_operation")){state.row.pending_operation=null;state.row.pending_metadata=null;return res(state.row);}
   if(u.pathname.endsWith("/get_historian_attendance_snapshot"))return res(state.attendance);
   if(u.pathname.endsWith("/list_toolbox_historian_attendance"))return res([{id:attendanceId,title:"Test Camp",event_date:"2025-02-01"}]);
   throw Error("Unexpected mocked RPC "+u.pathname);
  }
  if(u.hostname==="docs.googleapis.com"){
   if(u.pathname.endsWith(":batchUpdate")){assert(body.writeControl.requiredRevisionId===state.revision);assert(body.requests.filter((x:any)=>x.deleteContentRange).length===1);const cut=body.requests.find((x:any)=>x.deleteContentRange).deleteContentRange.range;assert(cut.startIndex===10&&cut.endIndex===25,"Narrative was touched");state.revision+="x";return res({documentId:docId});}
   return res({documentId:docId,revisionId:state.revision,namedRanges:state.namedRanges,body:{content:[{endIndex:state.blank?2:120}]}});
  }
  assert(u.hostname==="www.googleapis.com","unexpected network destination");
  const id=u.pathname.split("/").pop();
  if(id==="files")return res({files:[{id:yearId,name:"2025",mimeType:fm,driveId,parents:[rootId],appProperties:{basecampHistorianUnit:unit,basecampHistorianYear:"2025"},capabilities:{canAddChildren:true}}]});
  if(id===rootId)return res({id:rootId,mimeType:fm,driveId,capabilities:{canAddChildren:true}});
  if(id===yearId)return res({id:yearId,mimeType:fm,driveId,parents:[rootId],appProperties:{basecampHistorianUnit:unit,basecampHistorianYear:"2025"},capabilities:{canAddChildren:true}});
  if(id===docId)return res({id:docId,name:"2025-02-01 - Test Camp",mimeType:dm,driveId,parents:[yearId],appProperties:{basecampHistorianUnit:unit,basecampHistorianRecord:rid},capabilities:{canEdit:true,canTrash:true}});
  throw Error("Unexpected fake Drive request "+url);
 };
 const invoke=(action:string,record_id=rid,history:unknown=null)=>historianOperation({input:{action,unit_id:unit,record_id,operation_id:"",expected_version:state.row.version,history,from_date:"2025-02-01",to_date:"2025-02-01"},actor,api:"https://api.fixture.invalid",headers:{},fetcher,authorize:async()=>state.level,authorizeSync:async()=>true,getAccount:async()=>account});
 return {state,invoke};
}
Deno.test("recover committed document from durable metadata after reload without rewriting",async()=>{
 const f=fixture();const r=await f.invoke("historian-recover") as any;assert(r.recovered&&f.state.row.pending_operation===null);assert(f.state.row.version===2);assert(!f.state.requests.some(x=>x.url.includes(":batchUpdate")||x.method==="PATCH"),"Recovery renamed an already-saved document");
});
Deno.test("recover untouched draft; changed Google document fails closed",async()=>{
 const f=fixture();f.state.namedRanges={};f.state.row.version=0;f.state.blank=true;f.state.revision="base";const r=await f.invoke("historian-recover") as any;assert(r.needs_content&&f.state.row.pending_operation===null);assert(!f.state.requests.some(x=>x.method==="PATCH"||x.method==="DELETE"));
 const changed=fixture();changed.state.namedRanges={};let denied=false;try{await changed.invoke("historian-recover");}catch(e){denied=e instanceof Error&&e.message.includes("administrator review");}assert(denied&&changed.state.row.pending_operation===op);
 const viewer=fixture();viewer.state.level=1;let rejected=false;try{await viewer.invoke("historian-recover");}catch{rejected=true;}assert(rejected&&!viewer.state.requests.some(x=>x.method==="POST"));
});
Deno.test("deferred sync uses current attendance after interrupted prior write and never replaces narrative",async()=>{
 const f=fixture();f.state.row.operation_kind="attendance";f.state.row.attendance_dirty=true;f.state.failFinish=true;
 const first=await f.invoke("historian-sync-deferred") as any;assert(first.deferred&&f.state.row.pending_operation===op);
 f.state.attendance.version=2;f.state.attendance.attendees.push({display_name:"Fictional Adult",member_type:"adult"});f.state.attendance.adult_attendance_recorded=true;f.state.attendance.attendees.push({display_name:"Fictional Guest",member_type:"guest"});
 const second=await f.invoke("historian-sync-deferred") as any;assert(second.synchronized===1&&f.state.row.attendance_version===2&&f.state.row.adult_count===1&&f.state.row.guest_count===1&&f.state.row.pending_operation===null);
 const updates=f.state.requests.filter(x=>x.url.includes(":batchUpdate"));assert(updates.length===2&&JSON.stringify(updates[1].body).includes("Fictional Adult")&&JSON.stringify(updates[1].body).includes("Fictional Guest"));
 const viewer=fixture();viewer.state.level=1;let rejected=false;try{await viewer.invoke("historian-sync-deferred");}catch{rejected=true;}assert(rejected&&!viewer.state.requests.some(x=>x.method==="POST"));
});

Deno.test("existing-document save attaches before touching Drive and never creates a native document",async()=>{
 const f=fixture(),s=f.state;
 s.row={...s.row,version:0,state:"pending",file_id:null,pending_operation:null,pending_metadata:null,pending_base_revision:null,google_revision:null};
 let docMeta:any={id:docId,name:"Prepared Doc",mimeType:dm,parents:[yearId],capabilities:{canEdit:true,canRename:true}};
 let doc:any={documentId:docId,revisionId:"original",body:{content:[{endIndex:12}]},namedRanges:{}};
 let attached=false,placed=false,level=2,denyDocs=false,reservationError:string|null=null;
 const res=(data:unknown,status=200)=>Response.json(data,{status});
 const fetcher=async(url:string,opts:RequestInit={})=>{
  const u=new URL(url),method=opts.method||"GET",body=opts.body&&u.hostname!=="oauth2.googleapis.com"?JSON.parse(String(opts.body)):null;
  if(u.hostname==="oauth2.googleapis.com")return res({access_token:"mock-token"});
  if(u.hostname==="api.fixture.invalid"){
   if(u.pathname.endsWith("/toolbox_google_feature_folders"))return res([{folder_id:rootId,resource_key:null,shared_drive:false}]);
   if(u.pathname.endsWith("/toolbox_historian_archive"))return res(s.row?[s.row]:[]);
   if(u.pathname.endsWith("/profiles"))return res([{display_name:"Fictional Historian"}]);
   if(u.pathname.endsWith("/list_toolbox_historian_attendance"))return res([]);
   if(u.pathname.endsWith("/reserve_toolbox_historian_operation")){if(reservationError)return res({code:"P0001",message:reservationError},400);s.row.pending_operation=op;return res(s.row);}
   if(u.pathname.endsWith("/stage_toolbox_historian_operation")){s.row.pending_metadata=body.p_metadata;s.row.pending_base_revision=body.p_base_revision;return res(true);}
   if(u.pathname.endsWith("/attach_toolbox_historian_document")){attached=true;s.row.file_id=body.p_file_id;return res(true);}
   if(u.pathname.endsWith("/finish_toolbox_historian_operation")){Object.assign(s.row,body.p_metadata,{pending_operation:null,version:1,google_revision:body.p_google_revision,state:"ready"});return res(s.row);}
  }
  if(u.hostname==="docs.googleapis.com"){
   if(denyDocs)return res({error:{details:[{reason:"SERVICE_DISABLED"}]}},403);
   if(method==="POST"){
    assert(attached,"Drive write before index association");assert(body.writeControl.requiredRevisionId==="original");
    assert(!body.requests.some((x:any)=>x.deleteContentRange),"Original content overwritten");
    const insert=body.requests.find((x:any)=>x.insertText).insertText;assert(insert.location.index===11);assert(insert.text.includes("Prepared by: Fictional Historian")&&insert.text.includes("Attendance not recorded"));
    placed=true;doc={...doc,revisionId:"written",namedRanges:{[marker]:{},basecamp_historian_narrative:{namedRanges:[{ranges:[{startIndex:100,endIndex:101}]}]}},body:{content:[]}};
    return res({documentId:docId});
   }return res(doc);
  }
  const id=u.pathname.split("/").pop();
  if(id==="files"&&method==="POST")throw Error("Native file creation attempted");
  if(id===rootId)return res({id:rootId,mimeType:fm,capabilities:{canAddChildren:true}});
  if(id===yearId)return res({id:yearId,mimeType:fm,parents:[rootId]});
  if(id===docId){if(method==="PATCH"){assert(attached);docMeta={...docMeta,...body};}return res(docMeta);}
  throw Error("Unexpected request "+url);
 };
 const input={action:"historian-save",unit_id:unit,record_id:rid,operation_id:op,expected_version:0,history:{...meta,title:"Edited Report Title",original_event_name:"Test Camp",document_id:docId,calendar_event_key:null,attendance_id:null,status:"draft",narrative:["Visit"],google_revision:null},from_date:"",to_date:""};
 const invoke=()=>historianOperation({input,actor,api:"https://api.fixture.invalid",headers:{},fetcher,authorize:async()=>level,authorizeSync:async()=>false,getAccount:async()=>account});
 level=1;let denied=false;try{await invoke();}catch{denied=true;}assert(denied&&!attached);
 level=2;denyDocs=true;let blocked=false;try{await invoke();}catch(e){blocked=e instanceof Error&&e.message.includes("Enable the Google Docs API");}assert(blocked&&!attached&&!s.row.pending_operation,"Docs denial reserved a record");denyDocs=false;
 for(const [message,expected] of [["Select a past, non-canceled event from this unit","no longer eligible"],["A history record already references this calendar event","already has a history record"]]){reservationError=message;let rejected=false;try{await invoke();}catch(e){rejected=e instanceof Error&&e.message.includes(expected)&&e.message.includes("No history record was reserved");}assert(rejected&&!attached&&!s.row.pending_operation,"Calendar rejection was not actionable or touched Drive");}
 reservationError=null;const result=await invoke() as any;assert(attached&&placed&&result.document_id===docId&&result.version===1&&docMeta.name==="Test Camp"&&result.title==="Edited Report Title");
});

Deno.test("recover a first-save reservation before any revision was staged without touching Drive",async()=>{const f=fixture();f.state.row.version=0;f.state.row.pending_base_revision=null;f.state.namedRanges={};const result=await f.invoke("historian-recover") as any;assert(result.needs_content&&!f.state.row.pending_operation);assert(!f.state.requests.some(r=>r.url.includes("googleapis.com")&&r.method!=="GET"&&!r.url.includes("oauth2")));});

Deno.test("automatic attendance uses a unique matching title within the event dates and requires edit access",async()=>{const f=fixture();const a=await f.invoke("historian-attendance-options",rid,{title:" test camp ",attendance_id:null}) as any;assert(a.id===attendanceId&&a.attendees[0].display_name==="Fictional Scout");assert(await f.invoke("historian-attendance-options",rid,{title:"Other event",attendance_id:null})===null);f.state.level=1;let denied=false;try{await f.invoke("historian-attendance-options",rid,{title:"Test Camp",attendance_id:null});}catch{denied=true;}assert(denied);});
