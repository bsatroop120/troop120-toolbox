// Basecamp Trip Planner: private troop-owned, one-way Google Docs export.
// The publishable key is public; the revocable pairing key is in Script Properties only.
const TRIP_API="https://vionsmadqxigjmygqtoe.supabase.co"+"/rest/v1/rpc/";
const TRIP_PUBLIC_KEY="sb_publishable_JNtssN1rIQknWgW4oQhxNA_yMWPlH5Y";
const TRIP_OWNER="bsatroop120@gmail.com";

const TRIP_FILE_FIELDS="id,name,mimeType,ownedByMe,trashed,parents,properties,driveId,capabilities(canEdit)";
const TRIP_FOLDER="application/vnd.google-apps.folder",TRIP_DOCUMENT="application/vnd.google-apps.document";
const TRIP_ID=/^[A-Za-z0-9_-]{10,150}$/,TRIP_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRIP_SHAPE=[[5],[8],[4],[4],[4],[4],[4],[4],[4],[4],[3],[2],[9],[13,13,13],[4,4],[4,4],[2],[2],[2],[2],[5,5,5,5,5,5,5],[3],[9,9,9,9],[4],[4],[2],[4],[4],[1],[1],[3]];
const TRIP_STATUS={draft:"Draft",planning:"In Planning",ready:"Ready",completed:"Completed",cancelled:"Cancelled"};
function tripFail(code){throw new Error("Trip Planner: "+code);}
function tripKey(){
 if(Session.getEffectiveUser().getEmail().toLowerCase()!==TRIP_OWNER)tripFail("run under the troop-owned Google account");
 const key=PropertiesService.getScriptProperties().getProperty("TRIP_CONNECTION_KEY")||"";
 if(!/^[a-f0-9]{64}$/.test(key))tripFail("set TRIP_CONNECTION_KEY in Script Properties");
 return key;
}
function tripRpc(name,args){
 const r=UrlFetchApp.fetch(TRIP_API+name,{method:"post",contentType:"application/json",headers:{apikey:TRIP_PUBLIC_KEY},payload:JSON.stringify(args),muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true});
 if(r.getResponseCode()<200||r.getResponseCode()>=300)tripFail("Basecamp connection or job rejected");
 return JSON.parse(r.getContentText()||"null");
}
function tripMetadata(id){if(!TRIP_ID.test(id))tripFail("invalid Drive identifier");return Drive.Files.get(id,{fields:TRIP_FILE_FIELDS,supportsAllDrives:false});}
function tripPrivate(file,mime){
 if(!file||file.trashed||file.mimeType!==mime||file.ownedByMe!==true||file.driveId||file.capabilities?.canEdit!==true)tripFail("destination must be editable and troop-owned in My Drive");
 const p=Drive.Permissions.list(file.id,{fields:"nextPageToken,permissions(id,type,role,deleted)",pageSize:100,supportsAllDrives:false});
 if(p.nextPageToken||!Array.isArray(p.permissions)||p.permissions.length!==1||p.permissions[0].type!=="user"||p.permissions[0].role!=="owner"||p.permissions[0].deleted)tripFail("destination is not private; remove sharing before syncing");
 return file;
}
function tripFind(q){
 const p=Drive.Files.list({q:q+" and trashed = false",fields:"nextPageToken,files("+TRIP_FILE_FIELDS+")",pageSize:100,spaces:"drive"});
 const files=p.files||[];if(p.nextPageToken||files.length>1)tripFail("duplicate managed Drive item; resolve manually");return files[0]||null;
}
function tripYear(root,year){
 if(!/^\d{4}$/.test(year))tripFail("invalid year");
 let f=tripFind("'"+root.id+"' in parents and mimeType = '"+TRIP_FOLDER+"' and name = '"+year+"'");
 if(!f)f=Drive.Files.create({name:year,mimeType:TRIP_FOLDER,parents:[root.id],properties:{basecampTripYear:year}},null,{fields:TRIP_FILE_FIELDS});
 if(f.parents?.length!==1||f.parents[0]!==root.id)tripFail("year folder is outside the approved destination");return tripPrivate(f,TRIP_FOLDER);
}
function tripValidateJob(j){
 if(!j||!TRIP_UUID.test(j.id)||!TRIP_UUID.test(j.lease_id)||!Number.isInteger(j.version)||j.version<1||!TRIP_ID.test(j.template_id)||!TRIP_ID.test(j.folder_id)||j.folder_id===j.template_id||typeof j.title!=="string"||!j.title.trim()||!TRIP_STATUS[j.status]||!/^\d{4}-\d{2}-\d{2}$/.test(j.start_date)||!/^\d{4}-\d{2}-\d{2}$/.test(j.end_date)||!j.general||!j.adult_details||(j.document_id!=null&&!TRIP_ID.test(j.document_id)))tripFail("invalid job");
}
function tripCellText(c){return(c.content||[]).flatMap(p=>(p.paragraph?.elements||[]).map(e=>e.textRun?.content||"")).join("").replace(/\s+/g," ").trim();}
function tripClean(s){return String(s??"").replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\uE000-\uF8FF]/g," ");}
function tripMoney(v){return "$"+(Number(v)||0).toFixed(2);}
function tripNum(v){return Number(v)||0;}
function tripTotals(j){
 const g=j.general,a=j.adult_details,scouts=tripNum(g.scout_count),adults=tripNum(g.adult_count),count=scouts+adults,shared=tripNum(g.fuel)+tripNum(g.rental)+tripNum(g.other),per=count?shared/count:0;
 const named=(a.vehicles||[]).filter(v=>String(v.driver||"").trim()),valid=named.filter(v=>tripNum(v.belts)>=1&&tripNum(v.passengers)<=tripNum(v.belts)-1);
 return {scouts,adults,count,scoutCost:tripNum(g.food)+tripNum(g.scout_fee)+per,adultCost:tripNum(g.food)+tripNum(g.adult_fee)+per,estimated:tripNum(g.food)*count+tripNum(g.scout_fee)*scouts+tripNum(g.adult_fee)*adults+shared,belts:valid.reduce((s,v)=>s+tripNum(v.belts),0),passengers:valid.reduce((s,v)=>s+tripNum(v.passengers),0),drivers:valid.length};
}
function buildTripRequests(doc,j){
 tripValidateJob(j);
 const body=doc.body?.content||doc.tabs?.[0]?.documentTab?.body?.content||doc.tabs?.[0]?.body?.content;
 if(!Array.isArray(body))tripFail("template body unavailable");
 // Preserve historical copies; revised copies omit the water table and retain blank time spacers.
 const tables=body.filter(x=>x.table).map(x=>x.table.tableRows);
 const revised=tables.length===TRIP_SHAPE.length-1;
 const expected=revised?TRIP_SHAPE.filter((_,i)=>i!==18):TRIP_SHAPE;
 if(tables.length!==expected.length||tables.some((rows,i)=>rows.length!==expected[i].length||rows.some((r,k)=>r.tableCells.length!==expected[i][k])))tripFail("template table layout changed; review mapping");
 if(revised)tables.splice(18,0,null);
 const cell=(t,r,c)=>tables[t-1][r-1].tableCells[c-1];
 if(revised){
   if([[13,1,8],[13,1,9],[14,1,12],[14,1,13]].some(([t,r,c])=>tripCellText(cell(t,r,c))))tripFail("revised template time spacers must remain blank");
 }else if(!tripCellText(cell(13,1,8)).startsWith("Sunrise:")||!tripCellText(cell(14,1,12)).startsWith("Sunset:"))tripFail("legacy cost labels changed; review mapping");
 const anchors=[[2,1,8,"Packing List"],[3,1,1,"Trip Leader:"],[4,1,1,"2nd Adult:"],[5,1,1,"Trip Coordinator:"],[6,1,1,"Emergency Contact:"],[7,1,1,"Departure Location:"],[7,1,3,"Pickup Location:"],[8,1,1,"Departure Date:"],[9,1,1,"Departure Time:"],[10,1,1,"Destination Name:"],[10,1,3,"Driving Distance:"],[11,1,1,"Address:"],[12,1,1,"General Details:"],[13,1,1,"Scout Estimated Cost"],[13,1,3,"Food"],[13,1,5,"Fee:"],[14,1,1,"Adult Estimated Cost:"],[14,1,3,"Fuel:"],[14,1,6,"Rental:"],[14,1,9,"Other:"],[14,3,1,"Travel Money:"],[15,1,1,"Adults #"],[16,1,1,"Scouts #"],[17,1,1,"Purpose:"],[18,1,1,"Permits Needed/Closures:"],[19,1,1,"Sources of Drinking Water:"],[20,1,1,"Conditions / Potential Hazards:"],[21,1,1,"Driver"],[21,7,1,"Total:"],[22,1,1,"Equip. hauled by:"],[23,1,2,"Consent forms/Waiver"],[23,1,7,"Deposit/fee paid"],[23,2,2,"Health Forms"],[23,2,7,"Local requirements"],[23,3,2,"Reservation made"],[23,3,7,"Licenses and permits"],[23,4,2,"Insurance"],[24,1,1,"Event Coordinator:"],[25,1,1,"Nearest medical facility:"],[26,1,1,"Address:"],[27,1,1,"Nearest town:"],[28,1,1,"WFA-trained leaders:"],[31,1,2,"Weather Forecast (Projected)"]];
 for(const [t,r,c,label] of anchors)if(!(revised&&t===19)&&!tripCellText(cell(t,r,c)).startsWith(label))tripFail("template field label changed; review mapping");
 const headings=body.filter(x=>x.paragraph).flatMap(x=>x.paragraph.elements||[]).map(e=>e.textRun?.content||"").join("").replace(/\s+/g," ");
 if(!headings.includes("Event Title")||!headings.includes("Event Date(s)")||!headings.includes("Planned Itinerary"))tripFail("template headings changed; review mapping");
 const g=j.general,a=j.adult_details,t=tripTotals(j),fields=[];
 function add(t,r,c,value,link,clearLink=false){
  const f=cell(t,r,c),paragraphs=f.content||[];
  if(!paragraphs.length||paragraphs.some(p=>!p.paragraph)||!Number.isInteger(paragraphs[0].startIndex)||!Number.isInteger(paragraphs.at(-1).endIndex))tripFail("unsupported template cell");
  const start=paragraphs[0].startIndex,end=paragraphs.at(-1).endIndex-1;
  if(end<start)tripFail("invalid template range");fields.push({start,end,value:tripClean(value),link,clearLink});
 }
 const mapUrl=(g.address||g.destination)?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(g.address||g.destination):null;
 add(1,1,2,j.title);add(1,1,5,j.start_date+(j.end_date===j.start_date?"":" – "+j.end_date));add(2,1,2,g.event_type);add(2,1,8,"Packing List"+(g.packing_list?": "+g.packing_list:""),null,true);
 for(const [n,name,phone] of [[3,"trip_leader","trip_leader_phone"],[4,"second_adult","second_adult_phone"],[5,"coordinator","coordinator_phone"],[6,"emergency_contact","emergency_phone"],[24,"safety_coordinator","safety_phone"],[25,"medical_facility","medical_phone"],[27,"nearest_town","police_phone"],[28,"wfa","first_aid"]]){add(n,1,2,a[name]);add(n,1,4,a[phone]);}
 add(7,1,2,g.departure_location);add(7,1,4,g.pickup_location);add(8,1,2,j.start_date);add(8,1,4,j.end_date);add(9,1,2,g.departure_time);add(9,1,4,g.pickup_time);
 add(10,1,2,g.destination);add(10,1,4,g.distance?g.distance+" mi":"");add(11,1,2,g.address);add(11,1,3,"Map",mapUrl,true);
 const explanation="Planning status: "+TRIP_STATUS[j.status]+". Not a certification of safety or approval.\nEstimated trip total: "+tripMoney(t.estimated)+". Food and fees are per person; fuel, rental and other costs are trip totals split among "+t.count+" participants. Personal travel money is separate."+(t.count?"":" Enter headcount to allocate shared costs.");
 add(12,1,2,[g.details,explanation].filter(Boolean).join("\n\n"));add(13,1,2,tripMoney(t.scoutCost));add(13,1,4,tripMoney(g.food));add(13,1,6,"Scout "+tripMoney(g.scout_fee)+" / Adult "+tripMoney(g.adult_fee));
 add(14,1,2,tripMoney(t.adultCost));add(14,1,5,tripMoney(g.fuel));add(14,1,7,tripMoney(g.rental));add(14,1,10,tripMoney(g.other));add(14,3,2,tripMoney(g.travel_money));
 add(15,1,2,String(t.adults));add(16,1,2,String(t.scouts));add(17,1,2,g.purpose);add(18,1,2,g.permits);add(20,1,2,g.hazards);
 for(let i=0;i<5;i++){const v=a.vehicles?.[i]||{};for(const [k,c] of [["driver",1],["type",2],["belts",3],["passengers",4],["trailer",5]])add(21,i+2,c,v[k]);}
 add(21,7,3,String(t.belts));add(21,7,4,String(t.passengers));add(22,1,2,a.equipment);
 for(const [r,left,right] of [[1,"consent","deposit"],[2,"health","local"],[3,"reservation","permits"],[4,"insurance","other"]]){
  const l=a.checklist?.[left]||{},rr=a.checklist?.[right]||{};add(23,r,1,l.done?"Done":"Open");add(23,r,4,l.by);add(23,r,6,rr.done?"Done":"Open");add(23,r,9,rr.by);if(right==="other")add(23,r,7,rr.label||"Other Requirement");
 }
 add(26,1,2,a.medical_address);
 const required=Math.max(0,t.count-t.drivers),short=Math.max(0,required-t.passengers);
 const transport="Transportation: "+t.drivers+" valid named drivers; "+t.passengers+" passenger seats for "+required+" passengers."+(short?" Additional seats needed: "+short+".":" Verify actual drivers and seat belts.")+(t.drivers>t.adults?" Driver count exceeds adult headcount.":"");
 add(29,1,1,[g.notes,transport].filter(Boolean).join("\n\n"));add(30,1,1,g.itinerary);add(31,1,2,"Weather Forecast (Projected)"+(g.forecast?"\n"+g.forecast:""));
 fields.sort((a,b)=>b.start-a.start);
 for(let i=1;i<fields.length;i++)if(fields[i].end>=fields[i-1].start)tripFail("overlapping template ranges");
 const requests=[];
 for(const f of fields){
  if(f.end>f.start)requests.push({deleteContentRange:{range:{startIndex:f.start,endIndex:f.end}}});
  if(f.value){requests.push({insertText:{location:{index:f.start},text:f.value}});
   if(f.link||f.clearLink)requests.push({updateTextStyle:{range:{startIndex:f.start,endIndex:f.start+f.value.length},textStyle:f.link?{link:{url:f.link}}:{},fields:"link"}});
  }
 }
 requests.push({replaceAllText:{containsText:{text:"Totals are auto-updated every 1 min.",matchCase:true},replaceText:"Totals calculated by Basecamp."}});
 return requests;
}
function tripCopyOrOpen(j,root,year){
 const name=(j.start_date+" - "+j.title).slice(0,200);
 let file=j.document_id?tripMetadata(j.document_id):tripFind("properties has { key='basecampTripId' and value='"+j.id+"' }");
 if(!file){
  const source=tripMetadata(j.template_id);
  if(source.mimeType!==TRIP_DOCUMENT||source.trashed)tripFail("template must be a native Google Doc");
  buildTripRequests(Docs.Documents.get(j.template_id),j);
  file=Drive.Files.copy({name,parents:[year.id],properties:{basecampTripId:j.id,basecampTemplateId:j.template_id}},j.template_id,{fields:TRIP_FILE_FIELDS,supportsAllDrives:false});
 }
 if(file.id===j.template_id||file.properties?.basecampTripId!==j.id||file.parents?.length!==1)tripFail("refusing to modify an unmanaged document");
 tripPrivate(file,TRIP_DOCUMENT);
 if(file.parents[0]!==year.id){
  const old=tripPrivate(tripMetadata(file.parents[0]),TRIP_FOLDER);
  if(old.parents?.length!==1||old.parents[0]!==root.id||!/^\d{4}$/.test(old.name))tripFail("managed document was moved outside the destination");
  file=Drive.Files.update({name},file.id,null,{addParents:year.id,removeParents:old.id,fields:TRIP_FILE_FIELDS,supportsAllDrives:false});
 }else if(file.name!==name)file=Drive.Files.update({name},file.id,null,{fields:TRIP_FILE_FIELDS,supportsAllDrives:false});
 tripPrivate(file,TRIP_DOCUMENT);if(file.parents?.length!==1||file.parents[0]!==year.id)tripFail("document not in approved year folder");return file;
}
function syncTripPlans(){
 const key=tripKey(),lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 try{
  const deadline=Date.now()+180000;
  for(let n=0;n<5&&Date.now()<deadline;n++){
   const j=tripRpc("claim_toolbox_trip_drive_job",{p_token:key});if(!j)return;
   tripValidateJob(j);const started=Date.now();let documentId=null,ok=false;
   try{
    const root=tripPrivate(tripMetadata(j.folder_id),TRIP_FOLDER),year=tripYear(root,j.start_date.slice(0,4)),file=tripCopyOrOpen(j,root,year);
    const doc=Docs.Documents.get(file.id),requests=buildTripRequests(doc,j);
    if(!doc.revisionId||Date.now()-started>240000)tripFail("revision or lease unavailable");
    tripPrivate(tripMetadata(root.id),TRIP_FOLDER);tripPrivate(tripMetadata(year.id),TRIP_FOLDER);tripPrivate(tripMetadata(file.id),TRIP_DOCUMENT);
    Docs.Documents.batchUpdate({writeControl:{requiredRevisionId:doc.revisionId},requests},file.id);documentId=file.id;ok=true;
   }catch(err){
    const msg=String(err?.message||"");console.warn(msg.startsWith("Trip Planner: ")?msg:"Trip Planner: Google document write failed; verify permissions, template and quotas.");
   }
   const ack=tripRpc("finish_toolbox_trip_drive_job",{p_token:key,p_id:j.id,p_lease:j.lease_id,p_version:j.version,p_document_id:documentId,p_success:ok});
   if(ack!==true)tripFail("job acknowledgment rejected; retry will use managed document marker");
  }
 }finally{lock.releaseLock();}
}
function installTripPlannerTrigger(){
 tripKey();syncTripPlans();
 for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncTripPlans")ScriptApp.deleteTrigger(t);
 ScriptApp.newTrigger("syncTripPlans").timeBased().everyMinutes(5).create();
}
function stopTripPlannerTrigger(){tripKey();for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==="syncTripPlans")ScriptApp.deleteTrigger(t);}
