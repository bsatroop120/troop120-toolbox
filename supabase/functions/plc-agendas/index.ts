import {exportGoogleDocumentHtmlZip,exportGoogleDocumentPdf} from "../resource-document-sources/drive.ts";
import {unitPreviewToken} from "../_shared/document_export.ts";
import { withBasecampCors } from "../_shared/basecamp_cors.ts";
import { agendaYearMonth, archiveYears } from "./archive.ts";
import { type ParsedAgenda } from "./document_parser.ts";
import { AgendaReadError, readAgendaDocument } from "./drive_document.ts";
import { groupAgendaSections } from "./sections.ts";
// Read-only PLC agenda metadata and, for authorized PLC roles, document bodies.
// The configured folder and resource key are stored privately, not in Git.
// The user's own Google account must have access to open the actual document.
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const bytes=(s:string)=>new TextEncoder().encode(s);
const b64url=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const json64=(v:unknown)=>b64url(bytes(JSON.stringify(v)));
const safeFetch=(url:string,options:RequestInit={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
async function googleToken(raw:string){
  const account=JSON.parse(raw);
  if(account.type!=="service_account"||typeof account.client_email!=="string"||typeof account.private_key!=="string")throw Error("Google service account not configured");
  const pem=account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
  const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const iat=Math.floor(Date.now()/1000);
  const assertion=json64({alg:"RS256",typ:"JWT"})+"."+json64({iss:account.client_email,scope:"https://www.googleapis.com/auth/drive.readonly",aud:"https://oauth2.googleapis.com/token",iat,exp:iat+300});
  const signature=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,bytes(assertion)));
  const response=await safeFetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertion+"."+b64url(signature)})});
  if(!response.ok)throw Error("Google authentication failed");
  const token=(await response.json()).access_token;
  if(typeof token!=="string"||!token)throw Error("Google token unavailable");
  return token;
}


