// Troop-owned event information documents, separate from private Trip Planner files.
// Paste the narrow pairing key into Script Properties, never into source.
const EVENT_API="https://vionsmadqxigjmygqtoe.supabase.co/rest/v1/rpc/";
const EVENT_PUBLIC_KEY="sb_publishable_JNtssN1rIQknWgW4oQhxNA_yMWPlH5Y";
const EVENT_OWNER="bsatroop120@gmail.com";
const EVENT_ID=/^[A-Za-z0-9_-]{10,150}$/;
const EVENT_UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const EVENT_FIELDS="id,name,mimeType,ownedByMe,trashed,parents,properties,driveId,capabilities(canEdit)";
const EVENT_FOLDER="application/vnd.google-apps.folder",EVENT_DOC="application/vnd.google-apps.document";
function eventFail(code){throw new Error("Event Documents: "+code);}
function eventKey(){
 if(Session.getEffectiveUser().getEmail().toLowerCase()!==EVENT_OWNER)eventFail("run under the troop-owned Google account");
 const key=PropertiesService.getScriptProperties().getProperty("EVENT_DOC_CONNECTION_KEY")||"";
 if(!/^[a-f0-9]{64}$/.test(key))eventFail("set EVENT_DOC_CONNECTION_KEY in Script Properties");
 return key;
}
function eventRpc(name,args){
 const r=UrlFetchApp.fetch(EVENT_API+name,{method:"post",contentType:"application/json",headers:{apikey:EVENT_PUBLIC_KEY},payload:JSON.stringify(args),muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true});
 if(r.getResponseCode()<200||r.getResponseCode()>=300)eventFail("Basecamp connection or job rejected");
 return JSON.parse(r.getContentText()||"null");
}
function eventMetadata(id){if(!EVENT_ID.test(id))eventFail("invalid Drive identifier");return Drive.Files.get(id,{fields:EVENT_FIELDS,supportsAllDrives:false});}
function eventPrivate(file,mime){
 if(!file||file.trashed||file.mimeType!==mime||file.ownedByMe!==true||file.driveId||file.capabilities?.canEdit!==true)eventFail("destination must be editable and troop-owned in My Drive");
 const p=Drive.Permissions.list(file.id,{fields:"nextPageToken,permissions(id,type,role,deleted)",pageSize:100,supportsAllDrives:false});
 if(p.nextPageToken||!Array.isArray(p.permissions)||p.permissions.length!==1||p.permissions[0].type!=="user"||p.permissions[0].role!=="owner"||p.permissions[0].deleted)eventFail("event information folder and documents must remain private in Google Drive");
 return file;
}
function eventValidateJob(j){
 if(!j||!EVENT_UUID.test(j.id)||!EVENT_UUID.test(j.lease_id)||!EVENT_ID.test(j.folder_id)||typeof j.title!=="string"||!j.title.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(j.start_date)||!/^\d{4}-\d{2}-\d{2}$/.test(j.end_date)||(j.document_id!=null&&!EVENT_ID.test(j.document_id)))eventFail("invalid job");
}
function eventFind(id){
 const p=Drive.Files.list({q:"properties has { key='basecampEventId' and value='"+id+"' } and trashed = false",fields:"nextPageToken,files("+EVENT_FIELDS+")",pageSize:100,spaces:"drive"});
 const files=p.files||[];if(p.nextPageToken||files.length>1)eventFail("duplicate managed event document; resolve manually");return files[0]||null;
}
function eventOpen(j,folder){
 let file=j.document_id?eventMetadata(j.document_id):eventFind(j.id);
 if(!file)file=Drive.Files.create({name:(j.start_date+" - "+j.title).slice(0,200),mimeType:EVENT_DOC,parents:[folder.id],properties:{basecampEventId:j.id}},null,{fields:EVENT_FIELDS,supportsAllDrives:false});
 if(file.properties?.basecampEventId!==j.id||file.parents?.length!==1||file.parents[0]!==folder.id)eventFail("refusing unmanaged document or file outside the approved folder");
 return eventPrivate(file,EVENT_DOC);
}
function eventText(content){
 if(!Array.isArray(content))return "";
 return content.map(item=>{
  if(item.paragraph)return (item.paragraph.elements||[]).map(e=>e.textRun?.content||"").join("");
  if(item.table)return (item.table.tableRows||[]).map(r=>(r.tableCells||[]).map(c=>eventText(c.content).trim()).join(" | ")).join("\n")+"\n";
  if(item.tableOfContents)return eventText(item.tableOfContents.content);
  return "";
 }).join("");
}
function eventDocumentText(doc){
 if(!doc||(!Array.isArray(doc.body?.content)&&!Array.isArray(doc.tabs)))eventFail("document content unavailable");
 const chunks=[];
 function walk(tabs){for(const t of tabs||[]){if(t.documentTab?.body?.content)chunks.push(eventText(t.documentTab.body.content));walk(t.childTabs);}}
 if(Array.isArray(doc.tabs)&&doc.tabs.length)walk(doc.tabs);else chunks.push(eventText(doc.body.content));
 return chunks.join("\n").replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\uE000-\uF8FF]/g," ").trim();
}
function eventStarter(j){
 return j.title+"\n\nEvent Information\n\nDetails:\n\nDeparture and Return:\n\nCost and Payment:\n\nWhat to Bring:\n\nOther Notes:\n";
}
function syncEventDocuments(){
 const key=eventKey(),lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 try{
  const deadline=Date.now()+60000;
  for(let n=0;n<5&&Date.now()<deadline;n++){
   const j=eventRpc("claim_toolbox_event_doc_job",{p_token:key});if(!j)return;
   eventValidateJob(j);let id=null,body=null,ok=false;
   try{
    const folder=eventPrivate(eventMetadata(j.folder_id),EVENT_FOLDER),file=eventOpen(j,folder);
    // Initialize only a new, still-empty unacknowledged file; never overwrite leader edits.
    let doc=Docs.Documents.get(file.id);
    if(!j.document_id&&!eventDocumentText(doc)){
     if(!doc.revisionId)eventFail("document revision unavailable");
     Docs.Documents.batchUpdate({writeControl:{requiredRevisionId:doc.revisionId},requests:[{insertText:{location:{index:1},text:eventStarter(j)}}]},file.id);
    }
    doc=Docs.Documents.get(file.id,{includeTabsContent:true});body=eventDocumentText(doc);
    if(body.length>40000)eventFail("event information exceeds the Basecamp text limit");
    eventPrivate(eventMetadata(folder.id),EVENT_FOLDER);eventPrivate(eventMetadata(file.id),EVENT_DOC);
    id=file.id;ok=true;
   }catch(err){
    const msg=String(err?.message||"");console.warn(msg.startsWith("Event Documents: ")?msg:"Event Documents: Google document sync failed; verify ownership, permissions and quotas.");
   }
   if(eventRpc("finish_toolbox_event_doc_job",{p_token:key,p_id:j.id,p_lease:j.lease_id,p_document_id:id,p_body_text:ok?body:null,p_success:ok})!==true)eventFail("job acknowledgment rejected; retry uses the managed file marker");
  }
 }finally{lock.releaseLock();}
}
function installEventDocumentsTrigger(){
 eventKey();syncEventDocuments();
 for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncEventDocuments")ScriptApp.deleteTrigger(t);
 ScriptApp.newTrigger("syncEventDocuments").timeBased().everyMinutes(5).create();
}
function stopEventDocumentsTrigger(){eventKey();for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncEventDocuments")ScriptApp.deleteTrigger(t);}
