"use strict";
window.createBasecampPlcAgendas=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
 function normalizeYears(data){return [...new Set((Array.isArray(data)?data:[]).filter(v=>typeof v==="string"&&/^20\d{2}$/.test(v)))].sort((a,b)=>b.localeCompare(a))}
 function normalizeAgendas(data){return (Array.isArray(data)?data:[]).filter(d=>d&&typeof d.id==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(d.id)&&typeof d.title==="string"&&Number.isInteger(d.month)&&d.month>=1&&d.month<=12).sort((a,b)=>b.month-a.month||a.title.localeCompare(b.title)||a.id.localeCompare(b.id))}
 function chooseLatest(values,preferred){return values.includes(preferred)?preferred:values[0]||""}
 let seq=0,active=false,adminMode=false,settingsOnly=false,busy=false,selectedYear="",selectedId="",yearValues=[],docs=[],sourceReady=false,sourceBaseline="";
 const visible=()=>active&&!el("leadership-reports-panel").hidden&&!el("leadership-plc-content").hidden;
 function parseFolder(value){
  try{const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,200})\/?$/),key=u.searchParams.get("resourcekey");
   if(u.origin!=="https://drive.google.com"||u.username||u.password||!m||key&&!/^[A-Za-z0-9_-]{1,200}$/.test(key))return null;
   return {folder_id:m[1],resource_key:key||null};
  }catch{return null}
 }
 function sourceUrl(row){return row?"https://drive.google.com/drive/folders/"+row.folder_id+(row.resource_key?"?resourcekey="+encodeURIComponent(row.resource_key):""):""}
 function controls(){
  el("plc-agenda-refresh").disabled=busy;
  for(const b of el("plc-agenda-years").querySelectorAll("button"))b.disabled=busy;
  el("plc-agenda-source-url").disabled=busy||!sourceReady;
  el("plc-agenda-source-save").disabled=busy||!sourceReady||!getAdminUnit()||el("plc-agenda-source-url").value.trim()===sourceBaseline;
 }
 let disposeDocument;
 function clearPreview(){disposeDocument?.();disposeDocument=null;el("plc-agenda-preview").hidden=true;el("plc-agenda-actions").hidden=true;el("plc-agenda-frame").removeAttribute("src");el("plc-agenda-original").removeAttribute("href");el("plc-agenda-print").removeAttribute("href");el("plc-agenda-document-title").textContent="PLC Agendas";}
 function close(){active=false;adminMode=false;settingsOnly=false;seq++;busy=false;yearValues=[];docs=[];selectedYear="";selectedId="";sourceReady=false;sourceBaseline="";el("plc-agenda-source-url").value="";el("plc-agenda-years").replaceChildren();el("plc-agenda-navigation").hidden=true;el("plc-agenda-config").hidden=true;clearPreview();controls();message("plc-agenda-status","");message("plc-agenda-config-status","");}
 function reset(){close();selectedYear="";selectedId="";}
 const monthName=n=>new Intl.DateTimeFormat("en-US",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2020,n-1,1)));
 function display(id){
  const row=docs.find(d=>d.id===id);clearPreview();if(!row)return;
  selectedId=row.id;
  for(const b of el("plc-agenda-years").querySelectorAll("[data-agenda-id]")){
   if(b.dataset.agendaId===selectedId)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
  }
  el("plc-agenda-document-title").textContent=monthName(row.month)+" "+selectedYear+" PLC Agenda";
  const base="https://docs.google.com/document/d/"+row.id;
  el("plc-agenda-print").href=base+"/export?format=pdf";
  el("plc-agenda-original").href=base+"/edit";
  el("plc-agenda-actions").hidden=false;
  el("plc-agenda-frame").title=row.title+" — read-only Google Docs preview";
  if(window.mountGoogleDocument){
   const unit=getUnit(),generation=getGeneration(),year=selectedYear;
   el("plc-agenda-print").hidden=true;el("plc-agenda-print").removeAttribute("href");
   disposeDocument=window.mountGoogleDocument({frame:el("plc-agenda-frame"),actions:el("plc-agenda-actions"),
    status:el("plc-agenda-preview").querySelector(".plc-agenda-preview-note"),title:row.title,
    valid:()=>visible()&&unit===getUnit()&&generation===getGeneration()&&year===selectedYear&&selectedId===row.id,
    request:(format,signal)=>window.requestGoogleExport(client,"plc-agendas",{unit_id:unit,action:"document",year,document_id:row.id,format},signal)});
  }else el("plc-agenda-frame").src=base+"/preview";
  el("plc-agenda-preview").hidden=false;
 }
 function years(data,preferred){
  yearValues=normalizeYears(data);
  selectedYear=chooseLatest(yearValues,preferred);
  const nav=el("plc-agenda-years");nav.replaceChildren();
  for(const year of yearValues){
   const group=document.createElement("div");group.className="plc-agenda-year-group";
   const b=document.createElement("button");b.type="button";b.className="plc-agenda-year-button";b.textContent=year;
   const months=document.createElement("div");months.id="plc-agenda-months-"+year;months.className="plc-agenda-month-buttons";
   months.setAttribute("role","group");months.setAttribute("aria-label",year+" agendas");months.hidden=year!==selectedYear;
   b.setAttribute("aria-controls",months.id);b.setAttribute("aria-expanded",String(year===selectedYear));
   b.addEventListener("click",()=>{if(!busy&&visible()&&selectedYear!==year)void load(year,"",false)});
   group.append(b,months);nav.append(group);
  }
  el("plc-agenda-navigation").hidden=!yearValues.length;
  controls();return selectedYear;
 }
 function showDocuments(data,preferred){
  docs=normalizeAgendas(data);
  const group=el("plc-agenda-months-"+selectedYear);if(!group)return;
  group.replaceChildren();clearPreview();
  if(!docs.length){
   selectedId="";const note=document.createElement("p");note.className="small plc-agenda-empty";note.textContent="No agendas";group.append(note);
   message("plc-agenda-status","No agendas found for "+selectedYear+".");return;
  }
  const counts=new Map();for(const row of docs)counts.set(row.month,(counts.get(row.month)||0)+1);
  for(const row of docs){
   const b=document.createElement("button");b.type="button";b.className="plc-agenda-month-button";
   b.textContent=counts.get(row.month)>1?row.title:monthName(row.month);b.dataset.agendaId=row.id;
   b.setAttribute("aria-label",row.title);
   b.addEventListener("click",()=>{if(!busy&&visible()&&docs.some(d=>d.id===row.id))display(row.id)});
   group.append(b);
  }
  display(chooseLatest(docs.map(row=>row.id),preferred));controls();message("plc-agenda-status","");
 }
 function ticket(){
  const u=getUnit(),g=getGeneration(),call=++seq;
  return {u,valid:()=>visible()&&u===getUnit()&&g===getGeneration()&&call===seq};
 }
 async function load(preferredYear=selectedYear,preferredId=selectedId,readConfig=false){
  if(!getUnit()||!visible())return;
  const {u,valid}=ticket();busy=true;docs=[];selectedId="";clearPreview();if(yearValues.length)years(yearValues,preferredYear);controls();message("plc-agenda-status","Loading PLC agendas…");
  try{
   if(readConfig){
    const admin=adminMode&&!!getAdminUnit()&&getAdminUnit()===u;el("plc-agenda-config").hidden=!admin;
    if(admin){
     sourceReady=false;controls();
     const {data,error}=await client.from("toolbox_plc_agenda_source").select("folder_id,resource_key").eq("unit_id",u).maybeSingle();
     if(!valid())return;
     if(error){message("plc-agenda-config-status","Unable to read the archive source. Check the database deployment.",true);}
     else{sourceBaseline=sourceUrl(data);el("plc-agenda-source-url").value=sourceBaseline;sourceReady=true;message("plc-agenda-config-status","");el("plc-agenda-config").open=true;}
    }
   }
   if(settingsOnly){message("plc-agenda-status","");return;}
   const initial=await client.functions.invoke("plc-agendas",{body:{unit_id:u,action:"years"}});
   if(!valid())return;
   if(initial.error||!initial.data)throw Error();
   if(!initial.data.configured){years([],"");message("plc-agenda-status","The PLC agenda archive has not been connected. Contact a troop administrator.");return;}
   const year=years(initial.data.years,preferredYear);
   if(!year){message("plc-agenda-status","No year folders found in the configured archive.");return}
   const result=await client.functions.invoke("plc-agendas",{body:{unit_id:u,action:"list",year}});
   if(!valid())return;
   if(result.error||!result.data?.configured)throw Error();
   if(!Array.isArray(result.data.years)||!result.data.years.includes(year)){years(result.data.years,"");message("plc-agenda-status","The archive changed. Refresh to select an available year.",true);return;}
   showDocuments(result.data.documents,preferredId);
  }catch{if(valid())message("plc-agenda-status","Unable to load PLC agendas. Check the archive configuration, Drive access and deployment.",true)}
  finally{if(valid()){busy=false;controls()}}
 }
 function open(asAdmin=false,onlySettings=false){const next=!!asAdmin&&!!getAdminUnit()&&getAdminUnit()===getUnit(),only=next&&!!onlySettings;if(active&&visible()&&adminMode===next&&settingsOnly===only)return;close();active=true;adminMode=next;settingsOnly=only;void load("","",true)}
 el("plc-agenda-refresh").addEventListener("click",()=>void load(selectedYear,selectedId,false));
 el("plc-agenda-source-url").addEventListener("input",controls);
 el("plc-agenda-source-form").addEventListener("submit",async e=>{
  e.preventDefault();const u=getAdminUnit();if(!adminMode||!u||u!==getUnit()||!visible()||busy||!sourceReady)return;
  const parsed=parseFolder(el("plc-agenda-source-url").value.trim());if(!parsed){message("plc-agenda-config-status","Enter a valid Google Drive folder URL.",true);return}
  const {valid}=ticket();busy=true;controls();message("plc-agenda-config-status","Saving archive folder…");
  try{const {data,error}=await client.rpc("set_toolbox_plc_agenda_source",{p_unit_id:u,p_folder_id:parsed.folder_id,p_resource_key:parsed.resource_key});
   if(!valid())return;
   if(error||data!==true)throw Error();
   sourceBaseline=sourceUrl(parsed);el("plc-agenda-source-url").value=sourceBaseline;message("plc-agenda-config-status","Archive folder saved.");el("plc-agenda-config").open=true;selectedYear="";selectedId="";void load("","",false);
  }catch{if(valid())message("plc-agenda-config-status","Unable to save the archive folder.",true)}
  finally{if(valid()){busy=false;controls()}}
 });
 return {open,close,reset};
};
