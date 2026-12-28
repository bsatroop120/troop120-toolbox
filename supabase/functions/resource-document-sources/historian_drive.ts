// Historian's Google-native storage adapter. Unit, root and record IDs must come from
// the trusted archive index, never directly from a request. No general Drive writes.
type Fetcher=(url:string,opts?:RequestInit)=>Promise<Response>;
type Root={folder_id:string;resource_key:string|null;shared_drive:boolean};
type Meta={id:string;name:string;mimeType:string;trashed?:boolean;driveId?:string;parents?:string[];appProperties?:Record<string,string>;capabilities?:Record<string,boolean>};
const folderMime="application/vnd.google-apps.folder",docMime="application/vnd.google-apps.document";
const fields="id,name,mimeType,trashed,driveId,parents,appProperties,capabilities(canEdit,canRename,canAddChildren,canTrash)";
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(id);
const uuid=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export class HistorianDriveError extends Error {constructor(public status:number,message:string){super(message);}}
const check=(yes:unknown,msg="History document is outside the configured archive")=>{if(!yes)throw new HistorianDriveError(409,msg);};
const qvalue=(v:string)=>"'"+v.replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'";
export function historianDrive({root,unit,token,fetcher,excludedRoots=[]}:{root:Root;unit:string;token:string;fetcher:Fetcher;excludedRoots?:string[]}){
 check(uuid(unit)&&validId(root.folder_id)&&(!root.resource_key||/^[A-Za-z0-9_-]{1,200}$/.test(root.resource_key)),"Invalid archive configuration");
 const blocked=new Set(excludedRoots.filter(id=>id!==root.folder_id));
 const headers:Record<string,string>={Authorization:"Bearer "+token,"Content-Type":"application/json"};
 if(root.resource_key)headers["X-Goog-Drive-Resource-Keys"]=root.folder_id+"/"+root.resource_key;
 const drive="https://www.googleapis.com/drive/v3/files",docs="https://docs.googleapis.com/v1/documents/";
 async function request(url:string,method="GET",body?:unknown){
  const r=await fetcher(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!r.ok){
   if(r.status===403||r.status===404){if(url.startsWith(docs)){let disabled=false;try{const error=await r.json();disabled=error?.error?.details?.some((x:any)=>x.reason==="SERVICE_DISABLED")||error?.error?.errors?.some((x:any)=>x.reason==="accessNotConfigured");}catch{}throw new HistorianDriveError(403,disabled?"Enable the Google Docs API in the existing service account’s Google Cloud project, then retry.":"Google Docs editing access is unavailable for the unit service account. Verify the Google Docs API and document Editor sharing.");}throw new HistorianDriveError(403,"Historian folder or document access is unavailable");}
   if(r.status===400||r.status===409||r.status===412)throw new HistorianDriveError(409,"Google document changed or the operation was rejected; reopen before retrying");
   throw new HistorianDriveError(503,"Google document operation could not be confirmed");
  }
  return await r.json();
 }
 async function metadata(id:string):Promise<Meta>{
  check(validId(id));return request(drive+"/"+id+"?supportsAllDrives=true&fields="+encodeURIComponent(fields));
 }
 async function rootMeta(write=false){
  // Normal My Drive folders cannot host newly created service-account-owned native Docs.
  if(write&&!root.shared_drive)throw new HistorianDriveError(409,"Historian document creation requires an existing Google Shared Drive folder");
  const m=await metadata(root.folder_id);
  check(m.id===root.folder_id&&m.mimeType===folderMime&&!m.trashed);
  if(write)check(m.driveId&&m.capabilities?.canAddChildren===true,"Historian folder does not support document creation");
  return m;
 }
 const props=(extra:Record<string,string>)=>({basecampHistorianUnit:unit,...extra});
 async function children(parent:string|null,properties:Record<string,string>,mime:string,driveId:string){
  const clauses=["trashed = false",...(parent?[qvalue(parent)+" in parents"]:[]),"mimeType = "+qvalue(mime),...Object.entries(properties).map(([k,v])=>"appProperties has { key="+qvalue(k)+" and value="+qvalue(v)+" }")];
  const query=new URLSearchParams({q:clauses.join(" and "),supportsAllDrives:"true",includeItemsFromAllDrives:"true",corpora:"drive",driveId,fields:"nextPageToken,incompleteSearch,files("+fields+")",pageSize:"100"});
  const data=await request(drive+"?"+query);
  check(!data.incompleteSearch&&!data.nextPageToken&&Array.isArray(data.files)&&data.files.length<=1,"Ambiguous archive files; administrator review required");
  return data.files[0] as Meta|undefined;
 }
 function checkYear(m:Meta,r:Meta,year?:string){
  check(m&&validId(m.id)&&m.mimeType===folderMime&&!m.trashed&&m.driveId===r.driveId&&m.parents?.length===1&&m.parents[0]===r.id&&m.appProperties?.basecampHistorianUnit===unit&&/^\d{4}$/.test(m.appProperties?.basecampHistorianYear||"")&&(!year||m.appProperties?.basecampHistorianYear===year));
  return m;
 }
 async function annualFolder(year:string){
  check(/^\d{4}$/.test(year),"Invalid archive year");const r=await rootMeta(true);
  const p=props({basecampHistorianYear:year});
  let m=await children(r.id,p,folderMime,r.driveId!);
  if(!m)m=await request(drive+"?supportsAllDrives=true&fields="+encodeURIComponent(fields),"POST",{name:year,mimeType:folderMime,parents:[r.id],appProperties:p});
  return checkYear(m!,r,year);
 }
 // Resolve every ancestor to the configured root. Never follow shortcuts.
 async function within(m:Meta,r:Meta){
  const seen=new Set([m.id]);let current=m,parent:Meta|undefined;
  for(let i=0;i<32;i++){
   check(current.parents?.length===1&&validId(current.parents[0])&&!seen.has(current.parents[0]));
   const next=await metadata(current.parents![0]);check(next.id===current.parents![0]&&next.mimeType===folderMime&&!next.trashed&&next.driveId===r.driveId);
   parent??=next;if(next.id===r.id)return parent;
   check(!blocked.has(next.id));
   check(!next.appProperties?.basecampHistorianUnit||next.appProperties.basecampHistorianUnit===unit);
   seen.add(next.id);current=next;
  }
  throw new HistorianDriveError(409,"History folder nesting is too deep");
 }
 async function tree(){
  const r=await rootMeta(),queue=[r.id],seen=new Set<string>(),found:Meta[]=[];
  for(let i=0;i<queue.length;i++){
   const parent=queue[i];if(seen.has(parent))continue;seen.add(parent);check(seen.size<=300,"Historian folder is too large to scan safely");
   let pageToken="",pages=0;do{
    check(++pages<=100,"Historian folder listing is too large");
    const q=new URLSearchParams({q:qvalue(parent)+" in parents and trashed = false and (mimeType = "+qvalue(folderMime)+" or mimeType = "+qvalue(docMime)+")",supportsAllDrives:"true",includeItemsFromAllDrives:"true",corpora:r.driveId?"drive":"user",fields:"nextPageToken,incompleteSearch,files("+fields+")",pageSize:"100",...(r.driveId?{driveId:r.driveId}:{}),...(pageToken?{pageToken}:{})});
    const data=await request(drive+"?"+q);check(!data.incompleteSearch&&Array.isArray(data.files),"Incomplete Historian folder listing");
    for(const m of data.files){if(!validId(m.id)||m.trashed||m.driveId!==r.driveId||m.parents?.length!==1||m.parents[0]!==parent)continue;
     if(m.appProperties?.basecampHistorianUnit&&m.appProperties.basecampHistorianUnit!==unit)continue;
     if(m.mimeType===folderMime){if(!blocked.has(m.id))queue.push(m.id);}else if(m.mimeType===docMime)found.push(m);
     check(found.length<=5000,"Historian folder has too many documents to scan safely");
    }pageToken=data.nextPageToken||"";
   }while(pageToken);
  }
  return found;
 }
 const unclaimed=(m:Meta)=>!m.appProperties?.basecampHistorianUnit&&!m.appProperties?.basecampHistorianRecord;
 async function discover(){
  return (await tree()).filter(m=>unclaimed(m)&&m.capabilities?.canEdit===true&&m.capabilities?.canRename!==false).map(m=>({id:m.id,name:m.name})).sort((a,b)=>a.name.localeCompare(b.name));
 }
 async function existingDocument(fileId:string,recordId:string){
  check(uuid(recordId));const r=await rootMeta(),m=await metadata(fileId);
  check(m.id===fileId&&m.mimeType===docMime&&!m.trashed&&m.driveId===r.driveId);
  await within(m,r);
  check(unclaimed(m)||(m.appProperties?.basecampHistorianUnit===unit&&m.appProperties?.basecampHistorianRecord===recordId),"Document belongs to another history record");
  check(m.capabilities?.canEdit===true&&m.capabilities?.canRename!==false,"Document is read-only");
  return m;
 }
 // The trusted caller must reserve the globally unique document ID before marking it.
 async function adopt(fileId:string,recordId:string){
  const m=await existingDocument(fileId,recordId);
  if(unclaimed(m))await request(drive+"/"+fileId+"?supportsAllDrives=true&fields="+encodeURIComponent(fields),"PATCH",{appProperties:{...m.appProperties,...props({basecampHistorianRecord:recordId})}});
  await verifyDocument(fileId,recordId,true);return fileId;
 }
 async function verifyDocument(fileId:string,recordId:string,write=false,allowTrashed=false){
  check(uuid(recordId));const r=await rootMeta(),m=await metadata(fileId);
  check(m.id===fileId&&m.mimeType===docMime&&(!m.trashed||allowTrashed)&&m.driveId===r.driveId&&m.parents?.length===1&&validId(m.parents[0])&&m.appProperties?.basecampHistorianUnit===unit&&m.appProperties?.basecampHistorianRecord===recordId);
  const parent=await within(m,r);
  if(r.driveId&&parent.appProperties?.basecampHistorianYear)checkYear(parent,r);
  if(write&&!m.trashed)check(m.capabilities?.canEdit===true,"Document is read-only");
  return {m,parent};
 }
 async function findRecord(recordId:string){
  check(uuid(recordId));const r=await rootMeta();const marked=r.driveId?[]:(await tree()).filter(m=>m.appProperties?.basecampHistorianUnit===unit&&m.appProperties?.basecampHistorianRecord===recordId);check(marked.length<=1,"Ambiguous archive files; administrator review required");const existing=r.driveId?await children(null,props({basecampHistorianRecord:recordId}),docMime,r.driveId):marked[0];
  if(!existing)return null;await verifyDocument(existing.id,recordId,true);return existing.id;
 }
 // Must run under the archive's exclusive operation reservation. If creation's
 // response is lost, retry searches the immutable record marker instead of duplicating.
 async function createOrRecover(recordId:string,year:string,name:string){
  check(uuid(recordId)&&name.length>0&&name.length<=300,"Invalid history document");
  if(!root.shared_drive)throw new HistorianDriveError(409,"Historian document creation requires an existing Google Shared Drive folder");
  const existing=await findRecord(recordId);if(existing)return existing;
  const parent=await annualFolder(year),p=props({basecampHistorianRecord:recordId});
  const m=await request(drive+"?supportsAllDrives=true&fields="+encodeURIComponent(fields),"POST",{name,mimeType:docMime,parents:[parent.id],appProperties:p});
  check(validId(m.id));await verifyDocument(m.id,recordId,true);return m.id as string;
 }
 async function documentBody(fileId:string){
  const doc=await request(docs+fileId);
  check(doc.documentId===fileId&&typeof doc.revisionId==="string"&&Array.isArray(doc.body?.content),"Invalid history document");
  return doc;
 }
 async function preflight(fileId:string,recordId:string){await existingDocument(fileId,recordId);return documentBody(fileId);}
 async function read(fileId:string,recordId:string){await verifyDocument(fileId,recordId);return documentBody(fileId);}
 async function replace(fileId:string,recordId:string,expectedRevision:string,requests:unknown[]){
  await verifyDocument(fileId,recordId,true);
  check(typeof expectedRevision==="string"&&expectedRevision.length>0&&requests.length>0,"A document revision is required");
  await request(docs+fileId+":batchUpdate","POST",{writeControl:{requiredRevisionId:expectedRevision},requests});
  return await read(fileId,recordId);
 }
 async function renameAndMove(fileId:string,recordId:string,year:string,name:string){
  check(name.length>0&&name.length<=300,"Invalid filename");
  const {m,parent}=await verifyDocument(fileId,recordId,true);
  // Leave administrator-created files in their chosen folder (ownership unchanged).
  const next=root.shared_drive&&parent.appProperties?.basecampHistorianYear?await annualFolder(year):parent;
  const query=new URLSearchParams({supportsAllDrives:"true",fields});
  if(parent.id!==next.id){query.set("addParents",next.id);query.set("removeParents",parent.id);}
  if(parent.id!==next.id||m.name!==name){
   await request(drive+"/"+fileId+"?"+query,"PATCH",{name});
   const latest=await verifyDocument(fileId,recordId,true);check(latest.parent.id===next.id&&latest.m.name===name);
  }
 }
 async function trash(fileId:string,recordId:string){
  const {m}=await verifyDocument(fileId,recordId,true,true);if(m.trashed)return;
  check(m.capabilities?.canTrash===true,"Google does not grant Trash permission for this document");
  const result=await request(drive+"/"+fileId+"?supportsAllDrives=true&fields=id,trashed","PATCH",{trashed:true});
  check(result?.id===fileId&&result.trashed===true,"Move to Trash could not be confirmed");
 }
 return {discover,existingDocument,preflight,adopt,findRecord,createOrRecover,read,replace,renameAndMove,trash,verifyDocument};
}
