"use strict";
// The dashboard reuses the existing authorized BAND, announcement and document sources.
window.createBasecampDashboard=function({client,el,icon,getUnit,getGeneration,canOpen,navigate,dateKey,eventWhen,eventLink,rsvpButton,eventOpen,openAssignment=()=>false,openResource=()=>false}){
 let seq=0,hasEvents=false,assignedResources=new Map();
 const visible=()=>!!getUnit()&&!el("dashboard-panel").hidden;
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const empty=(id,text)=>el(id).replaceChildren(node("p","dashboard-muted",text));
 const routes={events:["overview-panel"],"annual-calendar":["annual-calendar-panel"],photos:["photos-panel"],venmo:["venmo-panel"],packing:["packing-panel"],meetings:["leadership-reports-panel","meetings"],plc:["leadership-reports-panel","plc"],minutes:["leadership-reports-panel","minutes"],scoutbook:["scoutbook-admin-panel"],reports:["leadership-reports-panel","reports"]};
 const metrics=["dashboard-scout-count","dashboard-leader-count","dashboard-patrol-count"];

 // Desktop header ticker reuses the existing authorized list; mobile is untouched.
 const tickerTransition=2000;
 let tickerMessages=[],tickerIndex=0,tickerAnimation=null,tickerTimer=null,tickerPaused=false;
 let tickerAllowed=true,latestAnnouncementRows=null;
 const desktopTicker=()=>tickerAllowed&&document.documentElement.dataset.mobilePreview!=="true"&&!document.body.classList.contains("mobile-basecamp");
 function stopTicker(){
  if(tickerTimer!==null)clearTimeout(tickerTimer);
  tickerTimer=null;
  if(tickerAnimation){tickerAnimation.onfinish=null;tickerAnimation.cancel();tickerAnimation=null;}
 }
 function syncTickerControls(){
  const toggle=el("dashboard-ticker-toggle"),label=tickerPaused?"Play announcements":"Pause announcements";
  toggle.setAttribute("aria-label",label);toggle.title=label;
  toggle.querySelector(".ticker-pause-icon").toggleAttribute("hidden",tickerPaused);
  toggle.querySelector(".ticker-play-icon").toggleAttribute("hidden",!tickerPaused);
  for(const id of ["dashboard-ticker-toggle","dashboard-ticker-prev","dashboard-ticker-next"])el(id).disabled=tickerMessages.length<2;
 }
 function resetTicker(){
  stopTicker();tickerMessages=[];tickerIndex=0;tickerPaused=false;
  el("dashboard-announcement-ticker").hidden=true;
  el("dashboard-ticker-message").replaceChildren();
  syncTickerControls();
 }
 function stepTicker(delta){
  if(tickerMessages.length<2||!visible()||!desktopTicker())return;
  tickerIndex=(tickerIndex+delta+tickerMessages.length)%tickerMessages.length;
  showTicker();
 }
 function showTicker(enter=true){
  stopTicker();
  if(!visible()||!desktopTicker()||!tickerMessages.length){resetTicker();return;}
  const frame=el("dashboard-announcement-ticker"),item=el("dashboard-ticker-message");
  const text=tickerMessages[tickerIndex];
  frame.hidden=false;syncTickerControls();
  item.replaceChildren(icon("chat"),node("span","dashboard-ticker-text",text));item.title=text;
  if(tickerPaused)return;
  const hold=Math.max(5000,Math.ceil(text.length/18)*1000);
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(reduced||typeof item.animate!=="function"){
   if(tickerMessages.length>1)tickerTimer=setTimeout(()=>stepTicker(1),hold);
   return;
  }
  if(tickerMessages.length===1){
   if(enter)tickerAnimation=item.animate([{transform:"translateX(100%)"},{transform:"translateX(0)"}],{duration:tickerTransition,easing:"ease-in-out"});
   return;
  }
  const intro=enter?tickerTransition:0,total=intro+hold+tickerTransition;
  const frames=enter?[{transform:"translateX(100%)",offset:0,easing:"ease-in-out"},{transform:"translateX(0)",offset:intro/total}]:[{transform:"translateX(0)",offset:0}];
  frames.push({transform:"translateX(0)",offset:(intro+hold)/total,easing:"ease-in-out"},{transform:"translateX(-100%)",offset:1});
  tickerAnimation=item.animate(frames,{duration:total,fill:"both"});
  tickerAnimation.onfinish=()=>stepTicker(1);
 }
 function updateTicker(rows){
  if(!desktopTicker()){resetTicker();return;}
  const next=Array.isArray(rows)?rows.map(r=>typeof r?.body==="string"?r.body.trim():"").filter(Boolean):[];
  if(JSON.stringify(next)===JSON.stringify(tickerMessages))return;
  const current=tickerMessages[tickerIndex],paused=tickerPaused;
  resetTicker();tickerMessages=next;tickerPaused=paused&&next.length>1;tickerIndex=Math.max(0,next.indexOf(current));
  if(tickerMessages.length)showTicker();
 }
 el("dashboard-ticker-toggle").addEventListener("click",()=>{
  if(tickerMessages.length<2||!visible()||!desktopTicker())return;
  tickerPaused=!tickerPaused;showTicker(false);
 });
 el("dashboard-ticker-prev").addEventListener("click",()=>stepTicker(-1));
 el("dashboard-ticker-next").addEventListener("click",()=>stepTicker(1));

 function setTickerVisible(show){
  const allowed=show!==false;
  if(allowed===tickerAllowed)return;
  tickerAllowed=allowed;
  if(!allowed){resetTicker();return;}
  if(visible())updateTicker(latestAnnouncementRows);
 }
 function reset(){
  latestAnnouncementRows=null;resetTicker();assignedResources=new Map();
  seq++;hasEvents=false;
  el("dashboard-panel").querySelector('[data-dashboard-route="scoutbook"]').hidden=true;
  for(const id of ["dashboard-advancement-report-date","dashboard-merit-report-date"])el(id).removeAttribute("title");
  for(const id of metrics)el(id).textContent="—";
  el("dashboard-count-status").textContent="";el("dashboard-event-status").textContent="";
  empty("dashboard-events","Loading upcoming events…");empty("dashboard-announcements","Loading announcements…");
  for(const [id,value] of [["dashboard-meeting-title","Loading…"],["dashboard-meeting-note","Latest meeting plan"],["dashboard-plc-title","Loading…"],["dashboard-plc-note","Latest PLC agenda"],["dashboard-minutes-title","Loading…"],["dashboard-minutes-note","Latest PLC minutes"],["dashboard-advancement-report-date","Loading…"],["dashboard-merit-report-date","Loading…"]])el(id).textContent=value;
 }
 function events(rows){
  if(!visible()||!Array.isArray(rows))return;
  hasEvents=true;
  const list=el("dashboard-events");list.replaceChildren();
  if(!rows.length){empty("dashboard-events","No upcoming activities.");return;}
  for(const e of rows.slice(0,4)){
   const supplemental=window.BasecampSupplementalEvents,readOnly=supplemental.isEvent(e);
   const link=node(!readOnly&&(eventOpen||!window.BasecampEventSources.label(e))?"a":"div","dashboard-event-row");if(!readOnly&&eventOpen){link.href="#";link.addEventListener("click",ev=>{ev.preventDefault();eventOpen(e);});link.setAttribute("aria-label","View details for "+e.title);}else if(!readOnly&&!window.BasecampEventSources.label(e)){link.href=eventLink(e.event_url)||"https://band.us/band/89924015";link.target="_blank";link.rel="noopener noreferrer";}
   const day=dateKey(Date.parse(e.starts_at)),date=new Date(day+"T00:00:00Z");
   const badge=node("span","dashboard-event-date");
   badge.append(node("small","",new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short"}).format(date).toUpperCase()),node("strong","",String(date.getUTCDate())));
   const body=node("span","dashboard-event-detail");
   body.append(node("strong","",e.title),node("small","",eventWhen(e)));
   if(readOnly)body.append(node("small","dashboard-event-location",supplemental.label(e)));
   else if(e.location)body.append(node("small","dashboard-event-location",e.location));
   link.append(badge,body,node("span","dashboard-event-arrow",!readOnly&&(eventOpen||!window.BasecampEventSources.label(e))?"›":""));const row=node("div","dashboard-rsvp-row");if(readOnly)row.dataset.supplementalEvent="true";row.append(link);if(rsvpButton&&!readOnly)row.append(rsvpButton(e));list.append(row);
  }
 }
 function eventNotice(text){
  if(!visible())return;
  if(!hasEvents){empty("dashboard-events",text||"Upcoming events are unavailable.");el("dashboard-event-status").textContent="";}
  else el("dashboard-event-status").textContent=text&&/sync|unavailable|retry|additional calendar|additional events|visibility/i.test(text)?text:"";
 }
 function announcements(rows){
  if(!visible())return;
  latestAnnouncementRows=Array.isArray(rows)?rows:null;
  updateTicker(rows);
  if(!Array.isArray(rows)){empty("dashboard-announcements","Announcements are unavailable.");return;}
  const list=el("dashboard-announcements");list.replaceChildren();
  if(!rows.length){empty("dashboard-announcements","No announcements at this time.");return;}
  for(const row of rows){
   const item=node("div","dashboard-announcement-item");
   if(row.login_important===true)item.dataset.important="true";
   const body=node("div","announcement-rich-content");if(window.BasecampAnnouncementRich)window.BasecampAnnouncementRich.render(body,row);else body.textContent=row.body;
   item.append(icon("chat"),body);list.append(item);
  }
 }
 function validTitle(row){return typeof row?.title==="string"&&row.title.trim().length>0&&row.title.length<=500;}
 function validAssignment(row){return row&&["meeting-plans","plc-agenda","plc-minutes"].includes(row.slot)&&typeof row.resource_id==="string"&&/^[a-f0-9-]{36}$/.test(row.resource_id);}
 const cardIds={"meeting-plans":["dashboard-meeting-title","dashboard-meeting-note"],"plc-agenda":["dashboard-plc-title","dashboard-plc-note"],"plc-minutes":["dashboard-minutes-title","dashboard-minutes-note"]};
 async function loadAssignedResources(unit,valid){
  try{
   const {data,error}=await client.rpc("get_toolbox_dashboard_resource_assignments",{p_unit_id:unit});
   if(!valid())return;if(error||!Array.isArray(data))throw Error();
   for(const row of data){
    if(Object.hasOwn(cardIds,row.slot)&&row.button?.id===row.button_id&&row.button_id&&row.button.label)
     assignedResources.set(row.slot,{button:row.button,title:row.button.label});
   }
   const rows=data.filter(validAssignment);if(!rows.length&&!assignedResources.size)return;
   const ids=rows.map(row=>row.resource_id),result=!ids.length?{data:[]}:await client.from("toolbox_resources").select("id,title,description").eq("unit_id",unit).in("id",ids).limit(3);
   if(!valid())return;if(result.error||!Array.isArray(result.data))throw Error();
   const resources=new Map(result.data.filter(row=>typeof row?.id==="string"&&validTitle(row)).map(row=>[row.id,row]));
   for(const assignment of rows){const resource=resources.get(assignment.resource_id);if(resource)assignedResources.set(assignment.slot,resource);}
   for(const [slot,resource] of assignedResources){const [title,note]=cardIds[slot];el(title).textContent=resource.title;el(note).textContent=typeof resource.description==="string"&&resource.description.trim()?resource.description:"Open this assigned resource.";}
  }catch{if(valid())assignedResources=new Map();}
 }
 async function open(){
  reset();if(!visible())return;
  const unit=getUnit(),g=getGeneration(),call=seq;
  const valid=()=>visible()&&unit===getUnit()&&g===getGeneration()&&call===seq;
  for(const slot of el("dashboard-panel").querySelectorAll("[data-dashboard-icon]"))slot.replaceChildren(icon(slot.dataset.dashboardIcon));
  for(const button of el("dashboard-panel").querySelectorAll("[data-dashboard-route]")){
   const permitted=canOpen(routes[button.dataset.dashboardRoute][0]);
   button.disabled=!permitted;
   if(["scoutbook","annual-calendar"].includes(button.dataset.dashboardRoute))button.hidden=!permitted;
  }
  await loadAssignedResources(unit,valid);if(!valid())return;
  const tasks=[
   (async()=>{
    const advancement=el("dashboard-advancement-report-date"),merit=el("dashboard-merit-report-date");
    function showDate(target,value){
     target.removeAttribute("title");
     if(value===null){target.textContent="Not uploaded";return;}
     if(typeof value!=="string"||Number.isNaN(Date.parse(value))){target.textContent="Unavailable";return;}
     const uploaded=new Date(value);
     target.textContent=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric"}).format(uploaded);
     target.title=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",month:"long",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(uploaded);
    }
    try{
     const {data,error}=await client.rpc("get_toolbox_dashboard_sb_report_dates",{p_unit_id:unit});
     if(!valid())return;
     if(error||!data||!Object.hasOwn(data,"advancement_uploaded_at")||!Object.hasOwn(data,"merit_badge_uploaded_at"))throw Error();
     showDate(advancement,data.advancement_uploaded_at);showDate(merit,data.merit_badge_uploaded_at);
    }catch{
     if(!valid())return;
     // Maintain the previous advancement date while the new RPC is deploying.
     const fallback=async(target,rpc)=>{
      try{const {data,error}=await client.rpc(rpc,{p_unit_id:unit});if(!valid())return;if(error)throw Error();showDate(target,data===null||data?.has_report===false?null:data?.uploaded_at);}
      catch{if(valid())target.textContent="Unavailable";}
     };
     await Promise.all([fallback(advancement,"get_toolbox_dashboard_advancement_report"),canOpen("scoutbook-admin-panel")?fallback(merit,"get_toolbox_scoutbook_mb_report"):Promise.resolve().then(()=>{if(valid())merit.textContent="Unavailable";})]);
    }
   })(),
   (async()=>{
    try{
     const {data,error}=await client.rpc("get_toolbox_dashboard_counts",{p_unit_id:unit});
     if(!valid())return;
     if(error||!data||!["active_scouts","adult_leaders","active_patrols"].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0))throw Error();
     el("dashboard-scout-count").textContent=String(data.active_scouts);
     el("dashboard-leader-count").textContent=String(data.adult_leaders);
     el("dashboard-patrol-count").textContent=String(data.active_patrols);
    }catch{if(valid())el("dashboard-count-status").textContent="Troop totals are unavailable. Refresh to retry.";}
   })(),
   (async()=>{
     if(assignedResources.has("meeting-plans"))return;
    try{
     const {data,error}=await client.functions.invoke("meeting-plans",{body:{unit_id:unit,action:"list"}});
     if(!valid())return;if(error||!data)throw Error();
     const latest=(Array.isArray(data.documents)?data.documents:[]).filter(validTitle).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))||String(b.end_date||"").localeCompare(String(a.end_date||"")))[0];
     el("dashboard-meeting-title").textContent=latest?.title||"No meeting plan available";
     el("dashboard-meeting-note").textContent=latest?"View the latest plan and archive.":data.configured?"No dated plans found.":"Archive not connected.";
    }catch{if(valid()){el("dashboard-meeting-title").textContent="Meeting Plans";el("dashboard-meeting-note").textContent="Open to check the archive.";}}
   })(),
   (async()=>{
     if(assignedResources.has("plc-agenda"))return;
    try{
     const initial=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"years"}});
     if(!valid())return;if(initial.error||!initial.data)throw Error();
     const year=(Array.isArray(initial.data.years)?initial.data.years:[]).filter(x=>typeof x==="string"&&/^20\d{2}$/.test(x)).sort().at(-1);
     if(!year){el("dashboard-plc-title").textContent="No PLC agenda available";el("dashboard-plc-note").textContent=initial.data.configured?"No year folders found.":"Archive not connected.";return;}
     const {data,error}=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"list",year}});
     if(!valid())return;if(error||!data)throw Error();
     const latest=(Array.isArray(data.documents)?data.documents:[]).filter(x=>validTitle(x)&&Number.isInteger(x.month)&&x.month>=1&&x.month<=12).sort((a,b)=>b.month-a.month||a.title.localeCompare(b.title))[0];
     el("dashboard-plc-title").textContent=latest?new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(Date.UTC(Number(year),latest.month-1,1)))+" PLC Agenda":"No PLC agenda available";
     el("dashboard-plc-note").textContent=latest?"View the latest agenda and archive.":"No agendas in the latest year.";
    }catch{if(valid()){el("dashboard-plc-title").textContent="PLC Agendas";el("dashboard-plc-note").textContent="Open to check the archive.";}}
   })(),
   (async()=>{
     if(assignedResources.has("plc-minutes"))return;
    try{
     const access=await client.rpc("can_read_toolbox_plc_minutes",{p_unit_id:unit});
     if(!valid())return;
     if(access.error||typeof access.data!=="boolean")throw Error();
     if(!access.data){
      el("dashboard-minutes-title").textContent="PLC Minutes";
      el("dashboard-minutes-note").textContent="Minutes are not available to your account.";
      return;
     }
     const {data,error}=await client.from("toolbox_plc_minutes").select("title,meeting_date").eq("unit_id",unit).order("meeting_date",{ascending:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
     if(!valid())return;
     if(error)throw Error();
     el("dashboard-minutes-title").textContent=validTitle(data)?data.title:"No PLC minutes available";
     const date=typeof data?.meeting_date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(data.meeting_date)?new Date(data.meeting_date+"T00:00:00Z"):null;
     el("dashboard-minutes-note").textContent=date&&!Number.isNaN(date.getTime())?"Meeting: "+new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"long",day:"numeric",year:"numeric"}).format(date):"Open to view the minutes archive.";
    }catch{if(valid()){el("dashboard-minutes-title").textContent="PLC Minutes";el("dashboard-minutes-note").textContent="Open to check the minutes archive.";}}
   })()
  ];
  await Promise.allSettled(tasks);
 }
 for(const button of el("dashboard-panel").querySelectorAll("[data-dashboard-route]"))button.addEventListener("click",()=>{
   const key=button.dataset.dashboardRoute,route=routes[key];
   const slot={meetings:"meeting-plans",plc:"plc-agenda",minutes:"plc-minutes"}[key],resource=slot?assignedResources.get(slot):null;
   if(resource){if(visible()){if(resource.button)void openAssignment(resource.button);else void openResource(resource.id);}return;}
   if(!visible()||!route||!canOpen(route[0]))return;
   navigate(...route);
   if(document.documentElement.dataset.mobilePreview==="true"&&!el(route[0]).hidden)document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel:route[0],tool:route[1]??null,key}}));
 });
 el("dashboard-refresh").addEventListener("click",()=>{if(visible())navigate("dashboard-panel");});
 return {reset,open,events,eventNotice,announcements,setTickerVisible};
};
