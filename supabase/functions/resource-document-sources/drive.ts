// Shared with the Meeting Plans and PLC Agendas export handlers; changes here require all three function bundles to be released together.
type Fetcher=(url:string,options?:RequestInit)=>Promise<Response>;
type Account={type:string,client_email:string,private_key:string};
type Folder={id:string,resourceKey:string|null};
const idPattern=/^[A-Za-z0-9_-]{10,200}$/;
const folderMime="application/vnd.google-apps.folder";
const allowed=new Set(["application/vnd.google-apps.document","application/vnd.google-apps.spreadsheet","application/vnd.google-apps.presentation","application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation","image/jpeg","image/png","text/plain"]);
export function parseFolder(value:unknown):Folder|null{
  if(typeof value!=="string")return null;
  const m=value.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/[0-9]+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?(?:\?resourcekey=([A-Za-z0-9_-]{1,200}))?$/);
  return m?{id:m[1],resourceKey:m[2]||null}:null;
}
export function selectUnitAccount(raw:string|undefined,unit:string):Account|null{
  try{
    const all=JSON.parse(raw||"{}");
    if(!all||typeof all!=="object"||Array.isArray(all)||!Object.hasOwn(all,unit))return null;
    const account=all[unit];
    if(!account||account.type!=="service_account"||typeof account.client_email!=="string"||!account.client_email.endsWith(".gserviceaccount.com")||typeof account.private_key!=="string"||!account.private_key.startsWith("-----BEGIN PRIVATE KEY-----"))return null;
    // Reject duplicate credentials across units rather than trust an accidental
    // shared global service account.
    if(Object.entries(all).some(([id,v])=>id!==unit&&v&&typeof v==="object"&&
       ((v as Account).client_email===account.client_email||(v as Account).private_key===account.private_key)))return null;
    return account;
  }catch{return null;}
}
// Credentials alone never enable the optional integration. An operator
// records a unit only after its real provider authorization is verified.
export function selectVerifiedUnitAccount(raw:string|undefined,verified:string|undefined,unit:string):Account|null{
 try{
  const units:unknown=JSON.parse(verified||"[]");
  if(!Array.isArray(units)||!units.every(x=>typeof x==="string")||!units.includes(unit))return null;
  return selectUnitAccount(raw,unit);
 }catch{return null;}
}
// Only return safe account metadata to authorized unit administrators.
export async function driveConnectionStatus(raw:string|undefined,verified:string|undefined,unit:string,fetcher:Fetcher){
 const account=selectUnitAccount(raw,unit);
 if(!account)return {status:"missing_credentials",service_account_email:null};
 const email=account.client_email;
 if(!selectVerifiedUnitAccount(raw,verified,unit))return {status:"unverified_unit",service_account_email:email};
 try{await googleToken(account,fetcher);return {status:"connected",service_account_email:email};}
 catch{return {status:"authentication_failed",service_account_email:email};}
}
export class DriveFolderAccessError extends Error {}
const bytes=(s:string)=>new TextEncoder().encode(s);
const b64url=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const json64=(v:unknown)=>b64url(bytes(JSON.stringify(v)));
export async function googleToken(account:Account,fetcher:Fetcher,readContent:boolean|"historian-write"=false){
  const pem=account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
  const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const iat=Math.floor(Date.now()/1000);
  const assertion=json64({alg:"RS256",typ:"JWT"})+"."+json64({iss:account.client_email,scope:readContent==="historian-write"?"https://www.googleapis.com/auth/drive":readContent?"https://www.googleapis.com/auth/drive.readonly":"https://www.googleapis.com/auth/drive.metadata.readonly",aud:"https://oauth2.googleapis.com/token",iat,exp:iat+300});
  const signature=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,bytes(assertion)));
  const response=await fetcher("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:assertion+"."+b64url(signature)})});
  if(!response.ok)throw Error("Google authentication failed");
  const token=(await response.json()).access_token;
  if(typeof token!=="string"||!token)throw Error("Google token unavailable");
  return token;
}
export async function listFolder(folder:Folder,token:string,fetcher:Fetcher,includeFolders=false,expectedParent?:string){
  const types=includeFolders?new Set([...allowed,folderMime]):allowed;
  if(!idPattern.test(folder.id)||folder.resourceKey!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(folder.resourceKey))throw Error("Invalid folder");
  const headers:Record<string,string>={Authorization:"Bearer "+token};
  if(folder.resourceKey)headers["X-Goog-Drive-Resource-Keys"]=folder.id+"/"+folder.resourceKey;
  const root=await fetcher("https://www.googleapis.com/drive/v3/files/"+folder.id+"?fields=id,mimeType,trashed,parents&supportsAllDrives=true",{headers});
  if(root.status===403||root.status===404)throw new DriveFolderAccessError("Folder inaccessible");
  if(!root.ok)throw Error("Folder lookup failed");
  const meta=await root.json();
  if(meta.id!==folder.id||meta.trashed===true||meta.mimeType!==folderMime)throw Error("Invalid folder");
  if(expectedParent&&(!Array.isArray(meta.parents)||!meta.parents.includes(expectedParent)))throw new DriveFolderAccessError("Folder moved");
  const result:{id:string;name:string;url:string;mime_type:string;created_time?:string;modified_time?:string}[]=[];
  const seen=new Set<string>();let pageToken:string|undefined;
  for(let page=0;page<5;page++){
    const q=new URLSearchParams({q:"'"+folder.id+"' in parents and trashed = false and ("+[...types].map(t=>"mimeType = '"+t+"'").join(" or ")+")",fields:"nextPageToken,incompleteSearch,files(id,name,mimeType,parents,resourceKey,createdTime,modifiedTime)",pageSize:"100",supportsAllDrives:"true",includeItemsFromAllDrives:"true",orderBy:"name"});
    if(pageToken)q.set("pageToken",pageToken);
    const response=await fetcher("https://www.googleapis.com/drive/v3/files?"+q,{headers});
    if(response.status===403||response.status===404)throw new DriveFolderAccessError("Folder inaccessible");
    if(!response.ok)throw Error("Listing failed");
    const data=await response.json();
    if(data.incompleteSearch||!Array.isArray(data.files))throw Error("Incomplete listing");
    for(const f of data.files){
      if(!f||typeof f.id!=="string"||!idPattern.test(f.id)||typeof f.name!=="string"||!f.name.trim()||f.name.length>1024||
        /[\u0000-\u001f\u007f]/.test(f.name)||!types.has(f.mimeType)||!Array.isArray(f.parents)||!f.parents.includes(folder.id)||seen.has(f.id)||(f.createdTime!==undefined&&(typeof f.createdTime!=="string"||!Number.isFinite(Date.parse(f.createdTime))))||(f.modifiedTime!==undefined&&(typeof f.modifiedTime!=="string"||!Number.isFinite(Date.parse(f.modifiedTime)))))throw Error("Unexpected listing");
      seen.add(f.id);
      const key=typeof f.resourceKey==="string"&&/^[A-Za-z0-9_-]{1,200}$/.test(f.resourceKey)?f.resourceKey:null;
      const isFolder=f.mimeType===folderMime;
      const url=isFolder?"https://drive.google.com/drive/folders/"+f.id+(key?"?resourcekey="+key:""):"https://drive.google.com/open?id="+f.id+(key?"&resourcekey="+key:"");
      result.push({id:f.id,name:f.name,url,mime_type:f.mimeType,...(typeof f.createdTime==="string"?{created_time:f.createdTime}:{}),...(typeof f.modifiedTime==="string"?{modified_time:f.modifiedTime}:{})});
    }
    if(result.length>500)throw Error("Folder capacity exceeded");
    if(!data.nextPageToken)return result;
    if(typeof data.nextPageToken!=="string"||data.nextPageToken===pageToken)throw Error("Invalid pagination");
    pageToken=data.nextPageToken;
  }
  throw Error("Folder capacity exceeded");
}

