"use strict";
window.createBasecampCalendarSourcesAdmin=function({client,el,getUnit,getActor,getGeneration,navigate}){
 const panel=()=>el("calendar-sources-admin-panel"),form=()=>el("calendar-sources-form"),list=()=>el("calendar-sources-list"),retention=()=>el("calendar-sources-retention");
 const fields=["calendar-source-name","calendar-source-url","calendar-source-visibility","calendar-source-type","calendar-source-enabled","calendar-source-save","calendar-source-cancel"];
 const visibilityLabels={everyone:"Everyone",adult_leaders:"Adult Leaders Only",only_me:"Only Me"};
 let seq=0,rows=[],statuses={},statusReady=false,editing=null,busy=false,ready=false,retained=null;
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 function message(text,error=false){const n=el("calendar-sources-status");n.textContent=text;n.dataset.error=String(error);}
 function context(){return {call:seq,unit:getUnit(),actor:getActor(),generation:getGeneration()};}
 function active(c){return c.call===seq&&c.unit===getUnit()&&c.actor===getActor()&&c.generation===getGeneration()&&!panel().hidden;}
 function clearForm(){editing=null;form().reset();el("calendar-source-url").value="";el("calendar-source-url").required=true;el("calendar-source-title").textContent="Add calendar";el("calendar-source-url-help").textContent="Paste the private or public Google iCal address. Saved addresses are never displayed.";form().hidden=true;}
 function controls(){el("calendar-source-add").disabled=!ready||busy;for(const id of fields)el(id).disabled=!ready||busy;retention().disabled=retained===null||busy;el("calendar-sources-save-retention").disabled=retained===null||busy;for(const b of list().querySelectorAll("button"))b.disabled=busy;}
 function reset(){seq++;rows=[];statuses={};statusReady=false;busy=false;ready=false;retained=null;list().replaceChildren();clearForm();retention().value="5";controls();message("");}
 function edit(row=null){if(!ready||busy||panel().hidden)return;clearForm();editing=row?.id||null;form().hidden=false;el("calendar-source-title").textContent=editing?"Edit calendar":"Add calendar";el("calendar-source-name").value=row?.name||"";el("calendar-source-url").required=!editing;el("calendar-source-visibility").value=row?.visibility||"only_me";el("calendar-source-type").value=row?.default_type||"other";el("calendar-source-enabled").checked=row?.enabled===true;el("calendar-source-url-help").textContent=editing?"Leave blank to keep the saved address.":"Paste the private or public Google iCal address. Saved addresses are never displayed.";controls();el("calendar-source-name").focus();}
 function render(){
   const typeDefs=window.BasecampAnnualModel.types;list().replaceChildren();
   if(!rows.length)list().append(make("p","small","No additional calendars have been configured."));
   for(const row of rows){
     const card=make("section","calendar-source-card"),head=make("div","directory-header"),details=make("div"),title=make("h3","",row.name),state=make("p","small",(visibilityLabels[row.visibility]||"Unknown visibility")+" • "+(typeDefs[row.default_type]?.label||"Uncategorized")+" • "+(row.enabled?"Enabled":"Disabled"));
     const sync=statuses[row.id]||{},last=sync.refreshed_at&&Number.isFinite(Date.parse(sync.refreshed_at))?new Date(sync.refreshed_at).toLocaleString("en-US",{timeZone:"America/New_York"}):null;
     const statusText={never:"Not yet synchronized",syncing:"Synchronization in progress",updated:"Last synchronization successful",failed:"Last synchronization failed — previous data retained",interrupted:"Synchronization interrupted — previous data retained"}[sync.sync_status]||"Synchronization status unavailable";
     details.append(title,state,make("p","small",statusText+(last?" • Last successful: "+last+" ET • "+sync.event_count+" events":"")));
     const actions=make("div","calendar-source-actions");
     if(row.can_manage===true){const b=make("button","secondary","Edit"),remove=make("button","secondary","Remove");b.type=remove.type="button";b.addEventListener("click",()=>edit(row));remove.addEventListener("click",()=>void removeSource(row));actions.append(b,remove);if(row.enabled&&statusReady){const refresh=make("button","secondary","Sync Now");refresh.type="button";refresh.addEventListener("click",()=>void synchronize(row));actions.append(refresh);}}
     else actions.append(make("span","small","Managed by the source owner"));
     head.append(details,actions);card.append(head);list().append(card);
   }controls();
 }
 async function loadStatuses(c){
   try{const r=await client.rpc("get_toolbox_calendar_sources_sync_status",{p_unit_id:c.unit});if(!active(c))return;if(r.error||!Array.isArray(r.data))throw Error("status");statuses=Object.fromEntries(r.data.map(s=>[s.id,s]));statusReady=true;}
   catch{if(active(c)){statuses={};statusReady=false;}}
 }
 async function open(){
   reset();const c=context();if(!c.unit||!c.actor||panel().hidden)return;message("Loading calendar sources…");
   try{const [r,t]=await Promise.all([client.rpc("list_toolbox_calendar_sources_admin",{p_unit_id:c.unit}),client.rpc("get_toolbox_annual_calendar_retention",{p_unit_id:c.unit})]);
     if(!active(c))return;if(r.error||!Array.isArray(r.data))throw Error("sources");
     rows=r.data;ready=true;
     if(!t.error&&Number.isInteger(t.data)&&t.data>=1&&t.data<=5){retained=t.data;retention().value=String(retained);}
     await loadStatuses(c);if(!active(c))return;render();message(!statusReady?"Sources loaded; synchronization status unavailable.":retained===null?"Sources loaded; retention setting unavailable.":"");
   }catch{if(active(c))message("Calendar source settings could not be loaded. Check administrator access and the database migration.",true);}
 }
 async function save(event){
   event.preventDefault();if(!ready||busy||panel().hidden)return;
   const c=context(),input=el("calendar-source-url"),url=input.value.trim();
   const body={p_unit_id:c.unit,p_id:editing,p_name:el("calendar-source-name").value.trim(),p_feed_url:url||null,p_visibility:el("calendar-source-visibility").value,p_default_type:el("calendar-source-type").value,p_enabled:el("calendar-source-enabled").checked};
   input.value="";busy=true;controls();message("Saving calendar settings…");
   try{const r=await client.rpc("save_toolbox_calendar_source",body);if(!active(c))return;if(r.error||!r.data?.id)throw Error("save");
     rows=rows.filter(s=>s.id!==r.data.id).concat(r.data).sort((a,b)=>a.name.localeCompare(b.name));clearForm();await loadStatuses(c);if(!active(c))return;message("Calendar settings saved."+(statusReady?"":" Synchronization status unavailable."));
   }catch{if(active(c))message("Could not save. Use a valid Google iCal address, check administrator access, and re-enter the address if needed.",true);}
   finally{if(active(c)){busy=false;render();}}
 }
 async function synchronize(row){
   if(!ready||busy||!statusReady||!row.can_manage||!row.enabled||panel().hidden)return;
   const c=context();busy=true;controls();message("Synchronizing calendar…");
   try{
     const r=await client.functions.invoke("supplemental-calendar-refresh",{body:{unit_id:c.unit,source_id:row.id}});
     if(!active(c))return;
     if(r.error)throw Error("sync");
     if(r.data?.status==="updated")message("Calendar synchronized: "+r.data.event_count+" events.");
     else if(r.data?.status==="busy")message("Calendar synchronization is already in progress.");
     else if(r.data?.status==="backoff")message("This calendar was recently refreshed or failed. Try again after the cooldown.");
     else if(r.data?.status==="disabled")message("This calendar is disabled.");
     else throw Error("sync");
   }catch{if(active(c))message("Synchronization failed or is unavailable. The last successful snapshot is retained.",true);}
   finally{if(active(c)){await loadStatuses(c);if(active(c)){busy=false;render();}}}
 }
 async function removeSource(row){
   if(!ready||busy||!row.can_manage||panel().hidden||!window.confirm("Remove this additional calendar subscription? This does not delete events in Google Calendar."))return;
   const c=context();busy=true;controls();
   try{const r=await client.rpc("remove_toolbox_calendar_source",{p_unit_id:c.unit,p_id:row.id});if(!active(c))return;if(r.error||r.data!==true)throw Error("remove");rows=rows.filter(s=>s.id!==row.id);clearForm();message("Calendar subscription removed.");}
   catch{if(active(c))message("Unable to remove calendar subscription.",true);}
   finally{if(active(c)){busy=false;render();}}
 }
 async function saveRetention(){
   const n=Number(retention().value);if(retained===null||busy||n<1||n>5||!Number.isInteger(n))return;
   if(n<retained&&!window.confirm("Reducing history retention permanently removes archived events outside the new limit. Continue?")){retention().value=String(retained);return;}
   const c=context();busy=true;controls();
   try{const r=await client.rpc("save_toolbox_annual_calendar_retention",{p_unit_id:c.unit,p_completed_years:n});if(!active(c))return;if(r.error||r.data!==n)throw Error("retention");retained=n;message("Calendar history retention saved.");}
   catch{if(active(c)){retention().value=String(retained);message("Unable to save calendar retention.",true);}}
   finally{if(active(c)){busy=false;controls();}}
 }
 for(const [key,type] of Object.entries(window.BasecampAnnualModel.types))el("calendar-source-type").add(new Option(type.label,key));
 el("calendar-source-add").addEventListener("click",()=>edit());el("calendar-source-cancel").addEventListener("click",clearForm);form().addEventListener("submit",save);
 el("calendar-sources-save-retention").addEventListener("click",()=>void saveRetention());
 for(const b of panel().querySelectorAll("[data-calendar-integration]"))b.addEventListener("click",()=>navigate(b.dataset.calendarIntegration));
 return {open,reset};
};
