import { withBasecampCors } from "../_shared/basecamp_cors.ts";
import { parseFolder, listFolder, selectVerifiedUnitAccount, googleToken, visibleNavigationFolder } from "./drive.ts";
import { config as driveConfig, start as driveStart, verifyState, exchange, refresh, revoke, identity, connected, type Connection } from "./oauth.ts";
import { visibleButton, resolvePreview, readPdf, approvalSignature, approvalCandidates } from "./oauth_access.ts";
import { validateFile, readBounded, readDocumentUpload, maxBytes, maxMetadataBytes, allowedMimes } from "./files.ts";
const cors={"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"private, no-store","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bucket="basecamp-resource-files";
class DocumentOperationRejected extends Error {}
Deno.serve(withBasecampCors(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors,status:204});
 if(req.method!=="POST")return reply({error:"Invalid method"},405);
 const bearer=req.headers.get("Authorization");
 if(!bearer?.startsWith("Bearer "))return reply({error:"Sign in required"},401);
 const api=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!api||!key||!secret)return reply({error:"Service unavailable"},503);
 const headers={Authorization:bearer,apikey:key,"Content-Type":"application/json"};
 const privileged={Authorization:"Bearer "+secret,apikey:secret,"Content-Type":"application/json"};
 const fetcher=(url:string,options:RequestInit={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
 let stage="authentication";
 try{
  const user=await fetcher(api+"/auth/v1/user",{headers});
  if(!user.ok)return reply({error:"Sign in required"},401);
  const id=(await user.json()).id;if(typeof id!=="string"||!uuid.test(id))return reply({error:"Sign in required"},401);
  stage="request";
  let input: {action:string;unit_id:string;resource_id:string;file_id:string;file_name:string;mime_type:string;button_id:string;drive_code:string;drive_state:string;drive_child:string;drive_signature:string;drive_decision:string};
  let uploadBytes:Uint8Array|null=null;
  try{
   const contentType=req.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
   const binary=contentType==="application/octet-stream";
   let fields:Record<string,unknown>;
   if(binary){
    const envelope=await readDocumentUpload(req);
    fields=envelope.fields;uploadBytes=envelope.data;
   }else{
    if(contentType!=="application/json")throw Error();
    const value:unknown=JSON.parse(await readBounded(req,maxMetadataBytes));
    if(!value||typeof value!=="object"||Array.isArray(value))throw Error();
    fields=value as Record<string,unknown>;
   }
   const stringField=(name:string)=>typeof fields[name]==="string"?fields[name] as string:"";
   input={action:stringField("action"),unit_id:stringField("unit_id"),resource_id:stringField("resource_id"),
     file_id:stringField("file_id"),file_name:stringField("file_name"),mime_type:stringField("mime_type"),button_id:stringField("button_id"),drive_code:stringField("drive_code"),drive_state:stringField("drive_state"),drive_child:stringField("drive_child"),drive_signature:stringField("drive_signature"),drive_decision:stringField("drive_decision")};
   if(binary!==(input.action==="upload")||!uuid.test(input.unit_id)||!["capabilities","list","upload","download","delete","list-navigation-folder","preview-navigation-file","preview-resource-file","drive-status","drive-start","drive-finish","drive-test","drive-disconnect","drive-resources","drive-approve"].includes(input.action)||
      ["list","upload","preview-resource-file"].includes(input.action)&&!uuid.test(input.resource_id)||
      ["list-navigation-folder","preview-navigation-file","drive-approve"].includes(input.action)&&!uuid.test(input.button_id)||
      ["download","delete"].includes(input.action)&&!uuid.test(input.file_id))throw Error();
  }catch{return reply({error:"Invalid request or file too large"},400);}
  async function rpc(name:string,params:Record<string,unknown>){
   const res=await fetcher(api+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify(params)});
   if(!res.ok){
    // Only a fixed SQLSTATE and status may be logged, never a database message,
    // identifier, token, request body or filename.
    let code="unknown";
    try{const error=await res.json();if(typeof error?.code==="string"&&/^[A-Z0-9]{5}$/.test(error.code))code=error.code;}catch{}
    console.warn("DOC_SOURCE_RPC:"+name+":"+res.status+":"+code);
    if(code==="P0001"||code==="42501"||code==="23514")throw new DocumentOperationRejected();
    throw Error("Operation unavailable");
   }
   return res.json();
  }
  async function getRow(table:string,query:Record<string,string>){
   const res=await fetcher(api+"/rest/v1/"+table+"?"+new URLSearchParams(query),{headers});
   if(!res.ok)throw Error("Resource unavailable");
   const rows=await res.json();return Array.isArray(rows)&&rows.length===1?rows[0]:null;
  }
  async function getFile(){
   return getRow("toolbox_resource_files",{select:"id,unit_id,resource_id,object_name,state,size_bytes,mime_type",unit_id:"eq."+input.unit_id,id:"eq."+input.file_id});
  }
  function verifiedPath(f:Record<string,unknown>){
   return f&&f.unit_id===input.unit_id&&typeof f.resource_id==="string"&&uuid.test(f.resource_id)&&
    typeof f.id==="string"&&uuid.test(f.id)&&f.object_name===input.unit_id+"/"+f.resource_id+"/"+f.id;
  }
  const getAccount=()=>selectVerifiedUnitAccount(Deno.env.get("RESOURCE_DRIVE_ACCOUNTS"),Deno.env.get("RESOURCE_DRIVE_VERIFIED_UNITS"),input.unit_id);
  stage=input.action;
  const driveSchemaReady=Deno.env.get("BASECAMP_DRIVE_OAUTH_SCHEMA_READY")==="true";
  const oauth=driveSchemaReady?await driveConfig(input.unit_id,key=>Deno.env.get(key)):null;
  // Credentials are read only through service-role-only RPCs. Never include
  // token-bearing database or Google responses in logs or client responses.
  async function serverRpc(name:string,params:Record<string,unknown>){
   const r=await fetcher(api+"/rest/v1/rpc/"+name,{method:"POST",headers:privileged,body:JSON.stringify(params)});
   if(!r.ok)throw Error("Drive connection unavailable");
   return r.json();
  }
  async function getConnection():Promise<Connection|null>{
   if(!driveSchemaReady)return null;
   const row=await serverRpc("read_toolbox_google_drive_connection",{p_unit:input.unit_id});
   if(row===null)return null;
   if(!row||!uuid.test(row.revision)||!((row.subject===null&&row.email===null&&row.refresh_token===null)||connected(row)))throw Error("Invalid connection");
   return row;
  }
  async function approvals(){
   if(!driveSchemaReady)return {};
   const row=await serverRpc("read_toolbox_google_drive_approvals",{p_unit:input.unit_id});
   if(!row||typeof row!=="object"||Array.isArray(row))throw Error("Invalid approval record");
   return row as Record<string,string>;
  }
  async function approved(layout:{revision?:unknown},button:{id:string;kind:string;target:string}){
   return (await approvals())[button.id]===await approvalSignature(layout,button);
  }
  async function checkDriveAdmin(){
   try{const a=await rpc("get_toolbox_unit_admin_permissions",{p_unit_id:input.unit_id});
    return a?.site_admin===true||a?.permissions?.settings===true&&a?.permissions?.resources===true;
   }catch{return false;}
  }
  if(input.action.startsWith("drive-")){
   if(!await checkDriveAdmin())return reply({error:"Unit administrator access required"},403);
   const current=await getConnection();
   const status=()=>({available:!!oauth,connected:connected(current),account:connected(current)?current.email:null});
   if(input.action==="drive-status")return reply(status());
   if(input.action==="drive-disconnect"){
    if(!connected(current))return reply({available:!!oauth,connected:false});
    const saved=await serverRpc("write_toolbox_google_drive_connection",{p_unit:input.unit_id,p_actor:id,p_expected:current.revision,p_subject:null,p_email:null,p_refresh:null});
    if(saved!==true)return reply({error:"Connection changed; refresh"},409);
    // Local authorization is removed immediately. Revoke at Google only if
    // the row is still disconnected; advise revocation in Google if it fails.
    const latest=await getConnection();
    const revoked=!connected(latest)&&await revoke(current,fetcher);
    return reply({available:!!oauth,connected:false,revoked});
   }
   if(!oauth)return reply({error:"Google Drive connection is not enabled"},503);
   if(input.action==="drive-resources"||input.action==="drive-approve"){
    if(!connected(current))return reply({error:"Connect Google Drive first"},409);
    const layout=await rpc("get_toolbox_admin_navigation_layout",{p_unit_id:input.unit_id,p_edit:true});
    const candidates=await approvalCandidates(layout);
    if(input.action==="drive-resources"){
     const saved=await approvals();
     if(!await checkDriveAdmin()||!await currentDrive(current.revision))return reply({error:"Connection changed; refresh"},409);
     return reply({resources:candidates.map(b=>({...b,approved:saved[b.id]===b.signature}))});
    }
    const candidate=candidates.find(b=>b.id===input.button_id);
    if(!candidate||candidate.signature!==input.drive_signature||!["approve","revoke"].includes(input.drive_decision))return reply({error:"Resource changed; refresh"},409);
    if(!await checkDriveAdmin())return reply({error:"Unit administrator access required"},403);
    const saved=await serverRpc("write_toolbox_google_drive_approval",{p_unit:input.unit_id,p_actor:id,p_expected:current.revision,p_button:candidate.id,p_signature:input.drive_decision==="approve"?candidate.signature:null});
    if(saved!==true)return reply({error:"Connection changed; refresh"},409);
    return reply({saved:true});
   }
   if(input.action==="drive-start"){
    if(req.headers.get("Origin")!=="https://troop120b.org")return reply({error:"Open the production site to connect Google Drive"},403);
    return reply({authorization_url:await driveStart(oauth,input.unit_id,id,current?.revision||null)});
   }
   if(input.action==="drive-test"){
    if(!connected(current))return reply({available:true,connected:false,healthy:false});
    const token=await refresh(oauth,current,fetcher);
    const account=await identity(token,fetcher);
    const latest=await getConnection();
    if(!await checkDriveAdmin()||latest?.revision!==current.revision||account.subject!==current.subject)return reply({error:"Connection changed; refresh"},409);
    return reply({...status(),healthy:true});
   }
   if(input.action==="drive-finish"){
    if(req.headers.get("Origin")!=="https://troop120b.org")return reply({error:"Open the production site to connect Google Drive"},403);
    const state=await verifyState(oauth,input.drive_state,input.unit_id,id,current?.revision||null);
    const account=await exchange(oauth,state,input.drive_code,fetcher);
    if(connected(current)&&current.subject!==account.subject)return reply({error:"Disconnect the existing account before connecting a different one"},409);
    if(!await checkDriveAdmin())return reply({error:"Unit administrator access required"},403);
    const saved=await serverRpc("write_toolbox_google_drive_connection",{p_unit:input.unit_id,p_actor:id,p_expected:current?.revision||null,p_subject:account.subject,p_email:account.email,p_refresh:account.refresh_token});
    if(saved!==true)return reply({error:"Connection changed; start again"},409);
    return reply({available:true,connected:true,account:account.email});
   }

  }
  async function driveAccess(){
   const connection=await getConnection();
   if(connected(connection)&&oauth)return {token:await refresh(oauth,connection,fetcher),revision:connection.revision,privatePreview:true};
   // A disconnected OAuth unit must not silently regain service-account
   // access. Only untouched legacy units can retain their old integration.
   const account=connection===null?getAccount():null;
   return account?{token:await googleToken(account,fetcher),revision:null,privatePreview:false}:null;
  }
  async function currentDrive(revision:string|null){
   if(!driveSchemaReady)return revision===null;
   const latest=await getConnection();
   return (latest?.revision||null)===revision;
  }
  if(input.action==="capabilities"){
   const data=await rpc("get_toolbox_document_source_capabilities",{p_unit_id:input.unit_id});
   if(data?.native_upload!==true)return reply({error:"Administrator access required"},403);
   // Verify the real private bucket, not just the presence of database code.
   const res=await fetcher(api+"/storage/v1/bucket/"+bucket,{headers:privileged});
   let storageReady=false;
   if(res.ok){const b=await res.json();storageReady=b.id===bucket&&b.public===false&&b.file_size_limit===maxBytes&&Array.isArray(b.allowed_mime_types)&&JSON.stringify([...b.allowed_mime_types].sort())===JSON.stringify(allowedMimes);}
   return reply({native_upload:storageReady,connected_folder:!!getAccount()});
  }
  if(input.action==="upload"){
   const data=uploadBytes;
   if(!data)return reply({error:"Invalid file or file exceeds 5 MB"},400);
   if(!validateFile(input.file_name,input.mime_type,data))return reply({error:"Unsupported or invalid file format"},400);
   stage="reservation";
   const f=await rpc("reserve_toolbox_resource_file",{p_unit_id:input.unit_id,p_card_id:input.resource_id,p_name:input.file_name,p_mime:input.mime_type});
   if(!verifiedPath(f)||f.resource_id!==input.resource_id||f.state!=="pending")throw Error("Invalid reservation");
   // Use the same multipart Blob upload shape as the official Storage SDK.
   // Raw text/plain bodies can be consumed by an HTTP content parser before
   // Storage receives the file stream. The explicit MIME belongs on the part.
   stage="storage_upload";
   const form=new FormData();
   form.append("cacheControl","0");
   form.append("",new Blob([data as Uint8Array<ArrayBuffer>],{type:input.mime_type}),"resource");
   const stored=await fetcher(api+"/storage/v1/object/"+bucket+"/"+f.object_name,{method:"POST",
    headers:{Authorization:privileged.Authorization,apikey:secret,"x-upsert":"false"},body:form});
   if(!stored.ok){console.warn("DOC_SOURCE_STORAGE_UPLOAD:"+stored.status);throw Error("Upload failed");}
   stage="finalization";
   const done=await rpc("finish_toolbox_resource_file",{p_unit_id:input.unit_id,p_file_id:f.id});
   if(done?.state!=="ready"||done.id!==f.id)throw Error("Upload not verified");
   return reply({uploaded:true});
  }
  if(input.action==="download"){
   const f=await getFile();
   if(!verifiedPath(f)||f.state!=="ready"||f.id!==input.file_id)return reply({error:"File unavailable"},404);
   const response=await fetcher(api+"/storage/v1/object/authenticated/"+bucket+"/"+f.object_name,{headers:privileged});
   if(!response.ok)throw Error("File unavailable");
   // Revalidate after the remote read, including revoked roles and moved cards.
   const data=await response.arrayBuffer();
   if(data.byteLength!==f.size_bytes||data.byteLength>maxBytes)throw Error("File integrity changed");
   const latest=await getFile();
   if(!verifiedPath(latest)||latest.state!=="ready"||latest.object_name!==f.object_name||latest.size_bytes!==f.size_bytes)return reply({error:"File unavailable"},404);
   return new Response(data,{headers:{...cors,"Content-Type":"application/octet-stream","Content-Disposition":"attachment","X-Content-Type-Options":"nosniff"}});
  }
  if(input.action==="delete"){
   const f=await rpc("delete_toolbox_resource_file",{p_unit_id:input.unit_id,p_file_id:input.file_id,p_complete:false});
   if(!verifiedPath(f)||f.id!==input.file_id||f.state!=="deleting")throw Error("Removal unavailable");
   const removed=await fetcher(api+"/storage/v1/object/"+bucket,{method:"DELETE",headers:privileged,body:JSON.stringify({prefixes:[f.object_name]})});
   if(!removed.ok)throw Error("Storage removal failed");
   const done=await rpc("delete_toolbox_resource_file",{p_unit_id:input.unit_id,p_file_id:input.file_id,p_complete:true});
   if(done?.removed!==true)throw Error("Removal not verified");
   return reply({removed:true});
  }
  // Legacy resource cards keep the provider-hosted reader until their
  // independent inherited audience approval can be reviewed and tested.
  if(input.action==="preview-resource-file"){
   const card=await getRow("toolbox_resources",{select:"id,unit_id,card_type",unit_id:"eq."+input.unit_id,id:"eq."+input.resource_id});
   if(!card||!["google-doc","link","connected-folder"].includes(card.card_type))return reply({error:"Resource unavailable"},404);
   return reply({mode:"provider"});
  }
  if(input.action==="list-navigation-folder"||input.action==="preview-navigation-file"){
   // Re-resolve the saved destination using the caller's member-view
   // projection, not a URL or a credential supplied by the browser.
   const visible=async()=>rpc("get_toolbox_admin_navigation_layout",{p_unit_id:input.unit_id,p_edit:false});
   const before=await visible(),button=visibleButton(before,input.button_id);
   if(!button)return reply({error:"Resource unavailable"},404);
   if(input.action==="preview-navigation-file"){
    const connection=await getConnection();
    if(!connected(connection)||!oauth){
     if(connection!==null)return reply({error:"Google Drive disconnected"},503);
     return reply({mode:"provider"});
    }
    if(!await approved(before,button))return reply({mode:"provider"});
    const token=await refresh(oauth,connection,fetcher);
    const ref=await resolvePreview(before,input.button_id,input.drive_child,token,fetcher);
    if(!ref)return reply({error:"This file is unavailable for private preview"},404);
    const bytes=await readPdf(ref,token,fetcher);
    const after=await visible(),latest=visibleButton(after,input.button_id);
    if(!latest||latest.kind!==button.kind||latest.target!==button.target||after.revision!==before.revision||!await currentDrive(connection.revision)||!await approved(after,latest))return reply({error:"Resource or connection changed; refresh"},409);
    if(bytes===null)return reply({mode:"provider-only"});
    return new Response(bytes as Uint8Array<ArrayBuffer>,{headers:{...cors,"Content-Type":"application/octet-stream","Content-Disposition":"attachment","X-Content-Type-Options":"nosniff"}});
   }
   const folder=visibleNavigationFolder(before,input.button_id);
   if(!folder)return reply({error:"Folder unavailable"},404);
   const connection=await getConnection();
   if(connected(connection)&&!await approved(before,button))return reply({error:"An administrator must approve this folder for private unit access"},403);
   const access=await driveAccess();
   if(!access)return reply({error:"Folder connection not configured"},503);
   const files=await listFolder(folder,access.token,fetcher);
   const after=await visible(),latest=visibleNavigationFolder(after,input.button_id);
   if(!latest||latest.id!==folder.id||latest.resourceKey!==folder.resourceKey||after.revision!==before.revision||!await currentDrive(access.revision)||access.privatePreview&&!await approved(after,button))return reply({error:"Folder or connection changed; refresh"},409);
   return reply({files,private_preview:access.privatePreview});
  }
  async function getCard(){
   return getRow("toolbox_resources",{select:"id,unit_id,card_type,url,version",id:"eq."+input.resource_id,unit_id:"eq."+input.unit_id,card_type:"eq.connected-folder"});
  }
  const card=await getCard();if(!card)return reply({error:"Resource unavailable"},404);
  const folder=parseFolder(card.url),account=getAccount();
  if(!folder||!account)return reply({error:"Folder connection not configured"},503);
  const token=await googleToken(account,fetcher);
  const files=await listFolder(folder,token,fetcher);
  const latest=await getCard();
  if(!latest||latest.url!==card.url||latest.version!==card.version)return reply({error:"Resource changed; refresh"},409);
  return reply({files});
 }catch(error){
  if(error instanceof DocumentOperationRejected)return reply({error:"Document access, capacity or current state does not permit this operation."},409);
  // A fixed operation-stage code helps troubleshoot the failing boundary
  // without revealing underlying SQL, credentials or user information.
  console.warn("DOC_SOURCE_STAGE:"+stage);
  return reply({error:"Document operation unavailable. Check access, file format, capacity or provider configuration.",code:stage},502);
 }
}));
