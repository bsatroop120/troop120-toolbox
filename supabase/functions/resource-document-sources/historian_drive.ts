// Historian's Google-native storage adapter. Unit, root and record IDs must come from
// the trusted archive index, never directly from a request. No general Drive writes.
type Fetcher=(url:string,opts?:RequestInit)=>Promise<Response>;
type Root={folder_id:string;resource_key:string|null;shared_drive:boolean};
type Meta={id:string;name:string;mimeType:string;trashed?:boolean;driveId?:string;parents?:string[];appProperties?:Record<string,string>;capabilities?:Record<string,boolean>};
const folderMime="application/vnd.google-apps.folder",docMime="application/vnd.google-apps.document";
const fields="id,name,mimeType,trashed,driveId,parents,appProperties,capabilities(canEdit,canAddChildren,canTrash)";
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(id);
const uuid=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export class HistorianDriveError extends Error {constructor(public status:number,message:string){super(message);}}
const check=(yes:unknown,msg="History document is outside the configured archive")=>{if(!yes)throw new HistorianDriveError(409,msg);};
const qvalue=(v:string)=>"'"+v.replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'";
export function historianDrive({root,unit,token,fetcher}:{root:Root;unit:string;token:string;fetcher:Fetcher}){
 check(uuid(unit)&&validId(root.folder_id)&&(!root.resource_key||/^[A-Za-z0-9_-]{1,200}$/.test(root.resource_key)),"Invalid archive configuration");
 const headers:Record<string,string>={Authorization:"Bearer "+token,"Content-Type":"application/json"};
 if(root.resource_key)headers["X-Goog-Drive-Resource-Keys"]=root.folder_id+"/"+root.resource_key;
 const drive="https://www.googleapis.com/drive/v3/files",docs="https://docs.googleapis.com/v1/documents/";
 async function request(url:string,method="GET",body?:unknown){
  const r=await fetcher(url,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  if(!r.ok){
   if(r.status===403||r.status===404)throw new HistorianDriveError(403,"Historian folder or document access is unavailable");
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
 async function verifyDocument(fileId:string,recordId:string,write=false,allowTrashed=false){
  check(uuid(recordId));const r=await rootMeta(write),m=await metadata(fileId);
  check(m.id===fileId&&m.mimeType===docMime&&(!m.trashed||allowTrashed)&&m.driveId===r.driveId&&m.parents?.length===1&&validId(m.parents[0])&&m.appProperties?.basecampHistorianUnit===unit&&m.appProperties?.basecampHistorianRecord===recordId);
  const parent=checkYear(await metadata(m.parents![0]),r);
  if(write&&!m.trashed)check(m.capabilities?.canEdit===true,"Document is read-only");
  return {m,parent};
 }
 async function findRecord(recordId:string){
  check(uuid(recordId));const r=await rootMeta(true);const existing=await children(null,props({basecampHistorianRecord:recordId}),docMime,r.driveId!);
  if(!existing)return null;await verifyDocument(existing.id,recordId,true);return existing.id;
 }
 // Must run under the archive's exclusive operation reservation. If creation's
 // response is lost, retry searches the immutable record marker instead of duplicating.
 async function createOrRecover(recordId:string,year:string,name:string){
  check(uuid(recordId)&&name.length>0&&name.length<=300,"Invalid history document");
  const existing=await findRecord(recordId);if(existing)return existing;
  const parent=await annualFolder(year),p=props({basecampHistorianRecord:recordId});
  const m=await request(drive+"?supportsAllDrives=true&fields="+encodeURIComponent(fields),"POST",{name,mimeType:docMime,parents:[parent.id],appProperties:p});
  check(validId(m.id));await verifyDocument(m.id,recordId,true);return m.id as string;
 }
 async function read(fileId:string,recordId:string){
  await verifyDocument(fileId,recordId);
  const doc=await request(docs+fileId);
  check(doc.documentId===fileId&&typeof doc.revisionId==="string"&&Array.isArray(doc.body?.content),"Invalid history document");
  return doc;
 }
 async function replace(fileId:string,recordId:string,expectedRevision:string,requests:unknown[]){
  await verifyDocument(fileId,recordId,true);
  check(typeof expectedRevision==="string"&&expectedRevision.length>0&&requests.length>0,"A document revision is required");
  await request(docs+fileId+":batchUpdate","POST",{writeControl:{requiredRevisionId:expectedRevision},requests});
  return await read(fileId,recordId);
 }
 async function renameAndMove(fileId:string,recordId:string,year:string,name:string){
  check(name.length>0&&name.length<=300,"Invalid filename");
  const {m,parent}=await verifyDocument(fileId,recordId,true),next=await annualFolder(year);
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
 return {findRecord,createOrRecover,read,replace,renameAndMove,trash,verifyDocument};
}