export type DashboardDriveFile={id:string;name:string;url:string;mime_type:string;created_time:string;modified_time?:string;folder_path:string[]};
export async function scanDashboardNewestFile(folder:Folder,token:string,fetcher:Fetcher,includeSubfolders:boolean,excludedFolderIds:ReadonlySet<string>):Promise<DashboardDriveFile|null>{
 const candidates:DashboardDriveFile[]=[],visited=new Set<string>([folder.id]);let scanned=0;
 const walk=async(current:Folder,path:string[],parent?:string):Promise<void>=>{
  if(++scanned>200||path.length>8)throw Error("Dashboard folder scan limit");
  const children=await listFolder(current,token,fetcher,includeSubfolders,parent);
  for(const child of children){
   if(child.mime_type===folderMime){
    if(!includeSubfolders||excludedFolderIds.has(child.id))continue;
    if(visited.has(child.id))throw Error("Folder loop");visited.add(child.id);
    const next=parseFolder(child.url);if(!next)throw Error("Invalid child folder");
    await walk(next,[...path,next.id],current.id);
   }else{
    if(typeof child.created_time!=="string"||!Number.isFinite(Date.parse(child.created_time)))throw Error("Creation date unavailable");
    candidates.push({...child,created_time:child.created_time,folder_path:path});
   }
  }
 };
 await walk(folder,[]);
 candidates.sort((a,b)=>Date.parse(b.created_time)-Date.parse(a.created_time)||a.id.localeCompare(b.id));
 return candidates[0]||null;
}

