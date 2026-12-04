// @ts-nocheck
// Parse only a dedicated Google troop calendar; never publish private feed credentials.
import ICAL from "npm:ical.js@2.2.1";
const safeFetch=(url,options={})=>fetch(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
const troopZone="America/New_York";
const formatters=new Map();
function wallTimeMs(t,zone){
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric",hourCycle:"h23"}));
  const naive=Date.UTC(t.year,t.month-1,t.day,t.hour||0,t.minute||0,t.second||0);
  let ms=naive;
  for(let i=0;i<4;i++){
    const p=Object.fromEntries(formatters.get(zone).formatToParts(new Date(ms)).filter(x=>x.type!=="literal").map(x=>[x.type,Number(x.value)]));
    const delta=naive-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
    if(!delta)return ms;
    ms+=delta;
  }
  throw Error("Unresolvable local calendar time");
}
function toMs(t,property){
  if(!t||!Number.isInteger(t.year)||t.year<1900||t.year>2200)throw Error("Invalid event date");
  if(t.isDate)return wallTimeMs(t,troopZone);
  if(t.zone&&t.zone!==ICAL.Timezone.localTimezone)return t.toUnixTime()*1000;
  const zone=property?.getParameter("tzid")||troopZone;
  return wallTimeMs(t,zone);
}
// Only Google private iCal addresses. Never log or return the URL or token.
export async function readFeed(raw){
 const u=new URL(raw);
 if(u.origin!=="https://calendar.google.com"||u.username||u.password||u.search||u.hash||!/^\/calendar\/ical\/[A-Za-z0-9_@.+%~-]+\/private-[A-Za-z0-9_-]{16,128}\/basic\.ics$/.test(u.pathname))throw Error("Invalid Google Calendar address");
 const token=u.pathname.match(/\/private-([A-Za-z0-9_-]+)\//)[1];
 return {body:await readCalendarBody(u),token};
}
export async function readCalendarBody(u){
 const response=await safeFetch(u.href,{headers:{Accept:"text/calendar"}});
 if(!response.ok||!response.body)throw Error("Calendar feed unavailable");
 const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
 let body="",size=0;
 try{while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>2*1024*1024)throw Error("Calendar feed exceeds limit");body+=decoder.decode(chunk.value,{stream:true});}body+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
 return body;
}
export function annualWindow(now=Date.now()){
 const d=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"numeric"}).formatToParts(new Date(now));
 const y=Number(d.find(p=>p.type==="year").value)-(Number(d.find(p=>p.type==="month").value)<8?1:0);
 // Previous, current, and next scouting years, in Eastern local dates.
 return {window_start:(y-1)+"-08-01",window_end:(y+2)+"-08-01"};
}
export async function parseAnnualFeed(body,token,now=Date.now(),source="google"){
 const window=annualWindow(now);
 const events=await parseFeed(body,token,now,source,window);
 return {...window,events};
}
export async function parseFeed(body,token,now=Date.now(),source="google",annual=null){
  if(!["google","scoutbook"].includes(source))throw Error("Unsupported calendar source");
  if(!body.trimStart().startsWith("BEGIN:VCALENDAR")||!body.trimEnd().endsWith("END:VCALENDAR"))throw Error("Invalid iCalendar response");
  const calendar=new ICAL.Component(ICAL.parse(body));
  if(calendar.name!=="vcalendar"||String(calendar.getFirstPropertyValue("version"))!=="2.0")throw Error("Unsupported calendar format");
  if(String(calendar.getFirstPropertyValue("method")||"").toUpperCase()==="CANCEL")throw Error("Cancellation message is not a full calendar");
  ICAL.TimezoneService.reset();
  for(const zone of calendar.getAllSubcomponents("vtimezone")){
    const timezone=new ICAL.Timezone(zone);
    ICAL.TimezoneService.register(timezone);
  }
  const components=calendar.getAllSubcomponents("vevent");
  if(components.length>3000)throw Error("Calendar contains too many events");
  const boundary=d=>{const [year,month,day]=d.split("-").map(Number);return wallTimeMs({year,month,day},troopZone);};
  const events=[],seen=new Set(),lower=annual?boundary(annual.window_start):now,horizon=annual?boundary(annual.window_end):now+548*86400000;
  const clean=(v,max)=>{
    const s=String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim();
    if((token&&s.includes(token))||/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i.test(s))return "";
    return s.slice(0,max);
  };
  // Scoutbook publishes event notes as DESCRIPTION (occasionally HTML or X-ALT-DESC).
  // Preserve line breaks, exclude subscription addresses, and bound the imported text.
  const description=(c,master)=>{
    const value=c.getFirstPropertyValue("description")??c.getFirstPropertyValue("x-alt-desc")??master.getFirstPropertyValue("description")??master.getFirstPropertyValue("x-alt-desc");
    const s=String(value??"").replace(/\r\n?/g,"\n").replace(/[\u0000-\u0008\u000b-\u000c\u000e-\u001f\u007f]/g," ").trim();
    let decoded=s;try{decoded=decodeURIComponent(s);}catch{}
    if([s,decoded].some(v=>(token&&v.includes(token))||/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i.test(v)))return "";
    const chars=Array.from(s);return chars.length>8000?chars.slice(0,7999).join("")+"…":s;
  };
  // A map is separate from the event URL (which must never contain a subscription address).
  const safeLocationURL=value=>{
    if(typeof value!=="string")return "";
    const raw=value.trim();
    if(!/^https?:\/\//i.test(raw)||raw.length>2048||/[\u0000-\u001f\u007f]/.test(raw))return "";
    let decoded=raw;try{decoded=decodeURIComponent(raw);}catch{}
    if([raw,decoded].some(v=>(token&&v.includes(token))||/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i.test(v)))return "";
    try{const u=new URL(raw);return u.hostname&&!u.username&&!u.password&&u.href.length<=2048?u.href:"";}catch{return "";}
  };
  const isMap=href=>{
    if(!href)return false;
    const u=new URL(href),h=u.hostname.toLowerCase(),p=u.pathname;
    return h==="maps.app.goo.gl"||h==="maps.google.com"||h==="maps.apple.com"||h==="goo.gl"&&p.startsWith("/maps/")||["google.com","www.google.com"].includes(h)&&/^\/maps(?:\/|$)/.test(p)||["openstreetmap.org","www.openstreetmap.org","waze.com","www.waze.com","mapquest.com","www.mapquest.com"].includes(h)||["bing.com","www.bing.com"].includes(h)&&/^\/maps(?:\/|$)/.test(p);
  };
  const locationURL=(c,master)=>{
    // Explicit location properties and LOCATION ALTREP take precedence. Generic
    // VEVENT URL is accepted only for recognized map providers, never an event page.
    for(const component of c===master?[c]:[c,master]){
      for(const name of ["x-location-url","x-location-uri","x-locationurl","x-scoutbook-location-url","x-apple-location-url","location-url"]){
        if(component.hasProperty(name))return safeLocationURL(component.getFirstPropertyValue(name));
      }
      const loc=component.getFirstProperty("location");
      const alt=loc?.getParameter("altrep");
      if(alt!==undefined&&alt!==null)return safeLocationURL(alt);
      const href=safeLocationURL(component.getFirstPropertyValue("url"));
      if(isMap(href))return href;
      if(loc){
        const raw=String(loc.getFirstValue()??"");
        const links=Array.from(new Set((raw.match(/https?:\/\/[^\s<>"']+/gi)||[]).map(v=>safeLocationURL(v.replace(/[),.;]+$/,""))).filter(isMap)));
        if(links.length===1)return links[0];
        if(c!==master&&component===c)return "";
      }
    }
    return "";
  };
  const cancelled=c=>String(c.getFirstPropertyValue("status")||"").toUpperCase()==="CANCELLED";
  const add=(c,start,end,master=c,original=null)=>{
    if(cancelled(c)||/^(PRIVATE|CONFIDENTIAL)$/i.test(String(c.getFirstPropertyValue("class")??master.getFirstPropertyValue("class")??"")))return;
    const startProp=c.getFirstProperty("dtstart")||master.getFirstProperty("dtstart");
    const endProp=c.getFirstProperty("dtend")||master.getFirstProperty("dtend")||startProp;
    const s=toMs(start,startProp),e=end?toMs(end,endProp):s;
    if(!Number.isFinite(s)||!Number.isFinite(e)||e<s)throw Error("Invalid event range");
    if((annual?s>=horizon:s>horizon)||(e>s?e<=lower:s<lower))return;
    const title=clean(c.getFirstPropertyValue("summary")??master.getFirstPropertyValue("summary"),240)||"Untitled event";
    const location=clean(c.getFirstPropertyValue("location")??master.getFirstPropertyValue("location"),300);
    const uid=String(master.getFirstPropertyValue("uid")||c.getFirstPropertyValue("uid")||"");
    const rid=c.getFirstPropertyValue("recurrence-id");
    const instance=original?toMs(original,master.getFirstProperty("dtstart")):rid?toMs(rid,c.getFirstProperty("recurrence-id")):"single";
    const key=JSON.stringify([uid,instance]);
    if(seen.has(key))return;seen.add(key);
    const event={title,starts_at:new Date(s).toISOString(),ends_at:new Date(e).toISOString(),all_day:!!start.isDate,source,event_key:key};
    if(annual){
      const own=c.getAllProperties("categories");
      const properties=own.length?own:master.getAllProperties("categories");
      const categories=[...new Set(properties.flatMap(p=>p.getValues()).filter(v=>typeof v==="string").map(v=>clean(v,60)).filter(Boolean))].slice(0,4);
      if(categories.length)event.categories=categories;
    }else{event.location=location;event.event_url=null;}
    if(!annual&&source==="scoutbook"){const text=description(c,master),map=locationURL(c,master);if(text)event.description=text;if(map)event.location_url=map;}
    events.push(event);
    if(events.length>1000)throw Error(annual?"Too many annual events":"Too many upcoming events");
  };
  const masters=new Map(),exceptions=new Map();
  for(const c of components){
    const uid=String(c.getFirstPropertyValue("uid")||"");
    if(!uid)throw Error("Event UID missing");
    if(c.hasProperty("recurrence-id")){
      if(c.getFirstProperty("recurrence-id").getParameter("range"))throw Error("Unsupported recurring range override");
      if(!exceptions.has(uid))exceptions.set(uid,[]);
      exceptions.get(uid).push(c);
    }else{
      if(masters.has(uid))throw Error("Duplicate event UID");
      masters.set(uid,c);
    }
  }
  let iterations=0;
  for(const [uid,c] of masters){
    if(cancelled(c))continue;
    const ev=new ICAL.Event(c,{exceptions:[],strictExceptions:true});
    if(!ev.startDate)throw Error("Event start missing");
    const overrides=exceptions.get(uid)||[];
    for(const x of overrides)ev.relateException(new ICAL.Event(x,{exceptions:[]}));
    if(ev.isRecurring()){
      const iterator=ev.iterator();
      let occurrence;
      while((occurrence=iterator.next())){
        if(++iterations>25000)throw Error("Recurrence expansion exceeds limit");
        if(toMs(occurrence,c.getFirstProperty("dtstart"))>horizon)break;
        const details=ev.getOccurrenceDetails(occurrence);
        if(details.item===ev)add(c,details.startDate,details.endDate,c,occurrence);
      }
      for(const x of overrides){
        if(cancelled(x))continue;
        const override=new ICAL.Event(x,{exceptions:[]});
        add(x,override.startDate,override.endDate,c);
      }
    }else{
      if(overrides.length)throw Error("Unexpected recurrence override");
      add(c,ev.startDate,ev.endDate);
    }
  }
  for(const [uid,items] of exceptions)if(!masters.has(uid)){
    for(const c of items){
      if(cancelled(c))continue;
      const ev=new ICAL.Event(c,{exceptions:[]});
      add(c,ev.startDate,ev.endDate,c);
    }
  }
  for(const event of events){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(event.event_key));event.event_key=source+":"+Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");}
  events.sort((a,b)=>a.starts_at.localeCompare(b.starts_at)||a.title.localeCompare(b.title));
  if(!annual&&source==="scoutbook"){
    // The database snapshot is limited to 500,000 bytes. Reserve the base event
    // metadata and enough JSONB punctuation space, then share the remaining
    // budget across descriptions. Never let long descriptions break the sync.
    const encoder=new TextEncoder(),bytes=s=>encoder.encode(s).byteLength,notes=[],maps=[];
    for(const event of events){
      if(event.description){notes.push({event,text:event.description});delete event.description;}
      if(event.location_url){maps.push({event,url:event.location_url});delete event.location_url;}
    }
    let remaining=Math.max(0,490000-bytes(JSON.stringify(events))-events.length*24);
    // Keep map links whole or omit them; never truncate a URL.
    for(const {event,url} of maps){const cost=bytes(JSON.stringify({location_url:url}))+4;if(cost<=remaining){event.location_url=url;remaining-=cost;}}
    notes.sort((a,b)=>bytes(a.text)-bytes(b.text));
    for(let i=0;i<notes.length;i++){
      const {event,text}=notes[i],allowance=Math.floor(remaining/(notes.length-i));
      const cost=s=>bytes(JSON.stringify({description:s}))+4;
      if(allowance<cost("…"))continue;
      if(cost(text)<=allowance){event.description=text;remaining-=cost(text);continue;}
      const chars=Array.from(text);let lo=0,hi=chars.length;
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(cost(chars.slice(0,mid).join("")+"…")<=allowance)lo=mid;else hi=mid-1;}
      if(lo>0){event.description=chars.slice(0,lo).join("")+"…";remaining-=cost(event.description);}
    }
  }
  if(annual&&new TextEncoder().encode(JSON.stringify(events)).byteLength+events.length*24>950000)throw Error("Annual calendar snapshot exceeds limit");
  return events;
}
