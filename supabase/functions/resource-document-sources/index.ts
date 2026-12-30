import { withBasecampCors } from "../_shared/basecamp_cors.ts";
import { parseFolder, listFolder, selectVerifiedUnitAccount, googleToken, visibleNavigationFolder, driveConnectionStatus, DriveFolderAccessError, parseFolderPath, listNavigationFolder, visibleStructuredDocument, visibleGoogleDocument, parseGoogleDocument, exportStructuredDocument, exportGoogleDocumentPdf, exportGoogleDocumentHtmlZip, structuredDocumentTextAllowed, scanDashboardNewestFile } from "./drive.ts";
import { validateFile, readBounded, readDocumentUpload, maxBytes, maxMetadataBytes, allowedMimes } from "./files.ts";
import { parseServiceAccountJson, encryptServiceAccount, decryptServiceAccount } from "./credentials.ts";
import { featureFolderOperation, FeatureFolderError } from "./feature_folders.ts";
import {historianOperation} from "./historian_operations.ts";
import {HistorianDriveError} from "./historian_drive.ts";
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
  let input: {action:string;unit_id:string;resource_id:string;file_id:string;file_name:string;mime_type:string;button_id:string;folder_path:string[];document_id:string;event_key:string;credential_json:unknown;feature_code:string;folder_url:string;expected_version:unknown;record_id:string;operation_id:string;history:unknown;from_date:string;to_date:string};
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
   const folderPath=parseFolderPath(fields.folder_path);
   if(folderPath===null)throw Error();
   input={action:stringField("action"),unit_id:stringField("unit_id"),resource_id:stringField("resource_id"),
     file_id:stringField("file_id"),file_name:stringField("file_name"),mime_type:stringField("mime_type"),button_id:stringField("button_id"),document_id:stringField("document_id"),event_key:stringField("event_key"),folder_path:folderPath,credential_json:fields.credential_json,feature_code:stringField("feature_code"),folder_url:stringField("folder_url"),expected_version:fields.expected_version,record_id:stringField("record_id"),operation_id:stringField("operation_id"),history:fields.history,from_date:stringField("from_date"),to_date:stringField("to_date")};
   if(binary!==(input.action==="upload")||!uuid.test(input.unit_id)||!["capabilities","drive-status","credential-upload","credential-verify","list","upload","download","delete","list-navigation-folder","read-navigation-document","read-navigation-pdf","poc-read-navigation-html","dashboard-newest-file","dashboard-folder-tree","feature-folder-status","feature-folder-verify","feature-folder-save","historian-list","historian-attendance-options","historian-read","historian-view","historian-save","historian-trash","historian-recover","historian-sync-attendance","historian-sync-deferred"].includes(input.action)||
      ["list","upload"].includes(input.action)&&!uuid.test(input.resource_id)||
      ["list-navigation-folder","read-navigation-document","read-navigation-pdf","poc-read-navigation-html","dashboard-newest-file","dashboard-folder-tree"].includes(input.action)&&!uuid.test(input.button_id)||
      ["download","delete"].includes(input.action)&&!uuid.test(input.file_id)||["feature-folder-save","feature-folder-verify"].includes(input.action)&&typeof fields.folder_url!=="string")throw Error();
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
  async function documentLayout(){
   if(!input.event_key)return rpc("get_toolbox_admin_navigation_layout",{p_unit_id:input.unit_id,p_edit:false});
   if(input.event_key.length>2000)throw new DocumentOperationRejected();
   const event=await rpc("get_toolbox_event_information",{p_unit_id:input.unit_id,p_event_key:input.event_key});
   return {revision:event.version,items:[{sections:[{buttons:event.packing_document?[event.packing_document]:[]}]}]};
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
  const encryptionKey=Deno.env.get("RESOURCE_DRIVE_ENCRYPTION_KEY")||"";
  async function storedDriveCredential(){
   const res=await fetcher(api+"/rest/v1/toolbox_drive_credentials?"+new URLSearchParams({select:"unit_id,credential_ciphertext,credential_iv,status,service_account_email",unit_id:"eq."+input.unit_id}),{headers:privileged});
   if(res.status===404)return null; // Legacy-only deployments have not created the credential table yet.
   if(!res.ok)throw Error("Credential storage unavailable");
   const rows=await res.json();return Array.isArray(rows)&&rows.length===1?rows[0]:null;
  }
  async function saveDriveCredential(account:ReturnType<typeof parseServiceAccountJson>,status:"pending"|"verified"){
   const encrypted=await encryptServiceAccount(account,encryptionKey);
   const res=await fetcher(api+"/rest/v1/toolbox_drive_credentials?on_conflict=unit_id",{method:"POST",headers:{...privileged,Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify({
    unit_id:input.unit_id,credential_ciphertext:encrypted.ciphertext,credential_iv:encrypted.iv,status,service_account_email:account.client_email,updated_by:id,updated_at:new Date().toISOString()
   })});
   if(!res.ok)throw Error("Credential storage unavailable");
  }
  const getAccount=async()=>{
   const stored=await storedDriveCredential();
   if(stored)return stored.status==="verified"?await decryptServiceAccount(stored.credential_ciphertext,stored.credential_iv,encryptionKey):null;
   return selectVerifiedUnitAccount(Deno.env.get("RESOURCE_DRIVE_ACCOUNTS"),Deno.env.get("RESOURCE_DRIVE_VERIFIED_UNITS"),input.unit_id);
  };
  stage=input.action;
  if(input.action.startsWith("historian-")){
   try{return reply(await historianOperation({input,actor:id,api,headers:privileged,fetcher,getAccount,authorizeSync:async(attendanceId)=>{const a=await rpc("get_toolbox_attendance_access",{p_unit_id:input.unit_id});if(a?.can_edit!==true)return false;const r=await rpc("get_toolbox_attendance_record",{p_unit_id:input.unit_id,p_id:attendanceId});return !!r?.id&&(a.unit_edit===true||r.roster?.some((x:any)=>x.can_edit===true));},authorize:async()=>{const a=await rpc("get_toolbox_historian_access",{p_unit_id:input.unit_id});return Number.isInteger(a?.level)&&a.level>=0&&a.level<=3?a.level:0;}}));}
   catch(e){if(e instanceof HistorianDriveError)return reply({error:e.message},e.status);throw e;}
  }
  if(input.action.startsWith("feature-folder-")){
   try{return reply(await featureFolderOperation({action:input.action,unit:input.unit_id,actor:id,feature:input.feature_code,url:input.folder_url,expected:input.expected_version,api,headers:privileged,fetcher,authorize:async()=>{const state=await rpc("get_toolbox_unit_admin_permissions",{p_unit_id:input.unit_id});return state?.site_admin===true&&state?.can_edit===true;},getAccount}));}
   catch(e){if(e instanceof FeatureFolderError)return reply({error:e.message},e.status);if(e instanceof DriveFolderAccessError)return reply({error:"Folder inaccessible"},403);throw e;}
  }
  if(input.action==="credential-upload"||input.action==="credential-verify"){
   const capabilities=await rpc("get_toolbox_document_source_capabilities",{p_unit_id:input.unit_id});
   if(capabilities?.connected_folder!==true)return reply({error:"Administrator access required"},403);
   if(!encryptionKey)return reply({error:"Credential storage is not configured"},503);
   if(input.action==="credential-upload"){
    const account=parseServiceAccountJson(input.credential_json);
    await saveDriveCredential(account,"pending");
    return reply({status:"unverified_unit",service_account_email:account.client_email});
   }
   const stored=await storedDriveCredential();
   if(!stored)return reply({error:"No pending credential to verify"},404);
   const account=await decryptServiceAccount(stored.credential_ciphertext,stored.credential_iv,encryptionKey);
   try{await googleToken(account,fetcher);}catch{return reply({status:"authentication_failed",service_account_email:account.client_email},200);}
   await saveDriveCredential(account,"verified");
   return reply({status:"connected",service_account_email:account.client_email});
  }
  if(input.action==="drive-status"){
   const data=await rpc("get_toolbox_document_source_capabilities",{p_unit_id:input.unit_id});
   if(data?.connected_folder!==true)return reply({error:"Administrator access required"},403);
   const stored=await storedDriveCredential();
   if(stored){
    if(stored.status!=="verified")return reply({status:"unverified_unit",service_account_email:stored.service_account_email});
    try{const account=await decryptServiceAccount(stored.credential_ciphertext,stored.credential_iv,encryptionKey);await googleToken(account,fetcher);return reply({status:"connected",service_account_email:account.client_email});}
    catch{return reply({status:"authentication_failed",service_account_email:stored.service_account_email});}
   }
   return reply(await driveConnectionStatus(Deno.env.get("RESOURCE_DRIVE_ACCOUNTS"),Deno.env.get("RESOURCE_DRIVE_VERIFIED_UNITS"),input.unit_id,fetcher));
  }
  if(input.action==="capabilities"){
   const data=await rpc("get_toolbox_document_source_capabilities",{p_unit_id:input.unit_id});
   if(data?.native_upload!==true)return reply({error:"Administrator access required"},403);
   // Verify the real private bucket, not just the presence of database code.
   const res=await fetcher(api+"/storage/v1/bucket/"+bucket,{headers:privileged});
   let storageReady=false;
   if(res.ok){const b=await res.json();storageReady=b.id===bucket&&b.public===false&&b.file_size_limit===maxBytes&&Array.isArray(b.allowed_mime_types)&&JSON.stringify([...b.allowed_mime_types].sort())===JSON.stringify(allowedMimes);}
   return reply({native_upload:storageReady,connected_folder:!!(await getAccount())});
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
  if(input.action==="read-navigation-pdf"||input.action==="poc-read-navigation-html"){
   const html=input.action==="poc-read-navigation-html";
   // Local/disposable experiment only; absent configuration fails closed.
   if(html&&Deno.env.get("GOOGLE_DOCS_HTML_POC")!=="true")return reply({error:"Experiment disabled"},404);
   const exportDocument=html?exportGoogleDocumentHtmlZip:exportGoogleDocumentPdf;
   const contentType=html?"application/zip":"application/pdf";
   const visible=documentLayout;
   const before=await visible();
   let doc=parseGoogleDocument("");
   const folder=visibleNavigationFolder(before,input.button_id);
   if(folder){
    if(!/^[A-Za-z0-9_-]{10,200}$/.test(input.document_id))return reply({error:"Document unavailable"},404);
    const account=await getAccount();if(!account)return reply({error:"Document connection not configured",code:"drive_not_ready"},503);
    let token:string;try{token=await googleToken(account,fetcher,true);}catch{return reply({error:"Google Drive authentication failed",code:"drive_authentication_failed"},502);}
    let entries:Awaited<ReturnType<typeof listFolder>>;
    try{entries=await listNavigationFolder(folder,input.folder_path,token,fetcher);}catch(error){if(error instanceof DriveFolderAccessError)return reply({error:"Google Drive folder inaccessible",code:"drive_folder_inaccessible"},403);throw error;}
    const child=entries.find(f=>f.id===input.document_id&&f.mime_type==="application/vnd.google-apps.document");
    if(!child)return reply({error:"Document unavailable"},404);
    const u=new URL(child.url),key=u.searchParams.get("resourcekey");
    doc={id:child.id,resourceKey:key};
    const data=await exportDocument(doc,token,fetcher);
    const after=await visible(),latestFolder=visibleNavigationFolder(after,input.button_id);
    if(!latestFolder||latestFolder.id!==folder.id||latestFolder.resourceKey!==folder.resourceKey||after.revision!==before.revision)return reply({error:"Folder changed; refresh"},409);
    let latest:Awaited<ReturnType<typeof listFolder>>;
    try{latest=await listNavigationFolder(latestFolder,input.folder_path,token,fetcher);}catch{return reply({error:"Folder changed; refresh"},409);}
    if(!latest.some(f=>f.id===input.document_id&&f.mime_type==="application/vnd.google-apps.document"))return reply({error:"Document changed; refresh"},409);
    return new Response(data,{headers:{...cors,"Content-Type":contentType,"Content-Disposition":html?"attachment":"inline","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}});
   }
   doc=visibleGoogleDocument(before,input.button_id);
   if(!doc||!doc.id||input.document_id!==doc.id)return reply({error:"Document unavailable"},404);
   const account=await getAccount();if(!account)return reply({error:"Document connection not configured",code:"drive_not_ready"},503);
   let token:string;try{token=await googleToken(account,fetcher,true);}catch{return reply({error:"Google Drive authentication failed",code:"drive_authentication_failed"},502);}
   const data=await exportDocument(doc,token,fetcher);
   const after=await visible(),latest=visibleGoogleDocument(after,input.button_id);
   if(!latest||latest.id!==doc.id||latest.resourceKey!==doc.resourceKey||after.revision!==before.revision)return reply({error:"Document changed; refresh"},409);
   return new Response(data,{headers:{...cors,"Content-Type":contentType,"Content-Disposition":html?"attachment":"inline","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}});
  }
  if(input.action==="read-navigation-document"){
   const visible=documentLayout;
   const before=await visible(),doc=visibleStructuredDocument(before,input.button_id);
   if(!doc)return reply({error:"Document unavailable"},404);
   // The existing bylaws archive is already an authorized, unit-scoped text
   // source. Reuse it only for the exact configured source document.
   const snapshot=await getRow("toolbox_bylaws",{select:"source_url,body_text",unit_id:"eq."+input.unit_id});
   let text:string,format="plain";
   if(snapshot&&parseGoogleDocument(snapshot.source_url)?.id===doc.id&&typeof snapshot.body_text==="string"){
    text=snapshot.body_text;
   }else{
    const account=await getAccount();
    if(!account)return reply({error:"Document connection not configured",code:"drive_not_ready"},503);
    try{({text,format}=await exportStructuredDocument(doc,await googleToken(account,fetcher,true),fetcher));}
    catch{return reply({error:"Google document inaccessible",code:"drive_document_inaccessible"},403);}
   }
   if(!structuredDocumentTextAllowed(text))return reply({error:"Document is empty or too large"},422);
   const after=await visible(),latest=visibleStructuredDocument(after,input.button_id);
   if(!latest||latest.id!==doc.id||latest.resourceKey!==doc.resourceKey||after.revision!==before.revision)return reply({error:"Document changed; refresh"},409);
   return reply({text,format});
  }
  if(input.action==="dashboard-newest-file"||input.action==="dashboard-folder-tree"){
   const admin=input.action==="dashboard-folder-tree";
   const read=()=>rpc("get_toolbox_admin_navigation_layout",{p_unit_id:input.unit_id,p_edit:admin});
   const locate=(layout:unknown,member:boolean)=>{
    const items=(layout as {items?:unknown})?.items;if(!Array.isArray(items))return null;
    for(const item of items){if(!item||item.hidden===true||!Array.isArray(item.sections))continue;
     for(const section of item.sections){if(!section||section.hidden===true||!Array.isArray(section.buttons))continue;
      for(const button of section.buttons)if(button?.id===input.button_id&&(!member||button.hidden!==true))return button;
     }
    }return null;
   };
   const before=await read(),button=locate(before,!admin);
   const folder=visibleNavigationFolder(before,input.button_id,admin);
   const exclusions=button?.dashboardExcludedFolders;
   const excluded=Array.isArray(exclusions)&&exclusions.length<=200&&exclusions.every((value:unknown)=>typeof value==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(value))?new Set(exclusions as string[]):new Set<string>();
   if(!folder||button.dashboard!==true||admin&&button.kind!=="google-folder"||!admin&&button.dashboardOpenBehavior!=="newest-file"||
      !admin&&!Array.isArray(exclusions)||Array.isArray(exclusions)&&(exclusions.length>200||exclusions.some((value:unknown)=>typeof value!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(value))))
    return reply({error:"Dashboard folder unavailable"},404);
   const account=await getAccount();if(!account)return reply({error:"Folder connection not configured",code:"drive_not_ready"},503);
   let token:string;try{token=await googleToken(account,fetcher);}catch{return reply({error:"Google Drive authentication failed",code:"drive_authentication_failed"},502);}
   if(admin){
    const tree:{id:string;name:string;depth:number}[]=[],visited=new Set<string>([folder.id]);
    const walk=async(current:typeof folder,depth:number,parent?:string):Promise<void>=>{
     if(depth>8||tree.length>=200)throw Error("Folder tree limit");
     const children=await listFolder(current,token,fetcher,true,parent);
     for(const child of children)if(child.mime_type==="application/vnd.google-apps.folder"){
      if(visited.has(child.id))throw Error("Folder loop");visited.add(child.id);
      tree.push({id:child.id,name:child.name,depth});
      const next=parseFolder(child.url);if(!next)throw Error("Invalid child folder");
      await walk(next,depth+1,current.id);
     }
    };
    try{await walk(folder,0);return reply({folders:tree});}
    catch(error){if(error instanceof DriveFolderAccessError)return reply({error:"Google Drive folder inaccessible",code:"drive_folder_inaccessible"},403);throw error;}
   }
   const include=button.dashboardIncludeSubfolders===true;
   let newest;
   try{newest=await scanDashboardNewestFile(folder,token,fetcher,include,excluded);}catch(error){
    if(error instanceof DriveFolderAccessError)return reply({error:"Google Drive folder inaccessible",code:"drive_folder_inaccessible"},403);
    throw error;
   }
   const after=await read(),current=locate(after,true);
   if(!current||current.kind!=="google-folder"||current.target!==button.target||current.dashboard!==true||
      current.dashboardOpenBehavior!=="newest-file"||current.dashboardIncludeSubfolders!==include||
      JSON.stringify(current.dashboardExcludedFolders)!==JSON.stringify(button.dashboardExcludedFolders)||after.revision!==before.revision)
    return reply({error:"Dashboard button changed; refresh"},409);
   return reply({file:newest?{id:newest.id,name:newest.name,url:newest.url,mime_type:newest.mime_type,created_time:newest.created_time,modified_time:newest.modified_time,folder_path:newest.folder_path}:null});
  }
  if(input.action==="list-navigation-folder"){
   // Member-mode RPC applies unit, page, section and button audiences using
   // the signed-in caller, not the privileged Google or Supabase identity.
   const visible=async()=>rpc("get_toolbox_admin_navigation_layout",{p_unit_id:input.unit_id,p_edit:false});
   const before=await visible(),folder=visibleNavigationFolder(before,input.button_id),account=await getAccount();
   if(!folder)return reply({error:"Folder unavailable"},404);
   if(!account)return reply({error:"Folder connection not configured",code:"drive_not_ready"},503);
   let token:string;
   try{token=await googleToken(account,fetcher);}catch{return reply({error:"Google Drive authentication failed",code:"drive_authentication_failed"},502);}
   let files:Awaited<ReturnType<typeof listFolder>>;
   try{files=await listNavigationFolder(folder,input.folder_path,token,fetcher);}catch(error){
    if(error instanceof DriveFolderAccessError)return reply({error:"Google Drive folder inaccessible",code:"drive_folder_inaccessible"},403);
    throw error;
   }
   const after=await visible(),latest=visibleNavigationFolder(after,input.button_id);
   if(!latest||latest.id!==folder.id||latest.resourceKey!==folder.resourceKey||after.revision!==before.revision)return reply({error:"Folder changed; refresh"},409);
   return reply({files});
  }
  async function getCard(){
   return getRow("toolbox_resources",{select:"id,unit_id,card_type,url,version",id:"eq."+input.resource_id,unit_id:"eq."+input.unit_id,card_type:"eq.connected-folder"});
  }
  const card=await getCard();if(!card)return reply({error:"Resource unavailable"},404);
  const folder=parseFolder(card.url),account=await getAccount();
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
