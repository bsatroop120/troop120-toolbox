"use strict";
// Include upcoming events by default; the four routine meeting types are opt-out by default.
// Saved event-information preferences override that portable title/category default.
(function(){
 function isOuting(title){
  if(typeof title!=="string")return false;
  const text=title.toLowerCase().replace(/[\u2010-\u2015]/g,"-");
  if(/\b(?:payment|deposit|registration|sign[ -]?up|rsvp|deadline|due|planning|preparation|prep|fundraiser|meeting|committee|cancel(?:led|ed))\b/i.test(text))return false;
  return /\b(?:campouts?|camp[ -]?out|camporee|camping|camp|jamboree|overnights?|outings?|hikes?|hiking|backpack(?:ing)?|field[ -]?trips?|road[ -]?trips?|trips?|uss\s+yorktown|canoe(?:ing)?|kayak(?:ing)?|rafting|paddl(?:e|ing)|climb(?:ing)?|caving|cycling|biking|klondike|winterfest|high[ -]adventure)\b/i.test(text);
 }
 function defaultVisible(event){
  if(!event||typeof event!=="object")return true;
  const labels=[event.event_category,event.event_type,event.eventType,event.category,event.type,event.title]
   .filter(value=>typeof value==="string").map(value=>value.toLowerCase().replace(/[\u2010-\u2015]/g,"-"));
  const meeting=/\b(?:troop|plc|parent|committee)(?:\s*(?:&|and)\s*(?:troop|plc|parent|committee))*\s+meetings?\b/;
  return !labels.some(value=>value.trim()==="meeting"||meeting.test(value));
 }
 function isCancelled(event){
  if(!event||typeof event!=="object")return false;
  const status=String(event.status||event.state||"").toLowerCase();
  return event.cancelled===true||event.canceled===true||!!event.cancelled_at||!!event.canceled_at
   ||/\bcancel(?:led|ed)\b/.test(status)||/\bcancel(?:led|ed)\b/i.test(String(event.title||""));
 }
 function selectOuting(rows,now,settings={},getEventKey=event=>window.BasecampRSVPRules?.key(event)){
  return (Array.isArray(rows)?rows:[]).filter(e=>e&&!isCancelled(e)&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at)))
    .filter(e=>{const start=Date.parse(e.starts_at),end=Date.parse(e.ends_at);return start>=now;})
    .filter(e=>{const key=getEventKey?.(e),override=key?settings?.[key]:undefined;return typeof override==="boolean"?override:defaultVisible(e);})
    .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||String(a.title||"").localeCompare(String(b.title||"")))[0]||null;
 }
 function countdown(e,now,dateKey){
  const start=Date.parse(e.starts_at);
  if(start<now&&!e.all_day)return "In progress";
  const days=Math.round((Date.parse(dateKey(start)+"T00:00:00Z")-Date.parse(dateKey(now)+"T00:00:00Z"))/86400000);
  return days<0?"In progress":days===0?"Today":days===1?"Tomorrow":"In "+days+" days";
 }
 window.createBasecampNextOuting=function({client,el,getUnit,getEventKey=event=>window.BasecampRSVPRules?.key(event),dateKey,eventWhen,eventLink,rsvpButton,eventOpen}){
  let unit=null,rows=null,state="loading",timer=null,activeEvent=null,settings={},settingsSerial=0;
  const ids={banner:"next-outing-banner",title:"next-outing-title",date:"next-outing-date",actions:"next-outing-actions",count:"next-outing-countdown",link:"next-outing-link"};
  function render(){
   if(!unit||unit!==getUnit())return;
   const now=Date.now(),event=selectOuting(rows,now,settings,getEventKey);activeEvent=event;
   const title=el(ids.title),date=el(ids.date),actions=el(ids.actions),count=el(ids.count),link=el(ids.link),rsvp=el("next-outing-rsvp");rsvp.replaceChildren();
   if(eventOpen){for(const a of [title,date]){if(event)a.href="#";else a.removeAttribute("href");}}
   if(!event){
    title.textContent=state==="loading"?"Loading calendar…":state==="unavailable"?"Calendar unavailable":state==="unsynced"?"Event calendars not synced":"No upcoming events found";
    date.textContent="";date.hidden=true;actions.hidden=true;count.textContent="";link.removeAttribute("href");return;
   }
   title.textContent=event.title;title.title=event.title;
   const details=eventWhen(event,true)+(typeof event.location==="string"&&event.location.trim()?" · "+event.location.trim():"");
   date.textContent=details;date.title=details;date.hidden=false;
   count.textContent=countdown(event,now,dateKey);
   const direct=eventLink(event.event_url);
   link.hidden=!!window.BasecampEventSources.label(event);
   if(link.hidden){link.removeAttribute("href");link.removeAttribute("aria-label");link.title=window.BasecampEventSources.label(event);}
   else{link.href=direct||"https://band.us/band/89924015";link.title="Open BAND";link.setAttribute("aria-label",direct?"Open "+event.title+" in BAND (new tab)":"Open troop BAND to find "+event.title+" (new tab)");}
   if(rsvpButton)rsvp.append(rsvpButton(event));actions.hidden=false;
  }
  async function loadSettings(){
   const ticket=++settingsSerial,target=unit;
   settings={};render();
   if(!client?.rpc||!Array.isArray(rows))return;
   const keys=[...new Set(rows.map(getEventKey).filter(key=>typeof key==="string"&&key.length))],found={};
   for(let i=0;i<keys.length;i+=500){
    try{
     const {data,error}=await client.rpc("get_toolbox_next_event_settings",{p_unit_id:target,p_event_keys:keys.slice(i,i+500)});
     if(ticket!==settingsSerial||target!==unit||target!==getUnit())return;
     if(!error&&data&&typeof data==="object"&&!Array.isArray(data))Object.assign(found,data);
    }catch{/* Header defaults remain usable if optional saved settings cannot load. */}
   }
   if(ticket!==settingsSerial||target!==unit||target!==getUnit())return;
   settings=found;render();
  }
  function reset(){
   if(timer!==null){clearInterval(timer);timer=null;}
   settingsSerial++;settings={};unit=null;rows=null;activeEvent=null;state="loading";el(ids.banner).hidden=true;el(ids.title).removeAttribute("href");el(ids.date).removeAttribute("href");
   el(ids.title).textContent="Loading calendar…";el(ids.title).removeAttribute("title");
   el(ids.date).textContent="";el(ids.date).removeAttribute("title");el(ids.date).hidden=true;
   el(ids.actions).hidden=true;el("next-outing-rsvp").replaceChildren();el(ids.count).textContent="";el(ids.link).removeAttribute("href");el(ids.link).removeAttribute("aria-label");
  }
  function open(){
   reset();unit=getUnit();if(!unit)return;
   el(ids.banner).hidden=false;render();
   timer=setInterval(()=>{if(!document.hidden)render();},60000);
  }
  function setEvents(events){
   if(!unit||unit!==getUnit())return;
   if(events===null){settingsSerial++;settings={};rows=null;state="unsynced";render();}
   else if(Array.isArray(events)){rows=events.slice();state="ready";void loadSettings();}
   else{unavailable();return;}
  }
  function unavailable(){if(!unit||unit!==getUnit())return;if(rows===null)state="unavailable";render();}
  window.addEventListener("basecamp-next-event-setting-saved",event=>{
   const detail=event.detail;
   if(!detail||detail.unit!==unit||typeof detail.eventKey!=="string"||typeof detail.show!=="boolean")return;
   settings={...settings,[detail.eventKey]:detail.show};render();
  });
  if(eventOpen)for(const id of [ids.title,ids.date])el(id).addEventListener("click",ev=>{ev.preventDefault();if(activeEvent)eventOpen(activeEvent);});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)render();});
  return {open,reset,setEvents,unavailable};
 };
 // Pure helpers are also exercised by fixture tests.
 window.basecampNextOutingRules={isOuting,defaultVisible,isCancelled,selectOuting,countdown};
})();
