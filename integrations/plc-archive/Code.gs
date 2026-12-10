// Private, troop-owned, one-way PDF archive. Do not deploy as a public web app.
const PLC_API="https://vionsmadqxigjmygqtoe.supabase.co/rest/v1/rpc/";
const PLC_PUBLIC_KEY="sb_publishable_JNtssN1rIQknWgW4oQhxNA_yMWPlH5Y";
const PLC_OWNER="bsatroop120@gmail.com";
const PLC_ID=/^[A-Za-z0-9_-]{10,150}$/,PLC_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLC_FIELDS="id,name,mimeType,ownedByMe,trashed,parents,properties,driveId,capabilities(canEdit)";
const PLC_FOLDER="application/vnd.google-apps.folder",PLC_PDF="application/pdf";
function plcFail(message){throw new Error("PLC archive: "+message);}
function plcOwner(){
 if(Session.getEffectiveUser().getEmail().toLowerCase()!==PLC_OWNER)plcFail("run under the troop-owned account");
}
function plcKey(){
 plcOwner();
 const key=PropertiesService.getScriptProperties().getProperty("PLC_ARCHIVE_CONNECTION_KEY")||"";
 if(!/^[a-f0-9]{64}$/.test(key))plcFail("connection key is not configured");return key;
}
function plcRpc(name,args){
 const result=UrlFetchApp.fetch(PLC_API+name,{method:"post",contentType:"application/json",headers:{apikey:PLC_PUBLIC_KEY},payload:JSON.stringify(args),muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true});
 if(result.getResponseCode()<200||result.getResponseCode()>=300)plcFail("connection or job rejected");return JSON.parse(result.getContentText()||"null");
}
function plcMetadata(id){if(!PLC_ID.test(id))plcFail("invalid Drive identifier");return Drive.Files.get(id,{fields:PLC_FIELDS,supportsAllDrives:false});}
function plcPrivate(file,mime){
 if(!file||file.trashed||file.mimeType!==mime||file.ownedByMe!==true||file.driveId||file.capabilities?.canEdit!==true)plcFail("destination must be editable and troop-owned in My Drive");
 const p=Drive.Permissions.list(file.id,{fields:"nextPageToken,permissions(id,type,role,emailAddress,deleted)",pageSize:100,supportsAllDrives:false});
 const approved=(PropertiesService.getScriptProperties().getProperty("PLC_ARCHIVE_APPROVED_SHARED_EMAILS")||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
 if(p.nextPageToken||!Array.isArray(p.permissions)||p.permissions.filter(x=>x.type==="user"&&x.role==="owner"&&!x.deleted).length!==1||p.permissions.some(x=>x.deleted||x.type!=="user"||(x.role!=="owner"&&(!x.emailAddress||!approved.includes(x.emailAddress.toLowerCase())||!['reader','writer','commenter'].includes(x.role)))))plcFail("destination has unapproved sharing; review permissions before archiving youth records");
 return file;
}
function plcFind(q){
 const result=Drive.Files.list({q:q+" and trashed = false",fields:"nextPageToken,files("+PLC_FIELDS+")",pageSize:100,spaces:"drive"});
 const files=result.files||[];if(result.nextPageToken||files.length>1)plcFail("duplicate archive item; resolve manually");return files[0]||null;
}
function plcFolder(parent,name){
 if(!/^[A-Za-z0-9-]{1,30}$/.test(name))plcFail("invalid folder name");
 let f=plcFind("'"+parent.id+"' in parents and mimeType = '"+PLC_FOLDER+"' and name = '"+name+"'");
 if(!f)f=Drive.Files.create({name,mimeType:PLC_FOLDER,parents:[parent.id]},null,{fields:PLC_FIELDS});
 if(f.parents?.length!==1||f.parents[0]!==parent.id)plcFail("folder moved outside destination");return plcPrivate(f,PLC_FOLDER);
}
function plcEscape(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function plcRender(j){
 const p=j.payload||{},esc=plcEscape,parts=["<html><head><style>body{font-family:Arial,sans-serif;font-size:10pt}h1{font-size:16pt}h2{font-size:12pt;margin-top:14pt}p{white-space:pre-wrap}section{page-break-inside:avoid}</style></head><body>"];
 if(j.kind==="minutes"){
  parts.push("<h1>PLC Minutes</h1><p>"+esc(j.meeting_date)+"</p>");
  const sections=p.content?.sections||{};
  const names={opening:"Opening",attendance:"Attendance & Previous Minutes",reports:"Leadership Position PLC Reports",events:"Event Planning / Upcoming Events",meetings:"Troop Meeting Layout",old:"Old Business & Past Events",new:"New Business",spl:"SPL Report",scoutmaster:"Scoutmaster Minute"};
  for(const [key,label] of Object.entries(names)){
   const s=sections[key]||{};parts.push("<section><h2>"+esc(label)+"</h2>");
   if(key==="attendance"&&p.attendance_data?.available)parts.push("<p>Present: "+esc(p.attendance_data.present)+" · Absent: "+esc(p.attendance_data.absent)+" · Attendance: "+esc(p.attendance_data.percentage===null?"No eligible records":p.attendance_data.percentage+"%")+"</p>");
   for(const item of s.items||[])parts.push("<p>"+esc(item.text)+"</p>"+(item.note?"<p>Notes: "+esc(item.note)+"</p>":""));
   for(const [field,label2] of [["guests","Special guests"],["corrections","Previous minutes corrections"],["overview","ASPL overview"],["minute","Scoutmaster Minute"]])if(s[field])parts.push("<p>"+esc(label2)+": "+esc(s[field])+"</p>");
   parts.push("</section>");
  }
  if(p.content?.unclassified?.length){parts.push("<h2>Other agenda content</h2>");for(const block of p.content.unclassified)parts.push("<p>"+esc(block.text)+"</p>");}
  if(p.content?.reportNotes){parts.push("<h2>Additional report notes</h2>");for(const [id,note] of Object.entries(p.content.reportNotes)){const report=(p.linked_reports||[]).find(r=>r.id===id);if(note)parts.push("<p>"+esc(report?[report.owner_name,report.position_code].filter(Boolean).join(" · "):"Report")+": "+esc(note)+"</p>");}}
 }else{
  parts.push("<h1>Leadership Report</h1><p>"+esc(j.meeting_date)+" · "+esc(p.owner_name)+" · "+esc(p.position_code)+(p.late?" · Late report":"")+"</p>");
  const questions=Array.isArray(p.questions)&&p.questions.length===3?p.questions:p.position_code==="quartermaster"?["Equipment & Supply Needs","Additional Concerns","Plans & Recommendations"]:p.position_code==="patrol-leader"?["Challenges & Concerns","Additional Achievements","Plans & Recommendations"]:[p.position_code==="senior-patrol-leader"||p.position_code==="assistant-senior-patrol-leader"?"Leadership Performance & Progress":"Performance & Progress","Challenges & Concerns","Plans & Recommendations"];
  (p.answers||[]).forEach((a,i)=>parts.push("<h2>"+esc(questions[i]||"Response")+"</h2><p>"+esc(a.nothingToReport?"Nothing to Report":a.text)+"</p>"));
  if(p.participation_data){
   const data=p.participation_data,percent=(present,eligible)=>eligible?present+"/"+eligible+" ("+(Math.round(1000*present/eligible)/10)+"%)":"No eligible records";
   parts.push("<h2>Individual participation</h2>");
   if(data.unverified_sheet_count)parts.push("<p>"+esc(data.unverified_sheet_count)+" attendance sheet(s) excluded until verified.</p>");
   if(!data.individuals?.length)parts.push("<p>No eligible attendance records are available.</p>");
   const totals={},groups={};
   const fields=["meeting_since_present","meeting_since_eligible","event_since_present","event_since_eligible","meeting_ytd_present","meeting_ytd_eligible","event_ytd_present","event_ytd_eligible"];
   for(const i of data.individuals||[]){const key=i.patrol_id||"unassigned";if(!groups[key])groups[key]={name:i.patrol_name||"Unassigned"};for(const f of fields){totals[f]=(totals[f]||0)+(Number(i[f])||0);groups[key][f]=(groups[key][f]||0)+(Number(i[f])||0);}}
   const counts=(label,i)=>"<p>"+esc(label)+" — Meetings since PLC: "+esc(percent(i.meeting_since_present,i.meeting_since_eligible))+" · Events since PLC: "+esc(percent(i.event_since_present,i.event_since_eligible))+" · Meetings YTD: "+esc(percent(i.meeting_ytd_present,i.meeting_ytd_eligible))+" · Events YTD: "+esc(percent(i.event_ytd_present,i.event_ytd_eligible))+"</p>";
   if(data.individuals?.length)parts.push(counts("Total",totals));for(const group of Object.values(groups))parts.push(counts(group.name,group));
   for(const i of data.individuals||[])parts.push("<p>"+esc(i.patrol_name||"Unassigned")+" · "+esc(i.display_name)+"<br>Meetings since PLC: "+esc(percent(i.meeting_since_present,i.meeting_since_eligible))+" · Events since PLC: "+esc(percent(i.event_since_present,i.event_since_eligible))+"<br>Meetings YTD: "+esc(percent(i.meeting_ytd_present,i.meeting_ytd_eligible))+" · Events YTD: "+esc(percent(i.event_ytd_present,i.event_ytd_eligible))+"</p>");
   if(data.advancement){
    const a=data.advancement,count=v=>v===null||v===undefined?"Not available":String(v);
    parts.push("<h2>Earned advancement</h2><p>"+esc(a.covered_count+"/"+a.roster_count+" active Scouts have published BIAR records; "+a.current_count+" current.")+"</p>",
     "<p>"+esc("Ranks / merit badges since PLC: "+count(a.ranks_since)+" / "+count(a.badges_since)+" · YTD: "+count(a.ranks_ytd)+" / "+count(a.badges_ytd))+"</p>");
    for(const i of a.individuals||[]){
     parts.push("<p>"+esc(i.display_name+" · "+i.patrol_name+": "+(i.has_export?"Ranks / badges since PLC "+count(i.ranks_since)+" / "+count(i.badges_since)+" · YTD "+count(i.ranks_ytd)+" / "+count(i.badges_ytd):"No published advancement record"))+"</p>");
     for(const award of i.awards||[])parts.push("<p>"+esc(award.date+" · "+award.kind+": "+award.title)+"</p>");
    }
   }
   if(data.advancement_note)parts.push("<p>"+esc(data.advancement_note)+"</p>");
  }
  if(p.equipment_data){parts.push("<h2>Equipment status</h2>");for(const i of p.equipment_data.current_exceptions||[])parts.push("<p>"+esc([i.name,i.asset_tag,i.condition,i.status,i.assigned_to].filter(Boolean).join(" · "))+"</p>");parts.push("<h2>Inventory changes</h2>");for(const i of p.equipment_data.changes||[])parts.push("<p>"+esc([i.date,i.action,i.name,i.reason].filter(Boolean).join(" · "))+"</p>");}
 }
 parts.push("</body></html>");return parts.join("");
}
function plcName(j,collision){
 const suffix=j.kind==="minutes"?"PLC Minutes":((j.payload.owner_name||"Scout")+" - "+(j.payload.position_code||"Report")+(j.payload.late?" - Late":""));
 const ending=collision?" - "+j.minutes_id.slice(0,8)+" - Revision "+j.revision+".pdf":".pdf";
 return (j.meeting_date+" - "+suffix).replace(/[\\/:*?"<>|\x00-\x1f]/g,"_").slice(0,200-ending.length)+ending;
}
function plcArchive(j,root){
 if(!j||!PLC_UUID.test(j.id)||!PLC_UUID.test(j.minutes_id)||!PLC_UUID.test(j.lease_id)||!/^\d{4}-\d{2}-\d{2}$/.test(j.meeting_date)||!Number.isInteger(j.revision)||!['minutes','report'].includes(j.kind))plcFail("invalid job");
 const year=plcFolder(root,j.meeting_date.slice(0,4));
 const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],month=Number(j.meeting_date.slice(5,7));
 if(month<1||month>12)plcFail("invalid meeting month");
 const monthly=plcFolder(year,j.meeting_date.slice(5,7)+"-"+months[month-1]);
 const target=j.kind==='report'?plcFolder(monthly,'Reports'):monthly;
 let file=plcFind("properties has { key='basecampPlcJobId' and value='"+j.id+"' }");
 if(file){if(file.parents?.length!==1||file.parents[0]!==target.id)plcFail("managed PDF moved outside destination");return plcPrivate(file,PLC_PDF);}
 const base=plcName(j,false),escaped=base.replace(/\\/g,"\\\\").replace(/'/g,"\\'");
 const collision=!!plcFind("'"+target.id+"' in parents and name = '"+escaped+"'");
 let name=plcName(j,collision);
 if(collision&&plcFind("'"+target.id+"' in parents and name = '"+name.replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'")){
  // Two different report jobs can have the same title, meeting and revision.
  // Keep both immutable and give the later job a deterministic distinct name.
  name=name.replace(/\.pdf$/,"").slice(0,145)+" - Job "+j.id+".pdf";
  if(plcFind("'"+target.id+"' in parents and name = '"+name.replace(/\\/g,"\\\\").replace(/'/g,"\\'")+"'"))plcFail("archive filename collision; review managed item");
 }
 const pdf=HtmlService.createHtmlOutput(plcRender(j)).getBlob().getAs(MimeType.PDF).setName(name);
 plcPrivate(plcMetadata(root.id),PLC_FOLDER);plcPrivate(plcMetadata(target.id),PLC_FOLDER);
 file=Drive.Files.create({name,mimeType:PLC_PDF,parents:[target.id],properties:{basecampPlcJobId:j.id}},pdf,{fields:PLC_FIELDS});
 return plcPrivate(file,PLC_PDF);
}
function syncPlcArchive(){
 const key=plcKey(),lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 try{for(let i=0;i<5;i++){
  const job=plcRpc("claim_plc_drive_job",{p_token:key});if(!job)return;
  let file=null,ok=false;
  try{file=plcArchive(job,plcPrivate(plcMetadata(job.folder_id),PLC_FOLDER));ok=true;}
  catch(err){const msg=String(err?.message||"");console.warn(msg.startsWith("PLC archive: ")?msg:"PLC archive: PDF upload failed; check permissions and quotas.");}
  if(plcRpc("finish_plc_drive_job",{p_token:key,p_id:job.id,p_lease:job.lease_id,p_file_id:file?.id||null,p_success:ok})!==true)plcFail("job acknowledgment rejected");
 }}finally{lock.releaseLock();}
}
function installPlcArchiveTrigger(){plcKey();syncPlcArchive();for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncPlcArchive")ScriptApp.deleteTrigger(t);ScriptApp.newTrigger("syncPlcArchive").timeBased().everyMinutes(5).create();}
function stopPlcArchiveTrigger(){plcKey();for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncPlcArchive")ScriptApp.deleteTrigger(t);}

// Manual isolated live-Drive smoke test. No connection key, Supabase RPC,
// existing archive folder, real minutes, youth identity or trigger is used.
// Keep the generated private folder for the owner's PDF-content inspection.
function plcSandboxOwnerOnly(file,mime){
 plcPrivate(file,mime);
 const p=Drive.Permissions.list(file.id,{fields:"nextPageToken,permissions(type,role,emailAddress,deleted)",pageSize:100,supportsAllDrives:false});
 if(p.nextPageToken||p.permissions?.length!==1||p.permissions[0].type!=="user"||p.permissions[0].role!=="owner"||p.permissions[0].deleted)plcFail("sandbox must be owner-only");
 return file;
}
function verifyPlcArchiveSandbox(){
 plcOwner();
 const root=plcSandboxOwnerOnly(Drive.Files.create({name:"PLC-Archive-Test-"+Utilities.getUuid().slice(0,8),mimeType:PLC_FOLDER},null,{fields:PLC_FIELDS}),PLC_FOLDER);
 if(!root.name?.startsWith("PLC-Archive-Test-"))plcFail("unexpected sandbox folder");
 const base={minutes_id:Utilities.getUuid(),lease_id:Utilities.getUuid(),meeting_date:"2000-01-15",revision:1};
 const minutes={...base,id:Utilities.getUuid(),kind:"minutes",payload:{content:{sections:{new:{items:[{text:"FICTIONAL ARCHIVE TEST — NOT TROOP MINUTES",note:"Fictional original note."}]}}}}};
 const report={...base,id:Utilities.getUuid(),kind:"report",payload:{owner_name:"Fictional Test Scout",position_code:"scribe",questions:["Fictional test question","Challenges & Concerns","Plans & Recommendations"],answers:[{text:"FICTIONAL TEST REPORT"}]}};
 const corrected={...minutes,id:Utilities.getUuid(),revision:2,payload:{content:{sections:{new:{items:[{text:"FICTIONAL CORRECTION — NOT TROOP MINUTES",note:"Fictional corrected note."}]}}}}};
 const originals=[minutes,report,corrected].map(j=>plcSandboxOwnerOnly(plcArchive(j,root),PLC_PDF));
 for(let i=0;i<originals.length;i++){
  const file=originals[i],job=[minutes,report,corrected][i];
  const retry=plcArchive(job,root);
  if(retry.id!==file.id)plcFail("sandbox retry created a duplicate");
  const bytes=DriveApp.getFileById(file.id).getBlob().getBytes();
  if(bytes.length<100||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")plcFail("sandbox file is not a valid PDF header");
  const target=plcSandboxOwnerOnly(plcMetadata(file.parents[0]),PLC_FOLDER);
  const month=job.kind==="report"?plcSandboxOwnerOnly(plcMetadata(target.parents[0]),PLC_FOLDER):target;
  const year=plcSandboxOwnerOnly(plcMetadata(month.parents[0]),PLC_FOLDER);
  if(month.name!=="01-Jan"||year.name!=="2000"||year.parents?.length!==1||year.parents[0]!==root.id||(job.kind==="report"&&target.name!=="Reports"))plcFail("sandbox archive path mismatch");
 }
 if(new Set(originals.map(f=>f.id)).size!==3||originals[0].name===originals[2].name)plcFail("sandbox revision not preserved");
 const result={status:"PASS",folder:"https://drive.google.com/drive/folders/"+root.id,pdfs:originals.map(f=>({name:f.name,url:"https://drive.google.com/file/d/"+f.id+"/view"}))};
 console.log(JSON.stringify(result));
 return result;
}
