"use strict";
window.createBasecampMeetingPlans=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
 function normalizeYears(data){return [...new Set((Array.isArray(data)?data:[]).filter(v=>typeof v==="string"&&/^20\d{2}$/.test(v)))].sort((a,b)=>b.localeCompare(a))}
 function validDate(value){if(typeof value!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value}
 function normalizePlans(data){return (Array.isArray(data)?data:[]).filter(d=>d&&typeof d.id==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(d.id)&&typeof d.title==="string"&&validDate(d.date)&&d.year===d.date.slice(0,4)&&(d.end_date===null||validDate(d.end_date)&&d.end_date>=d.date)&&["application/vnd.google-apps.document","application/vnd.openxmlformats-officedocument.wordprocessingml.document"].includes(d.mime_type)).sort((a,b)=>b.date.localeCompare(a.date)||(b.end_date||b.date).localeCompare(a.end_date||a.date)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id))}
 function planLinks(row){const native=row.mime_type==="application/vnd.google-apps.document";const base=native?"https://docs.google.com/document/d/"+row.id:"https://drive.google.com/file/d/"+row.id;return {preview:base+"/preview",original:base+(native?"/edit":"/view"),print:base+(native?"/export?format=pdf":"/view"),native}}
 function chooseLatest(values,preferred){return values.includes(preferred)?preferred:values[0]||""}
 let previewSeq=0,previewUrl=null;
 let seq=0,active=false,adminMode=false,busy=false,selectedYear="",selectedId="",yearValues=[],docs=[],sourceReady=false,sourceBaseline="";
 const visible=()=>active&&!el("leadership-reports-panel").hidden&&!el("leadership-meetings-content").hidden;
 function parseFolder(value){
  try{const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?$/),key=u.searchParams.get("resourcekey");
   if(u.origin!=="https://drive.google.com"||u.username||u.password||!m||key&&!/^[A-Za-z0-9_-]{1,200}$/.test(key))return null;
   return {folder_id:m[1],resource_key:key||null};
  }catch{return null}
 }
 function sourceUrl(row){return row?"https://drive.google.com/drive/folders/"+row.folder_id+(row.resource_key?"?resourcekey="+encodeURIComponent(row.resource_key):""):""}
 function controls(){
  el("meeting-plan-refresh").disabled=busy;
  for(const b of el("meeting-plan-years").querySelectorAll("button"))b.disabled=busy;
  el("meeting-plan-source-url").disabled=busy||!sourceReady;
  el("meeting-plan-source-save").disabled=busy||!sourceReady||!getAdminUnit()||el("meeting-plan-source-url").value.trim()===sourceBaseline;
 }
 function clearPreview(){
  previewSeq++;el("meeting-plan-preview").hidden=true;el("meeting-plan-actions").hidden=true;
  el("meeting-plan-frame").hidden=true;el("meeting-plan-frame").removeAttribute("src");
  el("meeting-plan-word-preview").hidden=true;el("meeting-plan-word-preview").replaceChildren();
  for(const id of ["meeting-plan-original","meeting-plan-print","meeting-plan-download"])el(id).removeAttribute("href");
  if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
  el("meeting-plan-preview-note").textContent="";el("meeting-plan-document-title").textContent="Meeting Plans";
 }
 function close(){active=false;adminMode=false;seq++;busy=false;yearValues=[];docs=[];selectedYear="";selectedId="";sourceReady=false;sourceBaseline="";el("meeting-plan-source-url").value="";el("meeting-plan-years").replaceChildren();el("meeting-plan-navigation").hidden=true;el("meeting-plan-config").hidden=true;clearPreview();controls();message("meeting-plan-status","");message("meeting-plan-config-status","");}
 function reset(){close();selectedYear="";selectedId="";}
 const dateName=(d,withYear=false)=>new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",...(withYear?{year:"numeric"}:{}),timeZone:"UTC"}).format(new Date(d+"T00:00:00Z"));
 function planLabel(row){return dateName(row.date)+(row.end_date?" – "+dateName(row.end_date,row.end_date.slice(0,4)!==row.year):"")}
 function planTitle(row){return row.title}

 async function display(id){
  const row=docs.find(d=>d.id===id);clearPreview();if(!row)return;
  selectedId=row.id;
  for(const b of el("meeting-plan-years").querySelectorAll("[data-agenda-id]")){
   if(b.dataset.agendaId===selectedId)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
  }
  const links=planLinks(row),unit=getUnit(),generation=getGeneration(),call=previewSeq;
  const valid=()=>visible()&&unit===getUnit()&&generation===getGeneration()&&call===previewSeq&&selectedId===id;
  el("meeting-plan-document-title").textContent=planTitle(row);
  message("meeting-plan-status","Loading meeting plan…");
  try{
   const {data,error}=await client.functions.invoke("meeting-plans",{body:{unit_id:unit,action:"read",document_id:id}});
   if(!valid())return;
   if(error){
    let detail="";
    try{const response=error.context;if(response&&typeof response.status==="number"){const payload=await response.clone().json();if(typeof payload?.error==="string"&&payload.error.length<250)detail=payload.error;}}catch{}
    throw Error(detail||"Unable to retrieve the meeting plan. Check Basecamp access or refresh.");
   }
   if(!(data instanceof Blob)||data.size<4||data.size>10*1024*1024)throw Error("The meeting plan service returned an invalid document.");
   const type=links.native?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document";
   const file=new Blob([data],{type}),header=new Uint8Array(await file.slice(0,5).arrayBuffer());
   if(!valid())return;
   if(links.native?String.fromCharCode(...header)!=="%PDF-":!(header[0]===80&&header[1]===75&&header[2]===3&&header[3]===4))throw Error("The meeting plan service returned an unexpected file format.");
   previewUrl=URL.createObjectURL(file);
   const download=el("meeting-plan-download");download.href=previewUrl;
   download.download=row.title.replace(/[^A-Za-z0-9 _.-]/g,"_")+(links.native?".pdf":".docx");
   const print=el("meeting-plan-print");print.hidden=!links.native;
   if(links.native){print.href=previewUrl;print.title="Print meeting plan (open printable PDF)";print.setAttribute("aria-label","Open printable meeting plan PDF in a new tab");}
   el("meeting-plan-original").href=links.original;
   el("meeting-plan-actions").hidden=false;
   if(links.native){
    const frame=el("meeting-plan-frame");frame.title=row.title+" — read-only preview";frame.src=previewUrl;frame.hidden=false;
    el("meeting-plan-preview-note").textContent="Read-only Basecamp preview. Use Download if your browser cannot display the PDF. Open Original requires separate Google Drive access.";
   }else{
    const article=el("meeting-plan-word-preview");
    try{
     const fragment=await window.basecampWordPreview(file);
     if(!valid())return;
     article.replaceChildren(fragment);article.hidden=false;
     el("meeting-plan-preview-note").textContent="Simplified read-only Word preview. Download the original Word file to view complete formatting or print it. Open Original requires separate Google Drive access.";
    }catch{
     if(!valid())return;
     el("meeting-plan-preview-note").textContent="The Word preview could not be rendered. Download the original Word file to view or print it.";
    }
   }
   if(!valid())return;
   el("meeting-plan-preview").hidden=false;message("meeting-plan-status","");
  }catch(error){if(valid()){clearPreview();el("meeting-plan-document-title").textContent=planTitle(row);message("meeting-plan-status",error instanceof Error?error.message:"Unable to display the meeting plan.",true);}}
 }
 function years(data,preferred){
  yearValues=normalizeYears(data);
  selectedYear=chooseLatest(yearValues,preferred);
  const nav=el("meeting-plan-years");nav.replaceChildren();
  for(const year of yearValues){
   const group=document.createElement("div");group.className="meeting-plan-year-group";
   const b=document.createElement("button");b.type="button";b.className="meeting-plan-year-button";b.textContent=year;
   const months=document.createElement("div");months.id="meeting-plan-months-"+year;months.className="meeting-plan-month-buttons";
   months.setAttribute("role","group");months.setAttribute("aria-label",year+" meeting plans");months.hidden=year!==selectedYear;
   b.setAttribute("aria-controls",months.id);b.setAttribute("aria-expanded",String(year===selectedYear));
   b.addEventListener("click",()=>{if(!busy&&visible()&&selectedYear!==year){years(yearValues,year);showDocuments("")}});
   group.append(b,months);nav.append(group);
  }
  el("meeting-plan-navigation").hidden=!yearValues.length;
  controls();return selectedYear;
 }
 function showDocuments(preferred){
  const plans=docs.filter(d=>d.year===selectedYear);
  const group=el("meeting-plan-months-"+selectedYear);if(!group)return;
  group.replaceChildren();clearPreview();
  if(!plans.length){
   selectedId="";const note=document.createElement("p");note.className="small meeting-plan-empty";note.textContent="No meeting plans";group.append(note);
   message("meeting-plan-status","No meeting plans found for "+selectedYear+".");return;
  }
  const counts=new Map();for(const row of plans)counts.set(planLabel(row),(counts.get(planLabel(row))||0)+1);
  for(const row of plans){
   const b=document.createElement("button");b.type="button";b.className="meeting-plan-month-button";
   b.textContent=counts.get(planLabel(row))>1?row.title:planLabel(row);b.dataset.agendaId=row.id;
   b.setAttribute("aria-label",row.title);
   b.addEventListener("click",()=>{if(!busy&&visible()&&docs.some(d=>d.id===row.id))void display(row.id)});
   group.append(b);
  }
  void display(chooseLatest(plans.map(row=>row.id),preferred));controls();
 }
 function ticket(){
  const u=getUnit(),g=getGeneration(),call=++seq;
  return {u,valid:()=>visible()&&u===getUnit()&&g===getGeneration()&&call===seq};
 }
 async function load(preferredYear=selectedYear,preferredId=selectedId,readConfig=false){
  if(!getUnit()||!visible())return;
  const {u,valid}=ticket();busy=true;docs=[];selectedId="";clearPreview();if(yearValues.length)years(yearValues,preferredYear);controls();message("meeting-plan-status","Loading meeting plans…");
  try{
   if(readConfig){
    const admin=adminMode&&!!getAdminUnit()&&getAdminUnit()===u;el("meeting-plan-config").hidden=!admin;
    if(admin){
     sourceReady=false;controls();
     const {data,error}=await client.from("toolbox_meeting_plan_source").select("folder_id,resource_key").eq("unit_id",u).maybeSingle();
     if(!valid())return;
     if(error){message("meeting-plan-config-status","Unable to read the archive source. Check the database deployment.",true);}
     else{sourceBaseline=sourceUrl(data);el("meeting-plan-source-url").value=sourceBaseline;sourceReady=true;message("meeting-plan-config-status","");el("meeting-plan-config").open=true;}
    }
   }
   const result=await client.functions.invoke("meeting-plans",{body:{unit_id:u,action:"list"}});
   if(!valid())return;
   if(result.error||!result.data)throw Error();
   if(!result.data.configured){years([],"");message("meeting-plan-status","The meeting plan archive has not been connected. Contact a troop administrator.");return;}
   docs=normalizePlans(result.data.documents);
   const year=years(docs.map(d=>d.year),preferredYear);
   if(!year){message("meeting-plan-status","No dated meeting plans found in the configured folder or its archive.");return}
   showDocuments(preferredId);
  }catch{if(valid())message("meeting-plan-status","Unable to load meeting plans. Check the archive configuration, Drive access and deployment.",true)}
  finally{if(valid()){busy=false;controls()}}
 }
 function open(asAdmin=false){const next=!!asAdmin&&!!getAdminUnit()&&getAdminUnit()===getUnit();if(active&&visible()&&adminMode===next)return;close();active=true;adminMode=next;void load("","",true)}
 el("meeting-plan-refresh").addEventListener("click",()=>void load(selectedYear,selectedId,false));
 el("meeting-plan-source-url").addEventListener("input",controls);
 el("meeting-plan-source-form").addEventListener("submit",async e=>{
  e.preventDefault();const u=getAdminUnit();if(!adminMode||!u||u!==getUnit()||!visible()||busy||!sourceReady)return;
  const parsed=parseFolder(el("meeting-plan-source-url").value.trim());if(!parsed){message("meeting-plan-config-status","Enter a valid Google Drive folder URL.",true);return}
  const {valid}=ticket();busy=true;controls();message("meeting-plan-config-status","Saving archive folder…");
  try{const {data,error}=await client.rpc("set_toolbox_meeting_plan_source",{p_unit_id:u,p_folder_id:parsed.folder_id,p_resource_key:parsed.resource_key});
   if(!valid())return;
   if(error||data!==true)throw Error();
   sourceBaseline=sourceUrl(parsed);el("meeting-plan-source-url").value=sourceBaseline;message("meeting-plan-config-status","Archive folder saved.");el("meeting-plan-config").open=true;selectedYear="";selectedId="";void load("","",false);
  }catch{if(valid())message("meeting-plan-config-status","Unable to save the archive folder.",true)}
  finally{if(valid()){busy=false;controls()}}
 });
 return {open,close,reset};
};
