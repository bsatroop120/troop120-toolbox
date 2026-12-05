"use strict";
(function(root){
 const isEvent=e=>typeof e?.source==="string"&&/^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(e.source);
 const types=new Set(["meeting","noMeeting","holiday","school","leadership","council","district","outing","fundraising","other"]);
 function parse(data){
   if(!data||!Array.isArray(data.events)||data.events.length>500||typeof data.truncated!=="boolean"||typeof data.needs_sync!=="boolean"||!Number.isInteger(data.source_count)||data.source_count<0)throw Error("Calendar response unavailable");
   const seen=new Set(),events=[];
   for(const e of data.events){
     if(!isEvent(e)||typeof e.event_key!=="string"||!e.event_key.startsWith(e.source+":")||!/^[a-f0-9]{64}$/.test(e.event_key.slice(e.source.length+1))||seen.has(e.event_key)||typeof e.title!=="string"||!e.title.trim()||e.title.length>480||typeof e.source_name!=="string"||!e.source_name.trim()||e.source_name.length>160||!["everyone","adult_leaders","only_me"].includes(e.visibility)||!(types.has(e.default_type)||typeof e.default_type==="string"&&/^custom_[0-9a-f]{32}$/.test(e.default_type))||typeof e.all_day!=="boolean"||!Array.isArray(e.categories)||e.categories.length>4||e.categories.some(c=>typeof c!=="string")||!Number.isFinite(Date.parse(e.starts_at))||!Number.isFinite(Date.parse(e.ends_at))||Date.parse(e.ends_at)<Date.parse(e.starts_at))throw Error("Invalid calendar event");
     seen.add(e.event_key);
     events.push({source:e.source,event_key:e.event_key,title:e.title,source_name:e.source_name,visibility:e.visibility,default_type:e.default_type,starts_at:e.starts_at,ends_at:e.ends_at,all_day:e.all_day,categories:e.categories.slice()});
   }
   return {events,source_count:data.source_count,truncated:data.truncated,needs_sync:data.needs_sync,refreshed_at:typeof data.refreshed_at==="string"&&Number.isFinite(Date.parse(data.refreshed_at))?data.refreshed_at:null};
 }
 async function read(client,unit){
   try{const r=await client.rpc("get_toolbox_supplemental_calendar_upcoming",{p_unit_id:unit});if(r.error)return null;return parse(r.data);}catch{return null;}
 }
 function merge(legacy,extra,now=Date.now()){
   // The caller supplies already-authorized legacy events. Do not deduplicate
   // across the privacy boundary, and strip old supplemental rows on refresh.
   return [...(Array.isArray(legacy)?legacy:[]).filter(e=>!isEvent(e)),...(extra?.events||[])]
    .filter(e=>Date.parse(e.ends_at)>Date.parse(e.starts_at)?Date.parse(e.ends_at)>now:Date.parse(e.starts_at)>=now)
    .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.title.localeCompare(b.title));
 }
 function label(e){return isEvent(e)?e.source_name+(e.visibility==="only_me"?" (Only Me)":e.visibility==="adult_leaders"?" (Adult Leaders Only)":""):"";}
 // Only one lazy attempt per browser every five minutes. The database is
 // authoritative across browsers and prevents a source refresh within six hours.
 let lastAuto=0,autoInFlight=false;
 async function refreshDue(client,unit,now=Date.now()){
   if(!unit||autoInFlight||(lastAuto&&now-lastAuto<300000))return "cached";
   autoInFlight=true;lastAuto=now;
   try{
     const r=await client.functions.invoke("supplemental-calendar-refresh",{body:{unit_id:unit,mode:"auto"}});
     return !r.error&&["updated","cached"].includes(r.data?.status)?r.data.status:"unavailable";
   }catch{return "unavailable";}finally{autoInFlight=false;}
 }
 const api={isEvent,parse,read,merge,label,refreshDue};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root)root.BasecampSupplementalEvents=api;
})(typeof window!=="undefined"?window:null);
