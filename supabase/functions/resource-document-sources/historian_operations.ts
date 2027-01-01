// Historian Edge operations use the user's existing permission RPC and the
// verified unit service account. Privileged index access never leaves the server.
import {historianDrive,HistorianDriveError} from "./historian_drive.ts";
import {validateHistoryContent,templateRequests,readNarrative,attendanceRequests} from "./historian_content.ts";
import {googleToken,exportStructuredDocument} from "./drive.ts";
type Fetcher=(url:string,opts?:RequestInit)=>Promise<Response>;
type Account=Parameters<typeof googleToken>[0];
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
function fail(s:number,m:string):never{throw new HistorianDriveError(s,m);}
const text=(v:unknown)=>typeof v==="string"?v:"";
const publicRow=(r:any)=>({id:r.id,document_id:r.file_id??null,calendar_event_key:r.calendar_event_key,title:r.title,starts_at:r.starts_at,ends_at:r.ends_at,location:r.location,category:r.category,tags:r.tags,album_links:r.album_links,attendance_id:r.attendance_id,attendance_unavailable:r.attendance_unavailable,attendance_dirty:r.attendance_dirty,scout_count:r.scout_count,adult_count:r.adult_count,guest_count:r.guest_count,status:r.status,pending:!!r.pending_operation,pending_kind:r.operation_kind,version:r.version});
const indexFields=(r:any)=>({title:r.title,starts_at:r.starts_at,ends_at:r.ends_at,location:r.location,category:r.category,tags:r.tags,album_links:r.album_links,attendance_id:r.attendance_id,attendance_version:r.attendance_version,attendance_unavailable:r.attendance_unavailable,scout_count:r.scout_count,adult_count:r.adult_count,guest_count:r.guest_count,status:r.status});
const attendanceFields=(a:any)=>({attendance_version:a?.version??null,scout_count:a?a.attendees.filter((x:any)=>x.member_type==="youth").length:null,adult_count:a?.adult_attendance_recorded?a.attendees.filter((x:any)=>x.member_type==="adult").length:null,guest_count:a&&(a.guest_attendance_recorded===true||a.attendees.some((x:any)=>x.member_type==="guest"))?a.attendees.filter((x:any)=>x.member_type==="guest").length:null});
const zone="America/New_York";
function day(v:string){const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(v)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
const hash=async(v:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v))))).map(b=>b.toString(16).padStart(2,"0")).join("");
type Input={action:string;unit_id:string;record_id:string;operation_id:string;expected_version:unknown;history:unknown;from_date:string;to_date:string};
export async function historianOperation({input,actor,api,headers,fetcher,authorize,authorizeSync,getAccount}:{input:Input;actor:string;api:string;headers:Record<string,string>;fetcher:Fetcher;authorize:()=>Promise<number>;authorizeSync:(id:string)=>Promise<boolean>;getAccount:()=>Promise<Account|null>}){
 const unit=input.unit_id,sync=input.action==="historian-sync-attendance",level=sync?0:await authorize();if(sync){if(!uuid(input.record_id)||!await authorizeSync(input.record_id))fail(403,"Attendance editing required");}else if(level<1)fail(403,"Historian access required");
 const table=api+"/rest/v1/toolbox_historian_archive",base={unit_id:"eq."+unit};
 const get=async(path:string,query:Record<string,string>):Promise<any[]>=>{const r=await fetcher(path+"?"+new URLSearchParams(query),{headers});if(!r.ok)fail(503,"Historian archive unavailable");const data=await r.json();if(!Array.isArray(data))fail(503,"Invalid archive response");return data;};
 const rpc=async(name:string,body:Record<string,unknown>)=>{const r=await fetcher(api+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify(body)});if(!r.ok){if(r.status===400||r.status===409){
   // Only forward known, safe validation messages. A rejected INSERT is atomic;
   // the editor may unlock its draft instead of treating it as an uncertain write.
   if(name==="reserve_toolbox_historian_operation"){
    const error=await r.json().catch(()=>null);
    if(error?.code==="P0001"&&error?.message==="Select a past, non-canceled event from this unit")fail(409,"This calendar event is no longer eligible. Refresh Troop History and select a completed, non-canceled event. No history record was reserved by this attempt.");
    if(error?.code==="P0001"&&error?.message==="A history record already references this calendar event")fail(409,"This event already has a history record. Open the existing entry in Troop History. No history record was reserved by this attempt.");
   }
   fail(409,"History record or settings changed; reopen or recover the previous save");
  }fail(503,"History operation could not be confirmed");}return r.json();};
 const snapshot=async(id:string)=>rpc("get_historian_attendance_snapshot",{p_unit_id:unit,p_id:id});
 const findAttendance=async(title:string,from:string,to:string,id:any)=>{if(id){if(!uuid(id))fail(400,"Invalid attendance association");const a=await snapshot(id);if(!a)fail(409,"Attendance record is unavailable for this unit");return a;}if(!title)return null;const list=await rpc("list_toolbox_historian_attendance",{p_unit_id:unit,p_from:from,p_to:to});const norm=(v:string)=>String(v||"").normalize("NFKC").trim().toLowerCase();const matches=Array.isArray(list)?list.filter(a=>norm(a.title)===norm(title)):[];return matches.length===1?await snapshot(matches[0].id):null;};
 const root= (await get(api+"/rest/v1/toolbox_google_feature_folders",{...base,feature_code:"eq.historian",select:"folder_id,resource_key,shared_drive"}))[0];
 const scoped=async(id:string)=>{if(!uuid(id))fail(400,"Invalid history record");const rows=await get(table,{...base,id:"eq."+id});const r=rows[0];if(!r||r.state==="trashed"||(level<2&&(r.state!=="ready"||r.status!=="published"||r.pending_operation)))fail(404,"History record unavailable");return r;};
 const recheck=async(min:number)=>{if(await authorize()<min)fail(403,"Historian access changed");};
 const confirmRead=async(r:any)=>{const latest=await scoped(r.id);if(latest.pending_operation||latest.version!==r.version||latest.status!==r.status||latest.file_id!==r.file_id)fail(409,"History record changed; reopen it");await recheck(r.status==="draft"?2:1);};
 const accountReady=!!root?.folder_id;
 const otherRoots=async()=> (await get(api+"/rest/v1/toolbox_google_feature_folders",{unit_id:"neq."+unit,feature_code:"eq.historian",select:"folder_id",folder_id:"not.is.null"})).map(r=>r.folder_id).filter(id=>typeof id==="string"&&id!==root?.folder_id);

 const stage=async(r:any,metadata:any,baseline:string|null)=>{if(!await rpc("stage_toolbox_historian_operation",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation,p_metadata:metadata,p_base_revision:baseline}))fail(409,"History reservation expired");};
 const finish=async(r:any,revision:string|null,metadata:any)=>rpc("finish_toolbox_historian_operation",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation,p_google_revision:revision,p_metadata:metadata});
 const claim=async(r:any)=>rpc("claim_toolbox_historian_recovery",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation,p_version:r.version});
 const synchronize=async(records:any[],drive:ReturnType<typeof historianDrive>,allowed:(r:any)=>Promise<boolean>)=>{
  let synchronized=0;for(const r of records){try{
   if(!r.attendance_id||!r.file_id||r.pending_operation&&r.operation_kind!=="attendance"||!await allowed(r))continue;
   const attendance=await rpc("get_historian_attendance_snapshot",{p_unit_id:unit,p_id:r.attendance_id});if(!attendance)continue;
   const op=r.pending_operation||crypto.randomUUID();
   const reserved=r.pending_operation?await claim(r):await rpc("reserve_toolbox_historian_operation",{p_unit_id:unit,p_id:r.id,p_actor:actor,p_operation:op,p_hash:await hash(["attendance",r.id,r.version]),p_kind:"attendance",p_version:r.version,p_calendar_key:r.calendar_event_key,p_title:r.title,p_starts_at:r.starts_at,p_ends_at:r.ends_at});
   let doc=await drive.read(r.file_id,r.id);const marker="basecamp_historian_operation_"+op.replace(/-/g,"");
   const metadata={...indexFields(r),...attendanceFields(attendance)};
   // A correction can change again while an earlier write is uncertain. Always
   // refresh the attendance range from the latest snapshot under the Docs revision,
   // retaining all narrative content, before committing the matching index version.
   await stage(reserved,metadata,doc.revisionId);
   if(!await allowed(r))continue;
   doc=await drive.replace(r.file_id,r.id,doc.revisionId,attendanceRequests(doc,attendance.attendees,attendance.adult_attendance_recorded,marker,attendance.guest_attendance_recorded===true||attendance.attendees.some((a:any)=>a.member_type==="guest")));
   if(!doc.namedRanges?.[marker])fail(409,"Attendance update marker could not be confirmed");
   await finish(reserved,doc.revisionId,metadata);synchronized++;
  }catch{/* Keep the durable dirty marker and recoverable operation for a later authorized visit. */}}
  return {synchronized,deferred:synchronized<records.length};
 };
 if(sync||input.action==="historian-sync-deferred"){
  if(!sync&&level<2)fail(403,"Historian edit access required");
  if(!accountReady)return {synchronized:0,deferred:true};
  const records=await get(table,{...base,...(sync?{attendance_id:"eq."+input.record_id}:{}),attendance_dirty:"eq.true",state:"eq.ready",order:"updated_at.asc,id.asc",limit:"20"});
  if(!records.length)return {synchronized:0,deferred:false};
  const a=await getAccount();if(!a)return {synchronized:0,deferred:true};
  const drive=historianDrive({root,unit,excludedRoots:await otherRoots(),token:await googleToken(a,fetcher,"historian-write"),fetcher});
  return await synchronize(records,drive,async r=>sync?await authorizeSync(r.attendance_id):await authorize()>=2);
 }
 if(input.action==="historian-list"){
  const rows=await get(table,{...base,state:"neq.trashed",order:"starts_at.desc,id.asc",limit:"2000",...(level<2?{status:"eq.published",pending_operation:"is.null"}:{})});
  let available_documents:{id:string;name:string}[]=[],discovery_error=false,write_ready=false;
  if(level>=2&&accountReady){const account=await getAccount();write_ready=!!account;
   if(account){try{
    const drive=historianDrive({root,unit,excludedRoots:await otherRoots(),token:await googleToken(account,fetcher,"historian-write"),fetcher});
    const available=await drive.discover();
    // Also exclude attached documents if a prior save has not yet written its Drive marker.
    const claimed=await get(table,{...base,select:"file_id",file_id:"not.is.null"});
    const used=new Set(claimed.map(r=>r.file_id));available_documents=available.filter(m=>!used.has(m.id));
   }catch{discovery_error=true;}}
  }
  await recheck(level>=2?2:1);return {level,configured:!!root?.folder_id,write_ready,create_ready:write_ready&&root?.shared_drive===true,available_documents,discovery_error,records:rows.filter(r=>level>=2||r.state==="ready").map(r=>{const result=publicRow(r);if(level<2)delete (result as any).document_id;return result;})};
 }
 if(input.action==="historian-attendance-options"){
  if(level<2)fail(403,"Historian edit access required");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.from_date)||!/^\d{4}-\d{2}-\d{2}$/.test(input.to_date))fail(400,"Select event dates first");
  if(input.history&&typeof input.history==="object"){const h=input.history as any;const result=await findAttendance(text(h.title),input.from_date,input.to_date,h.attendance_id);await recheck(2);return result;}const list=await rpc("list_toolbox_historian_attendance",{p_unit_id:unit,p_from:input.from_date,p_to:input.to_date});await recheck(2);return list;
 }
 if(!root?.folder_id)fail(409,"Configure the Historian folder in Google Integrations");
 const account=await getAccount();if(!account)fail(409,"Verify the unit Google service account first");
 // Only Historian write endpoints request the write scope; all ordinary Drive
 // read operations continue to request their original read-only scope.
 const editing=["historian-save","historian-trash","historian-recover"].includes(input.action);
 if(editing&&level<(input.action==="historian-trash"?3:2))fail(403,"Historian permission required");
 const drive=historianDrive({root,unit,excludedRoots:await otherRoots(),token:await googleToken(account,fetcher,editing||(input.action==="historian-read"&&level>=2)?"historian-write":true),fetcher});
 if(input.action==="historian-read"||input.action==="historian-view"){
  const r=await scoped(input.record_id);if(r.pending_operation)fail(409,"This record has an unfinished save; recover it from the history archive");
  if(r.version===0&&input.action==="historian-read"){await recheck(2);return {...publicRow(r),google_revision:null,narrative:[],full_text:""};}
  if(!r.file_id)fail(409,"History document has not been saved");
  if(input.action==="historian-view"){await drive.verifyDocument(r.file_id,r.id);const exported=await exportStructuredDocument({id:r.file_id,resourceKey:null},await googleToken(account,fetcher,true),fetcher);await drive.verifyDocument(r.file_id,r.id);await confirmRead(r);return {...publicRow(r),formatted_text:exported.text,format:exported.format};}
  const doc=await drive.read(r.file_id,r.id);await drive.verifyDocument(r.file_id,r.id);await confirmRead(r);const full_text=doc.body.content.map((p:any)=>(p.paragraph?.elements||[]).map((e:any)=>e.textRun?.content||"").join("")).join("");return {...publicRow(r),google_revision:doc.revisionId,narrative:readNarrative(doc),full_text};
 }

 if(input.action==="historian-recover"){
  let r=await scoped(input.record_id);if(r.version!==input.expected_version||!r.pending_operation)fail(409,"History operation changed; refresh the archive");
  const min=r.operation_kind==="trash"?3:2;await recheck(min);
  if(r.operation_kind==="attendance"){return await synchronize([r],drive,async()=>await authorize()>=2);}
  r=await claim(r);await recheck(min);
  if(r.operation_kind==="trash"){
   const id=r.file_id||await drive.findRecord(r.id);if(id){await recheck(3);await drive.trash(id,r.id);}
   await finish(r,null,null);return {recovered:true,trashed:true};
  }
  if(r.operation_kind!=="save")fail(409,"Unknown history operation");
  const id=r.file_id||await drive.findRecord(r.id);
  // No document revision was staged: the previous save never reached batchUpdate.
  // An attached file remains reserved for the same draft, without any Drive writes.
  if(r.version===0&&r.file_id&&!r.pending_base_revision){await recheck(2);const released=await rpc("release_toolbox_historian_operation",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation});return {recovered:true,needs_content:true,record:publicRow(released)};}
  if(id){
   if(r.file_id&&r.version===0)await drive.adopt(id,r.id);
   if(!r.file_id&&!await rpc("attach_toolbox_historian_document",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation,p_file_id:id}))fail(409,"History reservation expired");
   const doc=await drive.read(id,r.id),marker="basecamp_historian_operation_"+r.pending_operation.replace(/-/g,"");
   if(doc.namedRanges?.[marker]){
    if(!r.pending_metadata)fail(409,"Document metadata requires administrator review");
    const meta=r.pending_metadata,date=day(meta.starts_at);await recheck(2);
    if(r.version===0)await drive.renameAndMove(id,r.id,date.slice(0,4),meta.document_name||r.title);await finish(r,doc.revisionId,meta);return {recovered:true};
   }
   if(r.version===0?(r.pending_base_revision?doc.revisionId!==r.pending_base_revision:doc.body?.content?.at(-1)?.endIndex!==2):doc.revisionId!==(r.pending_base_revision||r.google_revision))fail(409,"Google document changed; administrator review required. No content was overwritten.");
  }else if(r.version>0)fail(409,"Saved Google document is missing; administrator review required");
  await recheck(2);const released=await rpc("release_toolbox_historian_operation",{p_unit_id:unit,p_id:r.id,p_operation:r.pending_operation});
  return {recovered:true,needs_content:true,record:publicRow(released)};
 }
 if(!uuid(input.record_id)||!uuid(input.operation_id)||!Number.isSafeInteger(input.expected_version)||Number(input.expected_version)<0)fail(400,"Invalid history operation");
 const baseArgs={p_unit_id:unit,p_id:input.record_id,p_actor:actor,p_operation:input.operation_id,p_version:input.expected_version};
 const finishArgs={p_unit_id:unit,p_id:input.record_id,p_operation:input.operation_id};
 if(input.action==="historian-trash"){
  const r=await scoped(input.record_id);if(r.version!==input.expected_version)fail(409,"Record changed; reopen it");
  await recheck(3);
  await rpc("reserve_toolbox_historian_operation",{...baseArgs,p_hash:await hash(["trash",r.id,r.version]),p_kind:"trash",p_calendar_key:r.calendar_event_key,p_title:r.title,p_starts_at:r.starts_at,p_ends_at:r.ends_at});
  await recheck(3);const id=r.file_id||await drive.findRecord(r.id);if(id)await drive.trash(id,r.id);
  await rpc("finish_toolbox_historian_operation",{...finishArgs,p_google_revision:null,p_metadata:null});return {trashed:true};
 }
 if(input.action!=="historian-save")fail(400,"Invalid Historian operation");
 const raw=input.history as any;if(!raw||typeof raw!=="object")fail(400,"Invalid history editor data");
 if(raw.calendar_event_key!==null&&(typeof raw.calendar_event_key!=="string"||!raw.calendar_event_key||raw.calendar_event_key.length>2000))fail(400,"Invalid calendar association");
 if(raw.attendance_id!==null&&!uuid(raw.attendance_id))fail(400,"Invalid attendance association");
 const originalName=text(raw.original_event_name).trim()||text(raw.title).trim();
 if(!originalName||originalName.length>200||/[\u0000-\u001f\u007f]/.test(originalName))fail(400,"Invalid original event name");
 if(!Number.isFinite(Date.parse(raw.starts_at))||!Number.isFinite(Date.parse(raw.ends_at)))fail(400,"Invalid event dates");
 const attendance=await findAttendance(originalName,day(raw.starts_at),day(raw.ends_at),raw.attendance_id);
 let content;try{content=validateHistoryContent({...raw,attendance_unavailable:!attendance,attendees:attendance?.attendees||[],attendance_recorded:!!attendance,adult_attendance_recorded:attendance?.adult_attendance_recorded===true,guest_attendance_recorded:attendance?.guest_attendance_recorded===true});}catch{fail(400,"Invalid event details or formatted narrative");}
 if(!content)fail(400,"Invalid history event");if(attendance&&(attendance.event_date<day(content.starts_at)||attendance.event_date>day(content.ends_at)))fail(400,"Attendance date must fall within the history event dates");
 const version=Number(input.expected_version),existing=(await get(table,{...base,id:"eq."+input.record_id}))[0],pre=version>0?await scoped(input.record_id):null;
 const selected=raw.document_id??null;
 if(selected!==null&&(typeof selected!=="string"||!/^[A-Za-z0-9_-]{10,200}$/.test(selected)))fail(400,"Invalid Google document");
 if(existing?.file_id&&selected&&selected!==existing.file_id)fail(409,"This history event already has a Google document");
 if(version===0&&!existing?.file_id&&!selected&&!root.shared_drive)fail(400,"Select an available Google document first");
 // Before reserving or marking a prepared document, ensure the Docs API can read its editable revision.
 if(version===0&&(selected||existing?.file_id)&&!existing?.pending_operation){try{await drive.preflight(selected||existing.file_id,input.record_id);}catch(e){if(e instanceof HistorianDriveError)fail(e.status,e.message+" No history record was reserved by this attempt.");throw e;}}
 const retryMarker="basecamp_historian_operation_"+input.operation_id.replace(/-/g,"");
 if(existing?.state==="ready"&&!existing.pending_operation&&existing.version===version+1&&existing.file_id){const d=await drive.read(existing.file_id,existing.id);if(d.namedRanges?.[retryMarker]){await recheck(2);return {...publicRow(existing),google_revision:d.revisionId,narrative:readNarrative(d)};}}
 if(pre&&pre.version!==version)fail(409,"Record changed; reopen it");
 const calendarKey=raw.calendar_event_key??null;
 if(pre&&!pre.pending_operation){const doc=await drive.read(pre.file_id,pre.id);if(doc.revisionId!==raw.google_revision||(!doc.namedRanges?.basecamp_historian_document&&doc.revisionId!==pre.google_revision))fail(409,"Google document changed outside BASE C.A.M.P.; administrator review required to preserve its content");}
 const opHash=await hash({content:{...content,prepared_by:"",updated_at:"",attendees:[],adult_attendance_recorded:false,guest_attendance_recorded:false},document_id:selected,attendance_id:raw.attendance_id,calendarKey,version,originalName});
 const metadata={...indexFields({...content,attendance_id:attendance?.id??null}),...attendanceFields(attendance),...(version===0?{document_name:originalName}:{})};
 await recheck(2);
 const r=await rpc("reserve_toolbox_historian_operation",{...baseArgs,p_hash:opHash,p_kind:"save",p_calendar_key:calendarKey,p_title:version===0?originalName:content.title,p_starts_at:content.starts_at,p_ends_at:content.ends_at});
 const date=day(content.starts_at),name=r.pending_metadata?.document_name||originalName,year=date.slice(0,4);
 if(!r.pending_metadata)await stage(r,metadata,raw.google_revision||null);
 await recheck(2);
 const id=r.file_id||selected||await drive.createOrRecover(r.id,year,name);
 if(!await rpc("attach_toolbox_historian_document",{...finishArgs,p_file_id:id}))fail(409,"History reservation expired");
 if(version===0)await drive.adopt(id,r.id);
 let doc=await drive.read(id,r.id);const marker="basecamp_historian_operation_"+input.operation_id.replace(/-/g,"");
 let committed= r.pending_metadata||metadata;
 if(!doc.namedRanges?.[marker]){
  if(version>0&&doc.revisionId!==raw.google_revision)fail(409,"Google document changed; recover this reservation before editing");
  if(version===0&&r.pending_base_revision&&doc.revisionId!==r.pending_base_revision)fail(409,"Google document changed during association; administrator review required");
  if(version===0&&!selected&&!r.file_id&&doc.body?.content?.at(-1)?.endIndex!==2)fail(409,"A recovered document already contains unconfirmed content");
  // Do not use user-supplied identity or time in the document.
  const author=(await get(api+"/rest/v1/profiles",{id:"eq."+actor,select:"display_name"}).catch(()=>[]))[0];
  content={...content,prepared_by:text(author?.display_name)||"Troop Historian",updated_at:new Date().toISOString()};
  await stage(r,metadata,doc.revisionId);committed=metadata;
  const requests=templateRequests(content,doc.body.content.at(-1)?.endIndex,doc.namedRanges,marker,version===0);
  await recheck(2);doc=await drive.replace(id,r.id,doc.revisionId,requests);
 }
 if(!doc.namedRanges?.[marker])fail(409,"History write marker could not be confirmed");
 await recheck(2);if(version===0)await drive.renameAndMove(id,r.id,year,name);
 const finished=await finish(r,doc.revisionId,committed);
 await recheck(2);return {...publicRow(finished),google_revision:doc.revisionId,narrative:readNarrative(doc)};
}
