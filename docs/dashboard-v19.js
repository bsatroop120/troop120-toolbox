"use strict";
// The dashboard reuses the existing authorized BAND, announcement and document sources.
window.createBasecampDashboard=function({client,el,icon,getUnit,getGeneration,canOpen,navigate,dateKey,eventWhen,eventLink,rsvpButton,eventOpen,eventUnread,openAssignment=()=>false,openDashboardFile=()=>false,assignmentAvailable=()=>true}){
 let seq=0,buttonSerial=0,hasEvents=false,dashboardFileRefresh=null,latestCacheContext=null,dashboardRefreshBusy=false;
 const latestFiles=new Map();
 const visible=()=>!!getUnit()&&!el("dashboard-panel").hidden;
 const fileKey=(unit,button)=>unit+":"+button.id+":"+button.target+":"+JSON.stringify([button.dashboardIncludeSubfolders===true,Array.isArray(button.dashboardExcludedFolders)?button.dashboardExcludedFolders:[]]);
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const empty=(id,text)=>el(id).replaceChildren(node("p","dashboard-muted",text));
 const routes={events:["overview-panel"],"annual-calendar":["annual-calendar-panel"],photos:["photos-panel"],venmo:["venmo-panel"],packing:["packing-panel"],scoutbook:["scoutbook-admin-panel"],reports:["leadership-reports-panel","reports"]};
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
  latestAnnouncementRows=null;resetTicker();
  seq++;hasEvents=false;
  el("dashboard-panel").querySelector('[data-dashboard-route="scoutbook"]').hidden=true;
  for(const id of ["dashboard-advancement-report-date","dashboard-merit-report-date"])el(id).removeAttribute("title");
  for(const id of metrics)el(id).textContent="—";
  el("dashboard-count-status").textContent="";el("dashboard-event-status").textContent="";
  empty("dashboard-events","Loading upcoming events…");empty("dashboard-announcements","Loading announcements…");
  for(const id of ["dashboard-advancement-report-date","dashboard-merit-report-date"])el(id).textContent="Loading…";
  el("dashboard-configurable-cards").replaceChildren();
  el("dashboard-document-row").dataset.cardCount="1";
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
   const badge=node("span","dashboard-event-date");badge.dataset.monthTone=Number(day.slice(5,7))%2===0?"even":"odd";
   badge.append(node("small","",new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short"}).format(date).toUpperCase()),node("strong","",String(date.getUTCDate())));
   const body=node("span","dashboard-event-detail");
   const name=node("strong","",e.title);
   body.append(name,node("small","",eventWhen(e)));
   if(readOnly)body.append(node("small","dashboard-event-location",supplemental.label(e)));
   else if(e.location)body.append(node("small","dashboard-event-location",e.location));
   link.append(badge,body,node("span","dashboard-event-arrow",!readOnly&&(eventOpen||!window.BasecampEventSources.label(e))?"›":""));const row=node("div","dashboard-rsvp-row");if(readOnly)row.dataset.supplementalEvent="true";const unread=!readOnly&&eventOpen&&eventUnread?.(e);
   if(unread){
    const container=node("div","dashboard-event-row event-with-chat");
    link.className="dashboard-event-link";link.replaceChildren(document.createTextNode(e.title));
    name.replaceChildren(link,unread);
    container.append(badge,body,node("span","dashboard-event-arrow","›"));row.append(container);
   }else row.append(link);if(rsvpButton&&!readOnly)row.append(rsvpButton(e));list.append(row);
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
 async function loadDashboardButtons(unit,routeValid){
  const request=++buttonSerial,valid=()=>request===buttonSerial&&routeValid();
  const container=el("dashboard-configurable-cards"),row=el("dashboard-document-row");
  container.replaceChildren();dashboardFileRefresh=null;
  try{
   const {data,error}=await client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:false});
   if(!valid())return;
   if(error||!Array.isArray(data?.items))throw Error();
   const buttons=data.items.flatMap(item=>Array.isArray(item.sections)?item.sections.flatMap(section=>Array.isArray(section.buttons)?section.buttons:[]):[])
    .filter(button=>button&&button.dashboard===true&&button.hidden!==true&&assignmentAvailable(button)&&typeof button.label==="string"&&button.label.trim()&&
      typeof button.icon==="string"&&Number.isInteger(button.dashboardOrder)&&button.dashboardOrder>=1&&button.dashboardOrder<=4)
    .sort((a,b)=>a.dashboardOrder-b.dashboardOrder).slice(0,4);
   const seen=new Set(),refreshes=[];
   for(const button of buttons){
    if(seen.has(button.dashboardOrder))continue;
    seen.add(button.dashboardOrder);
    const card=node("article","dashboard-card dashboard-document-card dashboard-configurable-card");
    const header=node("header","dashboard-card-heading"),heading=node("h3"),glyph=node("span");
    glyph.append(icon(button.icon));heading.append(glyph,node("span","",button.label));header.append(heading);
    const body=node("div","dashboard-document-body"),details=node("div","dashboard-newest-file-row");
    let file=null,filename=null;
    const newest=button.kind==="google-folder"&&button.dashboardOpenBehavior==="newest-file";
    const showFilename=newest&&button.dashboardShowFilename!==false;
    if(newest){filename=node("span","dashboard-newest-filename","Loading…");filename.setAttribute("aria-live","polite");filename.hidden=!showFilename;details.append(filename);}
    const openButton=node("button","dashboard-link","Open");openButton.type="button";openButton.setAttribute("aria-label","Open "+button.label);openButton.disabled=newest;
    openButton.addEventListener("click",()=>{if(!valid())return;if(newest){if(file)void openDashboardFile(button,file);}else void openAssignment(button);});
    if(newest)details.append(openButton);else header.append(openButton);
    if(newest){
     const key=fileKey(unit,button);
     const setFile=(value,emptyLabel="No files available")=>{
      file=value;
      if(filename){filename.textContent=value?.name||emptyLabel;filename.title=value?.name||"";filename.hidden=!!value&&!showFilename;}
      openButton.disabled=!value;
      openButton.setAttribute("aria-label",value?"Open "+value.name:"Open "+button.label);
    };
     if(latestFiles.has(key))setFile(latestFiles.get(key));
     refreshes.push(async()=>{
      if(!valid()||!visible()||document.hidden)return;
      try{
       const {data,error:failure}=await client.functions.invoke("resource-document-sources",{body:{action:"dashboard-newest-file",unit_id:unit,button_id:button.id}});
       if(!valid())return;
       if(failure||!data||!(data.file===null||data.file&&typeof data.file.id==="string"&&typeof data.file.name==="string"&&typeof data.file.url==="string"))throw failure||Error();
       if(data.file){latestFiles.set(key,data.file);setFile(data.file);}
       else{latestFiles.delete(key);setFile(null);}
      }catch(failure){
       if(!valid())return;
       const status=Number(failure?.context?.status||failure?.status||0);
       if(status===401||status===403||status===404||status===409){latestFiles.delete(key);setFile(null,"File unavailable");}
       else if(latestFiles.has(key))setFile(latestFiles.get(key));
       else if(filename){filename.textContent="Unable to load file";filename.title="";filename.hidden=false;}
      }
     });
    }else body.append(node("p","dashboard-muted","Open this resource."));
    if(newest)body.append(details);
    card.append(header,body);container.append(card);
   }
   row.dataset.cardCount=String(seen.size+1);
   dashboardFileRefresh=async()=>{if(dashboardRefreshBusy)return;dashboardRefreshBusy=true;try{await Promise.all(refreshes.map(refresh=>refresh()));}finally{dashboardRefreshBusy=false;}};
   if(refreshes.length)void dashboardFileRefresh();
  }catch{
   if(valid()){container.replaceChildren();row.dataset.cardCount="1";dashboardFileRefresh=null;}
  }
 }
 async function refreshConfiguredCards(){
  if(!visible())return;
  const unit=getUnit(),g=getGeneration(),call=seq;
  const valid=()=>visible()&&unit===getUnit()&&g===getGeneration()&&call===seq;
  await loadDashboardButtons(unit,valid);
 }
 async function open(){
  reset();if(!visible())return;
  const unit=getUnit(),g=getGeneration(),call=seq,cacheContext=unit+":"+g;
  if(latestCacheContext!==cacheContext){latestFiles.clear();latestCacheContext=cacheContext;}
  const valid=()=>visible()&&unit===getUnit()&&g===getGeneration()&&call===seq;
  for(const slot of el("dashboard-panel").querySelectorAll("[data-dashboard-icon]"))slot.replaceChildren(icon(slot.dataset.dashboardIcon));
  for(const button of el("dashboard-panel").querySelectorAll("[data-dashboard-route]")){
   const permitted=canOpen(routes[button.dataset.dashboardRoute][0]);
   button.disabled=!permitted;
   if(["scoutbook","annual-calendar"].includes(button.dataset.dashboardRoute))button.hidden=!permitted;
  }
  const tasks=[
   loadDashboardButtons(unit,valid),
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
  ];
  await Promise.allSettled(tasks);
 }
 if(typeof window.setInterval==="function")window.setInterval(()=>{if(visible()&&!document.hidden&&dashboardFileRefresh)void dashboardFileRefresh();},300000);
 for(const button of el("dashboard-panel").querySelectorAll("[data-dashboard-route]"))button.addEventListener("click",()=>{
   const key=button.dataset.dashboardRoute,route=routes[key];
   if(!visible()||!route||!canOpen(route[0]))return;
   navigate(...route);
   if(document.documentElement.dataset.mobilePreview==="true"&&!el(route[0]).hidden)document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel:route[0],tool:route[1]??null,key}}));
 });
 el("dashboard-refresh").addEventListener("click",()=>{if(visible())navigate("dashboard-panel");});
 return {reset,open,refreshConfiguredCards,events,eventNotice,announcements,setTickerVisible};
};