// Each hop must be a real direct child of the previous folder; no shortcuts or arbitrary folder IDs.
export function parseFolderPath(value:unknown):string[]|null{
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>8||!value.every(x=>typeof x==="string"&&idPattern.test(x))||new Set(value).size!==value.length)return null;
 return value;
}
export async function listNavigationFolder(root:Folder,path:string[],token:string,fetcher:Fetcher){
 if(!parseFolderPath(path)||path.includes(root.id))throw new DriveFolderAccessError("Invalid folder path");
 let current=root,parent:string|undefined;
 for(const id of path){
  const entries=await listFolder(current,token,fetcher,true,parent);
  const entry=entries.find(f=>f.id===id&&f.mime_type===folderMime);
  const next=entry&&parseFolder(entry.url);
  if(!next)throw new DriveFolderAccessError("Folder not under saved destination");
  parent=current.id;current=next;
 }
 return listFolder(current,token,fetcher,true,parent);
}

 // Resolve only a saved folder destination returned by the member-view RPC.
 // The service account is never asked to list an arbitrary client-supplied URL.
 export function visibleNavigationFolder(layout:unknown,buttonId:string,includeHidden=false):Folder|null {
  if(!layout||typeof layout!=="object")return null;
  const items=(layout as {items?:unknown}).items;
  if(!Array.isArray(items))return null;
  const matches:unknown[]=[];
  for(const item of items){
   if(!item||!includeHidden&&item.hidden===true||!Array.isArray(item.sections))continue;
   for(const section of item.sections){
    if(!section||!includeHidden&&section.hidden===true||!Array.isArray(section.buttons))continue;
    for(const button of section.buttons)if(button?.id===buttonId)matches.push(button);
   }
  }
  if(matches.length!==1)return null;
  const b=matches[0] as {kind?:unknown,target?:unknown,hidden?:unknown};
  if(b.kind!=="google-folder"||!includeHidden&&b.hidden===true||typeof b.target!=="string")return null;
  try{
   const url=new URL(b.target);
   if(url.origin!=="https://drive.google.com"||url.username||url.password)return null;
   const m=url.pathname.match(/^\/drive\/(?:u\/[0-9]+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?$/);
   if(!m)return null;
   const key=url.searchParams.get("resourcekey");
   if(key!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(key))return null;
   return {id:m[1],resourceKey:key};
  }catch{return null;}
 }

 // Structured content is an explicit saved destination; resolve only the
 // member-visible layout, never client-supplied document IDs.
 export function parseGoogleDocument(value:unknown):Folder|null {
  if(typeof value!=="string")return null;
  try{
   const u=new URL(value);
   if(u.origin!=="https://docs.google.com"||u.username||u.password)return null;
   const match=u.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{10,200})(?:\/(?:edit|view|preview|mobilebasic))?\/?$/);
   const keys=u.searchParams.getAll("resourcekey");
   if(!match||keys.length>1||keys.some(k=>!/^[A-Za-z0-9_-]{1,200}$/.test(k)))return null;
   return {id:match[1],resourceKey:keys[0]||null};
  }catch{return null;}
 }
 export function visibleGoogleDocument(layout:unknown,buttonId:string):Folder|null {
  if(!layout||typeof layout!=="object")return null;
  const items=(layout as {items?:unknown}).items;if(!Array.isArray(items))return null;
  const matches:Record<string,unknown>[]=[];
  for(const item of items){if(!item||item.hidden===true||!Array.isArray(item.sections))continue;
   for(const section of item.sections){if(!section||section.hidden===true||!Array.isArray(section.buttons))continue;
    for(const b of section.buttons)if(b?.id===buttonId)matches.push(b);
   }
  }
  if(matches.length!==1)return null;
  const b=matches[0];
  return b.hidden!==true&&b.kind==="google-document"&&b.structured!==true?parseGoogleDocument(b.target):null;
 }
 export function visibleStructuredDocument(layout:unknown,buttonId:string):Folder|null {
  if(!layout||typeof layout!=="object")return null;
  const items=(layout as {items?:unknown}).items;
  if(!Array.isArray(items))return null;
  const matches:Record<string,unknown>[]=[];
  for(const item of items){
   if(!item||item.hidden===true||!Array.isArray(item.sections))continue;
   for(const section of item.sections){
    if(!section||section.hidden===true||!Array.isArray(section.buttons))continue;
    for(const b of section.buttons)if(b?.id===buttonId)matches.push(b);
   }
  }
  if(matches.length!==1)return null;
  const b=matches[0];
  return b.hidden!==true&&b.structured===true&&b.kind==="google-document"?parseGoogleDocument(b.target):null;
 }
 // Match the existing bylaws archive capacity and bound provider responses.
 export const maxStructuredDocumentChars=250000;
 export const structuredDocumentTextAllowed=(text:string)=>!!text.trim()&&text.length<=maxStructuredDocumentChars;
 export const maxGoogleDocumentPdfBytes=10*1024*1024;
 async function exportGoogleDocument(doc:Folder,token:string,fetcher:Fetcher,format:"pdf"|"zip"){
  if(!idPattern.test(doc.id)||doc.resourceKey!==null&&!/^[A-Za-z0-9_-]{1,200}$/.test(doc.resourceKey))throw new DriveFolderAccessError("Invalid document");
  const headers:Record<string,string>={Authorization:"Bearer "+token};
  if(doc.resourceKey)headers["X-Goog-Drive-Resource-Keys"]=doc.id+"/"+doc.resourceKey;
  const base="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(doc.id);
  const meta=await fetcher(base+"?fields=id,mimeType,trashed,capabilities(canDownload)&supportsAllDrives=true",{headers});
  if(!meta.ok)throw new DriveFolderAccessError("Document inaccessible");
  const m=await meta.json();
  if(m.id!==doc.id||m.mimeType!=="application/vnd.google-apps.document"||m.trashed===true||m.capabilities?.canDownload!==true)throw new DriveFolderAccessError("Document export unavailable");
  const response=await fetcher(base+"/export?mimeType=application%2F"+format,{headers});
  if(!response.ok||!response.body)throw new DriveFolderAccessError("Document export unavailable");
  const length=Number(response.headers.get("content-length")||0);
  if(length>maxGoogleDocumentPdfBytes){await response.body.cancel();throw Error("Document too large");}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;size+=value.byteLength;if(size>maxGoogleDocumentPdfBytes){await reader.cancel();throw Error("Document too large");}chunks.push(value);}}
  finally{reader.releaseLock();}
  const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
  if(format==="pdf"?(data.length<5||String.fromCharCode(...data.subarray(0,5))!=="%PDF-"):(data.length<22||data[0]!==80||data[1]!==75||data[2]!==3||data[3]!==4))throw Error("Invalid document export");
  const current=await fetcher(base+"?fields=id,mimeType,trashed,capabilities(canDownload)&supportsAllDrives=true",{headers});
  if(!current.ok)throw new DriveFolderAccessError("Document access changed");
  const latest=await current.json();
  if(latest.id!==doc.id||latest.mimeType!=="application/vnd.google-apps.document"||latest.trashed===true||latest.capabilities?.canDownload!==true)throw new DriveFolderAccessError("Document access changed");
  return data;
 }
 export function exportGoogleDocumentPdf(doc:Folder,token:string,fetcher:Fetcher){return exportGoogleDocument(doc,token,fetcher,"pdf");}
 // Experiment uses the same provider checks, readonly token and byte limit.
 export function exportGoogleDocumentHtmlZip(doc:Folder,token:string,fetcher:Fetcher){return exportGoogleDocument(doc,token,fetcher,"zip");}
 export async function exportStructuredDocument(doc:Folder,token:string,fetcher:Fetcher){
  const headers:Record<string,string>={Authorization:"Bearer "+token};
  if(doc.resourceKey)headers["X-Goog-Drive-Resource-Keys"]=doc.id+"/"+doc.resourceKey;
  const base="https://www.googleapis.com/drive/v3/files/"+doc.id;
  const meta=await fetcher(base+"?fields=id,mimeType,trashed,capabilities(canDownload)&supportsAllDrives=true",{headers});
  if(!meta.ok)throw new DriveFolderAccessError("Document inaccessible");
  const m=await meta.json();
  if(m.id!==doc.id||m.mimeType!=="application/vnd.google-apps.document"||m.trashed===true||m.capabilities?.canDownload!==true)throw new DriveFolderAccessError("Document export unavailable");
  // Markdown retains Google Docs headings for the existing structured parser.
  let response=await fetcher(base+"/export?mimeType=text%2Fmarkdown",{headers}),format="markdown";
  if(response.status===400){response=await fetcher(base+"/export?mimeType=text%2Fplain",{headers});format="google-plain";}
  if(!response.ok||!response.body)throw new DriveFolderAccessError("Document export unavailable");
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let text="",size=0;
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxStructuredDocumentChars*4)throw Error("Document too large");text+=decoder.decode(value,{stream:true});}
   text+=decoder.decode();
  }finally{await reader.cancel();}
  text=text.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if(!structuredDocumentTextAllowed(text))throw Error("Document empty or too large");
  return {text,format};
 }