const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
const yearPattern=/^20\d{2}$/;
const folderType="application/vnd.google-apps.folder",docType="application/vnd.google-apps.document";
type Folder={folder_id:string,resource_key:string|null};
type DriveFile={id:string,name:string,mimeType:string,modifiedTime?:string};
function driveHeaders(token:string,folder:Folder){const h:Record<string,string>={Authorization:"Bearer "+token};if(folder.resource_key)h["X-Goog-Drive-Resource-Keys"]=folder.folder_id+"/"+folder.resource_key;return h;}
async function children(id:string,mimeType:string,headers:Record<string,string>){
 if(!idPattern.test(id))throw Error("Invalid folder");
 let pageToken:string|undefined,pages=0;const files:DriveFile[]=[];
 do{
  if(++pages>5)throw Error("Folder capacity exceeded");
  const q=new URLSearchParams({q:"'"+id+"' in parents and trashed = false and mimeType = '"+mimeType+"'",fields:"nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime)",pageSize:"100",supportsAllDrives:"true",includeItemsFromAllDrives:"true",orderBy:"name"});
  if(pageToken)q.set("pageToken",pageToken);
  const res=await safeFetch("https://www.googleapis.com/drive/v3/files?"+q,{headers});
  if(!res.ok)throw Error("Folder inaccessible");
  const data=await res.json();
  if(data.incompleteSearch||!Array.isArray(data.files))throw Error("Incomplete folder listing");
  for(const f of data.files){if(!idPattern.test(f.id)||typeof f.name!=="string"||f.mimeType!==mimeType)throw Error("Unexpected Drive response");files.push(f);}
  if(files.length>500)throw Error("Folder capacity exceeded");
  pageToken=typeof data.nextPageToken==="string"&&data.nextPageToken?data.nextPageToken:undefined;
 }while(pageToken);
 return files;
}
async function loadArchive(folder:Folder,token:string,year?:string){
 const headers=driveHeaders(token,folder);
 const root=await safeFetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(folder.folder_id)+"?fields=id,mimeType,trashed&supportsAllDrives=true",{headers});
 if(!root.ok)throw Error("Folder inaccessible");
 const meta=await root.json();if(meta.id!==folder.folder_id||meta.trashed||meta.mimeType!==folderType)throw Error("Invalid source");
 const years=new Map<string,string>();
 for(const f of await children(folder.folder_id,folderType,headers)){
  if(!yearPattern.test(f.name))continue;
  if(years.has(f.name))throw Error("Duplicate year folders");
  years.set(f.name,f.id);
 }
 // A configured folder may itself be a year folder, with documents directly
 // inside it, or may contain year subfolders. Support both without guessing
 // the year from the folder name.
 const direct=await children(folder.folder_id,docType,headers);
 const available=archiveYears([...years.keys()],direct);
 if(!year)return {years:available};
 const nested=years.has(year)?await children(years.get(year)!,docType,headers):[];
 const documents=[...direct,...nested].flatMap(f=>{
  const parsed=agendaYearMonth(f.name),month=parsed?.year===year?parsed.month:null;
  return month===null?[]:[{id:f.id,title:f.name.trim(),month}];
 }).sort((a,b)=>b.month-a.month||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
 return {years:available,documents};
}
Deno.serve(withBasecampCors(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const bearer=req.headers.get("Authorization");if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
 let body;
 try{
  const raw=await req.text();if(raw.length>1024)return reply({error:"Request too large"},413);
  body=JSON.parse(raw);
  if(!body||typeof body.unit_id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.unit_id))||!["years","list","document"].includes(body.action)||["list","document"].includes(body.action)&&(typeof body.year!=="string"||!yearPattern.test(body.year))||body.action==="document"&&(typeof body.document_id!=="string"||!idPattern.test(body.document_id)))throw Error();
 }catch{return reply({error:"Invalid request"},400)}
 const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!api||!anon||!service)return reply({error:"Archive not configured"},503);
 const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
 let stage="authenticate";
 try{
  const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
  if(!user.ok)return reply({error:"Sign-in required"},401);
  const actor=(await user.json()).id;if(typeof actor!=="string")return reply({error:"Sign-in required"},401);
  stage="membership";
  const allowed=await safeFetch(api+"/rest/v1/rpc/can_read_toolbox_plc_agendas",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})});
  if(!allowed.ok||await allowed.json()!==true)return reply({error:"Active troop membership required"},403);
  stage="configuration";
  const config=await safeFetch(api+"/rest/v1/toolbox_plc_agenda_source?select=folder_id,resource_key&unit_id=eq."+encodeURIComponent(body.unit_id),{headers:{Authorization:"Bearer "+service,apikey:service}});
  if(!config.ok)throw Error("Configuration unavailable");
  const rows=await config.json(),folder=rows[0] as Folder|undefined;
  if(!folder)return reply({configured:false,years:[],documents:[]});
  if(!idPattern.test(folder.folder_id)||folder.resource_key!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(folder.resource_key))throw Error("Invalid configuration");
  const preview=body.action==="document"&&(body.format==="html"||body.format==="pdf");
  stage="google-auth";
  const token=preview?await unitPreviewToken(api,service,body.unit_id,safeFetch):await googleToken(Deno.env.get("BYLAWS_GOOGLE_SERVICE_ACCOUNT")||"");
  stage="archive-list";
  const result=await loadArchive(folder,token,body.action!=="years"?body.year:undefined);
  let bytesOut:Uint8Array<ArrayBuffer>|undefined;
  let document:ParsedAgenda|undefined;
  if(body.action==="document"){
   stage="document-role";
   const access=await safeFetch(api+"/rest/v1/rpc/get_toolbox_plc_role_access",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})});
   if(!access.ok||(await access.json())?.can_view!==true)return reply({error:"PLC minutes access required"},403);
   if(!result.documents?.some(d=>d.id===body.document_id))return reply({error:"Agenda not found in configured archive"},404);
   stage="document-read";
   if(preview){
    const exporter=body.format==="html"?exportGoogleDocumentHtmlZip:exportGoogleDocumentPdf;
    bytesOut=await exporter({id:body.document_id,resourceKey:null},token,safeFetch);
    const refreshed=await loadArchive(folder,token,body.year);
    if(!refreshed.documents?.some(d=>d.id===body.document_id))return reply({error:"Agenda changed"},409);
   }else document=await readAgendaDocument(body.document_id,driveHeaders(token,folder),safeFetch);
  }
  // Re-check access and folder after the external read; do not return a stale source.
  stage="access-recheck";
  const [recheck,latest]=await Promise.all([
   safeFetch(api+"/rest/v1/rpc/can_read_toolbox_plc_agendas",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})}),
   safeFetch(api+"/rest/v1/toolbox_plc_agenda_source?select=folder_id,resource_key&unit_id=eq."+encodeURIComponent(body.unit_id),{headers:{Authorization:"Bearer "+service,apikey:service}})
  ]);
  if(!recheck.ok||await recheck.json()!==true)return reply({error:"Active troop membership required"},403);
  if(!latest.ok)throw Error("Configuration unavailable");
  const current=(await latest.json())[0];
  if(!current||current.folder_id!==folder.folder_id||current.resource_key!==folder.resource_key)return reply({error:"Archive source changed; refresh"},409);
  if(body.action==="document"){
   const access=await safeFetch(api+"/rest/v1/rpc/get_toolbox_plc_role_access",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})});
   if(!access.ok||(await access.json())?.can_view!==true)return reply({error:"PLC minutes access required"},403);
  }
  if(bytesOut)return new Response(bytesOut,{headers:{...cors,"Content-Type":body.format==="html"?"application/zip":"application/pdf","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Content-Disposition":"attachment"}});
  stage="group-document";
  return reply(body.action==="document"?{configured:true,document,grouped:document?groupAgendaSections(document.blocks):null}:{configured:true,...result});
 }catch(error){
  // Log only fixed stage/error codes and numeric statuses, never credentials, IDs or agenda content.
  const code=error instanceof AgendaReadError?error.code:"AGENDA_SERVICE_UNAVAILABLE";
  console.warn("PLC agenda request failed",stage,code,error instanceof AgendaReadError?error.upstreamStatus||0:0);
  const messages:Record<string,string>={AGENDA_DOCUMENT_ACCESS:"The configured Google account cannot read this agenda document.",AGENDA_TOO_LARGE:"The selected agenda is too large to import safely.",AGENDA_EMPTY:"The selected agenda contains no importable text.",AGENDA_FORMAT_INVALID:"The selected agenda has an unsupported document format.",AGENDA_EXPORT_UNAVAILABLE:"Google Drive could not export this agenda.",AGENDA_DOCUMENT_UNAVAILABLE:"Google Docs could not read this agenda."};
  return reply({code,error:messages[code]||(body.action==="document"?"Unable to read the selected PLC agenda.":"Unable to list the configured PLC agenda archive.")},code==="AGENDA_DOCUMENT_ACCESS"?403:code==="AGENDA_TOO_LARGE"?413:502);
 }
}));
