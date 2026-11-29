"use strict";
window.createBasecampPlcAgendas=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
 const idPattern=/^[A-Za-z0-9_-]{10,200}$/,yearPattern=/^20\d{2}$/;
 let seq=0,active=false,busy=false,selectedYear="",selectedId="",docs=[],sourceReady=false,sourceBaseline="";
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
  el("plc-agenda-year").disabled=busy||!el("plc-agenda-year").options.length;
  el("plc-agenda-month").disabled=busy||!docs.length;
  el("plc-agenda-source-url").disabled=busy||!sourceReady;
  el("plc-agenda-source-save").disabled=busy||!sourceReady||!getAdminUnit()||el("plc-agenda-source-url").value.trim()===sourceBaseline;
 }
 function clearPreview(){el("plc-agenda-preview").hidden=true;el("plc-agenda-frame").removeAttribute("src");el("plc-agenda-original").removeAttribute("href");el("plc-agenda-document-title").textContent="";}
 function close(){active=false;seq++;busy=false;docs=[];sourceReady=false;sourceBaseline="";el("plc-agenda-source-url").value="";el("plc-agenda-year").replaceChildren();el("plc-agenda-month").replaceChildren();el("plc-agenda-config").hidden=true;clearPreview();controls();message("plc-agenda-status","");message("plc-agenda-config-status","");}
 function reset(){close();selectedYear="";selectedId="";}
 const monthName=n=>new Intl.DateTimeFormat("en-US",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2020,n-1,1)));
 function display(id){
  const row=docs.find(d=>d.id===id);clearPreview();if(!row)return;
  selectedId=row.id;el("plc-agenda-month").value=row.id;el("plc-agenda-document-title").textContent=monthName(row.month)+" "+selectedYear;
  const base="https://docs.google.com/document/d/"+row.id;
  el("plc-agenda-original").href=base+"/edit";
  el("plc-agenda-frame").title=row.title+" — read-only Google Docs preview";
  el("plc-agenda-frame").src=base+"/preview";
  el("plc-agenda-preview").hidden=false;
 }
 function years(data,preferred){
  const values=[...new Set((Array.isArray(data)?data:[]).filter(v=>typeof v==="string"&&yearPattern.test(v)))].sort((a,b)=>b.localeCompare(a));
  el("plc-agenda-year").replaceChildren(...values.map(v=>new Option(v,v)));
  selectedYear=values.includes(preferred)?preferred:values[0]||"";
  el("plc-agenda-year").value=selectedYear;return selectedYear;
 }
 function showDocuments(data,preferred){
  docs=(Array.isArray(data)?data:[]).filter(d=>d&&typeof d.id==="string"&&idPattern.test(d.id)&&typeof d.title==="string"&&Number.isInteger(d.month)&&d.month>=1&&d.month<=12).sort((a,b)=>b.month-a.month||a.title.localeCompare(b.title));
  const counts=new Map();for(const row of docs)counts.set(row.month,(counts.get(row.month)||0)+1);
  el("plc-agenda-month").replaceChildren(...docs.map(row=>new Option(counts.get(row.month)>1?row.title:monthName(row.month),row.id)));
  clearPreview();
  if(!docs.length){selectedId="";message("plc-agenda-status","No agendas found for "+selectedYear+".");return}
  display(docs.some(row=>row.id===preferred)?preferred:docs[0].id);message("plc-agenda-status","");
 }
 function ticket(){
  const u=getUnit(),g=getGeneration(),call=++seq;
  return {u,valid:()=>visible()&&u===getUnit()&&g===getGeneration()&&call===seq};
 }
 async function load(preferredYear=selectedYear,preferredId=selectedId,readConfig=false){
  if(!getUnit()||!visible())return;
  const {u,valid}=ticket();busy=true;docs=[];clearPreview();el("plc-agenda-month").replaceChildren();controls();message("plc-agenda-status","Loading PLC agendas…");
  try{
   if(readConfig){
    const admin=getAdminUnit()===u;el("plc-agenda-config").hidden=!admin;
    if(admin){
     sourceReady=false;controls();
     const {data,error}=await client.from("toolbox_plc_agenda_source").select("folder_id,resource_key").eq("unit_id",u).maybeSingle();
     if(!valid())return;
     if(error){message("plc-agenda-config-status","Unable to read the archive source. Check the database deployment.",true);}
     else{sourceBaseline=sourceUrl(data);el("plc-agenda-source-url").value=sourceBaseline;sourceReady=true;message("plc-agenda-config-status","");if(!data)el("plc-agenda-config").open=true;}
    }
   }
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
 function open(){if(active&&visible())return;active=true;void load(selectedYear,selectedId,true)}
 el("plc-agenda-refresh").addEventListener("click",()=>void load(selectedYear,selectedId,false));
 el("plc-agenda-year").addEventListener("change",()=>void load(el("plc-agenda-year").value,"",false));
 el("plc-agenda-month").addEventListener("change",()=>display(el("plc-agenda-month").value));
 el("plc-agenda-source-url").addEventListener("input",controls);
 el("plc-agenda-source-form").addEventListener("submit",async e=>{
  e.preventDefault();const u=getAdminUnit();if(!u||u!==getUnit()||!visible()||busy||!sourceReady)return;
  const parsed=parseFolder(el("plc-agenda-source-url").value.trim());if(!parsed){message("plc-agenda-config-status","Enter a valid Google Drive folder URL.",true);return}
  const {valid}=ticket();busy=true;controls();message("plc-agenda-config-status","Saving archive folder…");
  try{const {data,error}=await client.rpc("set_toolbox_plc_agenda_source",{p_unit_id:u,p_folder_id:parsed.folder_id,p_resource_key:parsed.resource_key});
   if(!valid())return;
   if(error||data!==true)throw Error();
   sourceBaseline=sourceUrl(parsed);el("plc-agenda-source-url").value=sourceBaseline;message("plc-agenda-config-status","Archive folder saved.");el("plc-agenda-config").open=false;selectedYear="";selectedId="";void load("","",false);
  }catch{if(valid())message("plc-agenda-config-status","Unable to save the archive folder.",true)}
  finally{if(valid()){busy=false;controls()}}
 });
 return {open,close,reset};
};
