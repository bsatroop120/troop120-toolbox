"use strict";
window.BasecampEventDocumentRules=(()=>{
 const driveId=/^[A-Za-z0-9_-]{10,150}$/;
 function folderId(value){
  const s=String(value||"").trim();
  if(!s)return null;
  if(driveId.test(s))return s;
  try{
   const u=new URL(s),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,150})\/?$/);
   if(u.origin==="https://drive.google.com"&&m&&!u.username&&!u.password)return m[1];
  }catch{}
  throw Error("Enter a Google Drive folder link or ID.");
 }
 return {folderId,driveId};
})();
window.createBasecampEventDetails=function({client,el,getUnit,getGeneration,eventWhen,eventLink,rsvp,goBack}){
 let seq=0,current=null;
 function reset(){
  seq++;current=null;el("event-detail-title").textContent="";el("event-detail-when").textContent="";el("event-detail-location").textContent="";el("event-detail-source").textContent="";
  el("event-detail-rsvp").replaceChildren();el("event-detail-document").textContent="";el("event-detail-document").hidden=true;
  el("event-detail-status").textContent="";el("event-detail-synced").textContent="";el("event-detail-doc-link").hidden=true;el("event-detail-doc-link").removeAttribute("href");el("event-detail-source-link").hidden=true;el("event-detail-source-link").removeAttribute("href");el("event-detail-refresh").disabled=true;
 }
 function status(text,error=false){const n=el("event-detail-status");n.textContent=text;n.dataset.error=String(error);}
 async function load(){
  if(!current)return;
  const {e,key,unit,generation}=current,ticket=++seq;
  const valid=()=>ticket===seq&&getUnit()===unit&&getGeneration()===generation&&!el("event-details-panel").hidden;
  el("event-detail-refresh").disabled=true;el("event-detail-document").hidden=true;el("event-detail-document").textContent="";el("event-detail-synced").textContent="";
  el("event-detail-doc-link").hidden=true;el("event-detail-doc-link").removeAttribute("href");status("Loading event information…");
  try{
   const {data,error}=await client.rpc("get_toolbox_event_doc",{p_unit_id:unit,p_event_key:key});
   if(!valid())return;
   if(error||!data)throw error||Error();
   const labels={disabled:"Event Documents is not connected yet.",pending:"The event document is queued for automatic creation or synchronization.",error:"The Google Doc could not be synchronized. An administrator can check the connection.",conflict:"This event has conflicting document records. An administrator must resolve them."};
   if(data.status==="ready"&&typeof data.body_text==="string"){
    const document=el("event-detail-document");document.textContent=data.body_text||"No event information has been added yet.";document.hidden=false;status("");
    if(Number.isFinite(Date.parse(data.synced_at)))el("event-detail-synced").textContent="Last synchronized: "+new Date(data.synced_at).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET";
    if(window.BasecampEventDocumentRules.driveId.test(data.document_id||"")){const link=el("event-detail-doc-link");link.href="https://docs.google.com/document/d/"+data.document_id+"/edit";link.hidden=false;}
   }else status(labels[data.status]||"Event information is currently unavailable.",data.status==="error"||data.status==="conflict");
  }catch(error){
   if(valid()){
    const hidden=error?.message==="Calendar is hidden"||error?.message==="Calendar event unavailable";
    status(hidden?"This event is no longer available in the visible calendars.":"Unable to load event information. Try Refresh.",true);
    if(hidden)el("event-detail-rsvp").replaceChildren();
   }
  }finally{if(valid())el("event-detail-refresh").disabled=false;}
 }
 function open(e,back){
  reset();
  const key=window.BasecampRSVPRules.key(e),unit=getUnit(),generation=getGeneration();
  if(!key||!unit)return;
  current={e,key,unit,generation,back:back==="dashboard-panel"?"dashboard-panel":"overview-panel"};
  el("event-detail-back").textContent=current.back==="dashboard-panel"?"← Back to Dashboard":"← Back to Upcoming Events";
  el("event-detail-title").textContent=e.title;
  el("event-detail-when").textContent=eventWhen(e,true);
  el("event-detail-location").textContent=e.location||"Location not specified";
  const label=window.BasecampEventSources.label(e)||"BAND";
  el("event-detail-source").textContent=label;
  const external=eventLink(e.event_url);
  if(label==="BAND"&&external){const a=el("event-detail-source-link");a.href=external;a.hidden=false;}
  el("event-detail-rsvp").append(rsvp.button(e));void rsvp.refresh();void load();
 }
 el("event-detail-back").addEventListener("click",()=>goBack(current?.back||"overview-panel"));
 el("event-detail-refresh").addEventListener("click",()=>void load());
 return {open,reset};
};
window.createBasecampEventDocAdmin=function({client,el,getAdminUnit,getGeneration}){
 let seq=0,settings=null,busy=false;
 const status=(text,error=false)=>{const n=el("event-doc-admin-status");n.textContent=text;n.dataset.error=String(error);};
 function controls(){
  for(const id of ["event-doc-folder","event-doc-enabled","event-doc-save","event-doc-pair"])el(id).disabled=busy||!settings;
  el("event-doc-admin-refresh").disabled=busy;
 }
 function reset(){
  seq++;settings=null;busy=false;el("event-doc-folder").value="";el("event-doc-enabled").checked=false;el("event-doc-connection").textContent="";
  el("event-doc-key").value="";el("event-doc-key").type="password";el("event-doc-key-wrap").hidden=true;status("");controls();
 }
 function valid(s,u,g){return s===seq&&u===getAdminUnit()&&g===getGeneration()&&!el("event-doc-admin-panel").hidden;}
 function apply(data){
  if(!data||typeof data.enabled!=="boolean"||typeof data.paired!=="boolean"||!Number.isInteger(data.version))throw Error("Invalid settings");
  settings=data;el("event-doc-folder").value=data.folder_id||"";el("event-doc-enabled").checked=data.enabled;
  el("event-doc-connection").textContent=(data.paired?"Connection key generated. ":"Not paired. ")+(data.heartbeat?"Last worker contact: "+new Date(data.heartbeat).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET.":"Waiting for the private Apps Script worker.");
 }
 async function open(){
  reset();const u=getAdminUnit(),g=getGeneration(),s=seq;if(!u)return;busy=true;controls();status("Loading settings…");
  try{const r=await client.rpc("get_toolbox_event_doc_settings",{p_unit_id:u});if(!valid(s,u,g))return;if(r.error)throw r.error;apply(r.data);status("");}
  catch{if(valid(s,u,g))status("Event Documents settings are unavailable. Refresh after the database update.",true);}
  finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 async function save(rotate){
  const u=getAdminUnit(),g=getGeneration(),s=seq;if(!settings||busy||!u)return;
  let folder;try{folder=window.BasecampEventDocumentRules.folderId(el("event-doc-folder").value);}catch(error){status(error.message,true);return;}
  const enabled=el("event-doc-enabled").checked;
  if(enabled&&!folder){status("Choose a private Event Documents folder.",true);return;}
  if(enabled&&!settings.paired&&!rotate){status("Generate a connection key first.",true);return;}
  if(rotate&&settings.paired&&!window.confirm("Rotate the connection key? The existing Apps Script must be updated with the new key."))return;
  busy=true;controls();el("event-doc-key").value="";el("event-doc-key-wrap").hidden=true;status("Saving…");
  try{
   const r=await client.rpc("save_toolbox_event_doc_settings",{p_unit_id:u,p_expected_version:settings.version,p_folder_id:folder,p_enabled:enabled,p_rotate:rotate});
   if(!valid(s,u,g))return;if(r.error)throw r.error;apply(r.data);
   if(rotate&&/^[a-f0-9]{64}$/.test(r.data.connection_key||"")){el("event-doc-key").value=r.data.connection_key;el("event-doc-key-wrap").hidden=false;status("Connection key generated. Copy it into the private Apps Script properties.");}
   else status("Settings saved.");
  }catch(error){
   if(valid(s,u,g)){const messages=["Choose a separate event information folder","Existing event documents use the current folder","Settings changed; reopen Administration","Generate a connection key first","Invalid event document settings"];status(messages.includes(error?.message)?error.message:"Unable to confirm settings. Refresh before trying again.",true);}
  }finally{if(valid(s,u,g)){busy=false;controls();}}
 }
 el("event-doc-admin-refresh").addEventListener("click",()=>void open());
 el("event-doc-admin-form").addEventListener("submit",e=>{e.preventDefault();void save(false);});
 el("event-doc-pair").addEventListener("click",()=>void save(true));
 el("event-doc-key-copy").addEventListener("click",async()=>{const key=el("event-doc-key");if(!key.value)return;try{await navigator.clipboard.writeText(key.value);status("Connection key copied.");}catch{key.type="text";key.select();status("Copy the selected key privately.");}});
 return {open,reset};
};
