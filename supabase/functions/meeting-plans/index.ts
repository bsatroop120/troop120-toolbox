import {unitPreviewToken} from "../_shared/document_export.ts";
import { withBasecampCors } from "../_shared/basecamp_cors.ts";
// Read-only meeting plan metadata and on-demand authenticated previews.
// Only dated plans in the configured folder or its direct Troop Meeting Archive are served.
// No document bodies, resource keys, or service-account credentials are persisted in Basecamp.
const cors={"Access-Control-Allow-Origin":"https://bsatroop120.github.io","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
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
const folderType="application/vnd.google-apps.folder",docType="application/vnd.google-apps.document",wordType="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
type Folder={folder_id:string,resource_key:string|null};
type DriveFile={id:string,name:string,mimeType:string,modifiedTime?:string};
function driveHeaders(token:string,folder:Folder){const h:Record<string,string>={Authorization:"Bearer "+token};if(folder.resource_key)h["X-Goog-Drive-Resource-Keys"]=folder.folder_id+"/"+folder.resource_key;return h;}
async function children(id:string,mimeTypes:string[],headers:Record<string,string>){
 if(!idPattern.test(id))throw Error("Invalid folder");
 let pageToken:string|undefined,pages=0;const files:DriveFile[]=[];
 do{
  if(++pages>5)throw Error("Folder capacity exceeded");
  const q=new URLSearchParams({q:"'"+id+"' in parents and trashed = false and ("+mimeTypes.map(t=>"mimeType = '"+t+"'").join(" or ")+")",fields:"nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime)",pageSize:"100",supportsAllDrives:"true",includeItemsFromAllDrives:"true",orderBy:"name"});
  if(pageToken)q.set("pageToken",pageToken);
  const res=await safeFetch("https://www.googleapis.com/drive/v3/files?"+q,{headers});
  if(!res.ok)throw Error("Folder inaccessible");
  const data=await res.json();
  if(data.incompleteSearch||!Array.isArray(data.files))throw Error("Incomplete folder listing");
  for(const f of data.files){if(!idPattern.test(f.id)||typeof f.name!=="string"||!mimeTypes.includes(f.mimeType))throw Error("Unexpected Drive response");files.push(f);}
  if(files.length>500)throw Error("Folder capacity exceeded");
  pageToken=typeof data.nextPageToken==="string"&&data.nextPageToken?data.nextPageToken:undefined;
 }while(pageToken);
 return files;
}
function validDate(value:string){
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
function meetingDates(name:string){
 const m=name.trim().match(/^(20\d{2}-\d{2}-\d{2})(?:\s+to\s+(20\d{2}-\d{2}-\d{2}))?\s+Meeting Plans?$/i);
 if(!m||!validDate(m[1])||m[2]&&(!validDate(m[2])||m[2]<m[1]))return null;
 return {date:m[1],end_date:m[2]||null,year:m[1].slice(0,4)};
}
async function loadArchive(folder:Folder,token:string){
 const headers=driveHeaders(token,folder);
 const root=await safeFetch("https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(folder.folder_id)+"?fields=id,mimeType,trashed&supportsAllDrives=true",{headers});
 if(!root.ok)throw Error("Folder inaccessible");
 const meta=await root.json();if(meta.id!==folder.folder_id||meta.trashed||meta.mimeType!==folderType)throw Error("Invalid source");
 const [current,folders]=await Promise.all([
  children(folder.folder_id,[docType,wordType],headers),
  children(folder.folder_id,[folderType],headers)
 ]);
 const archives=folders.filter(f=>f.name.trim().toLowerCase()==="troop meeting archive");
 if(archives.length>1)throw Error("Duplicate meeting archive folders");
 const archived=archives.length?await children(archives[0].id,[docType,wordType],headers):[];
 // Only the configured root and its direct, specifically named archive are read.
 // Never follow shortcuts or visit Games & Activities.
 const documents=[...new Map([...current,...archived].map(f=>[f.id,f])).values()].flatMap(f=>{
  const dates=meetingDates(f.name);
  return dates?[{id:f.id,title:f.name.trim(),mime_type:f.mimeType,...dates}]:[];
 }).sort((a,b)=>b.date.localeCompare(a.date)||(b.end_date||b.date).localeCompare(a.end_date||a.date)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
 return {years:[...new Set(documents.map(d=>d.year))].sort((a,b)=>b.localeCompare(a)),documents};
}
const maxDocumentBytes=10*1024*1024;
class PreviewError extends Error{
 constructor(message:string,public status=502){super(message);}
}
async function boundedBody(response:Response){
 const length=Number(response.headers.get("content-length")||0);
 if(length>maxDocumentBytes){await response.body?.cancel();throw new PreviewError("Meeting plan exceeds the 10 MB preview limit.",413);}
 if(!response.body)throw new PreviewError("Drive returned an empty document.");
 const reader=response.body.getReader();const chunks:Uint8Array[]=[];let total=0;
 try{
  while(true){const {value,done}=await reader.read();if(done)break;if(!value)continue;
   total+=value.byteLength;if(total>maxDocumentBytes){await reader.cancel();throw new PreviewError("Meeting plan exceeds the 10 MB preview limit.",413);}chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const content=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){content.set(chunk,offset);offset+=chunk.byteLength;}
 return content;
}
async function readDocument(folder:Folder,token:string,doc:{id:string;title:string;mime_type:string},html=false){
 const headers=driveHeaders(token,folder),base="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(doc.id);
 const metaResponse=await safeFetch(base+"?fields=id,name,mimeType,trashed,capabilities(canDownload)&supportsAllDrives=true",{headers});
 if(!metaResponse.ok)throw new PreviewError("Drive could not read the selected meeting plan.");
 const meta=await metaResponse.json();
 if(meta.id!==doc.id||meta.trashed||meta.mimeType!==doc.mime_type||typeof meta.name!=="string"||meta.name.trim()!==doc.title)throw new PreviewError("Meeting plan changed. Refresh to try again.",409);
 if(meta.capabilities?.canDownload!==true)throw new PreviewError("Google Drive does not permit the service account to download this meeting plan.",403);
 const native=doc.mime_type===docType;
 const response=await safeFetch(base+(native?"/export?mimeType=application%2F"+(html?"zip":"pdf"):"?alt=media&supportsAllDrives=true"),{headers});
 if(!response.ok)throw new PreviewError("Drive could not retrieve the selected meeting plan (HTTP "+response.status+").");
 const content=await boundedBody(response);
 const pdf=content.length>=5&&String.fromCharCode(...content.subarray(0,5))==="%PDF-";
 const zip=content.length>=4&&content[0]===80&&content[1]===75&&content[2]===3&&content[3]===4;
 if(native&&!html?!pdf:!zip)throw new PreviewError("Drive returned an unexpected document format.");
 return content;
}
Deno.serve(withBasecampCors(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const bearer=req.headers.get("Authorization");if(!bearer?.startsWith("Bearer "))return reply({error:"Sign-in required"},401);
 let body;
 try{
  const raw=await req.text();if(raw.length>1024)return reply({error:"Request too large"},413);
  body=JSON.parse(raw);
  if(!body||typeof body.unit_id!=="string"||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.unit_id))||!["list","read"].includes(body.action)||(body.action==="read"&&(typeof body.document_id!=="string"||!idPattern.test(body.document_id))))throw Error();
 }catch{return reply({error:"Invalid request"},400)}
 const api=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!api||!anon||!service)return reply({error:"Archive not configured"},503);
 const caller={Authorization:bearer,apikey:anon,"Content-Type":"application/json"};
 try{
  const user=await safeFetch(api+"/auth/v1/user",{headers:caller});
  if(!user.ok)return reply({error:"Sign-in required"},401);
  const actor=(await user.json()).id;if(typeof actor!=="string")return reply({error:"Sign-in required"},401);
  const allowed=await safeFetch(api+"/rest/v1/rpc/can_read_toolbox_meeting_plans",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})});
  if(!allowed.ok||await allowed.json()!==true)return reply({error:"Active troop membership required"},403);
  const config=await safeFetch(api+"/rest/v1/toolbox_meeting_plan_source?select=folder_id,resource_key&unit_id=eq."+encodeURIComponent(body.unit_id),{headers:{Authorization:"Bearer "+service,apikey:service}});
  if(!config.ok)throw Error("Configuration unavailable");
  const rows=await config.json(),folder=rows[0] as Folder|undefined;
  if(!folder)return body.action==="read"?reply({error:"Meeting plan archive not connected"},404):reply({configured:false,years:[],documents:[]});
  if(!idPattern.test(folder.folder_id)||folder.resource_key!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(folder.resource_key))throw Error("Invalid configuration");
  const preview=body.action==="read"&&(body.format==="html"||body.format==="pdf");
  const token=preview?await unitPreviewToken(api,service,body.unit_id,safeFetch):await googleToken(Deno.env.get("BYLAWS_GOOGLE_SERVICE_ACCOUNT")||"");
  const result=await loadArchive(folder,token);
  let content:Uint8Array|undefined;
  if(body.action==="read"){
   // Never proxy arbitrary Drive IDs, URLs, shortcuts, templates or unrelated files.
   const doc=result.documents.find(d=>d.id===body.document_id);
   if(!doc)return reply({error:"Meeting plan is not in the configured archive"},404);
   if(body.format==="html"&&doc.mime_type!==docType)return reply({error:"Unsupported format"},400);
   content=await readDocument(folder,token,doc,body.format==="html");
   // Verify that the document is still in the selected archive before returning bytes.
   const refreshed=await loadArchive(folder,token);
   if(!refreshed.documents.some(d=>d.id===doc.id&&d.title===doc.title&&d.mime_type===doc.mime_type))return reply({error:"Meeting plan changed or moved; refresh"},409);
  }
  // Re-check access and folder after the external read; do not return a stale source.
  const [recheck,latest]=await Promise.all([
   safeFetch(api+"/rest/v1/rpc/can_read_toolbox_meeting_plans",{method:"POST",headers:caller,body:JSON.stringify({p_unit_id:body.unit_id})}),
   safeFetch(api+"/rest/v1/toolbox_meeting_plan_source?select=folder_id,resource_key&unit_id=eq."+encodeURIComponent(body.unit_id),{headers:{Authorization:"Bearer "+service,apikey:service}})
  ]);
  if(!recheck.ok||await recheck.json()!==true)return reply({error:"Active troop membership required"},403);
  if(!latest.ok)throw Error("Configuration unavailable");
  const current=(await latest.json())[0];
  if(!current||current.folder_id!==folder.folder_id||current.resource_key!==folder.resource_key)return reply({error:"Archive source changed; refresh"},409);
  if(content)return new Response(content,{headers:{...cors,"Content-Type":"application/octet-stream","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  return reply({configured:true,...result});
 }catch(error){
  if(error instanceof PreviewError)return reply({error:error.message},error.status);
  return reply({error:body.action==="read"?"Unable to retrieve this meeting plan. Check archive access and deployment.":"Unable to list the configured meeting plan archive. Check deployment and Drive folder access."},502);
 }
}));
