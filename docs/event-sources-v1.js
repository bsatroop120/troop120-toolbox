"use strict";
// The two sources retain independent snapshots and their original stable event identifiers.
window.BasecampEventSources=(()=>{
 const cleanTitle=s=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
 const valid=e=>e&&typeof e.title==="string"&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at));
 const signature=e=>JSON.stringify([cleanTitle(e.title),Date.parse(e.starts_at),Date.parse(e.ends_at),!!e.all_day]);
 function merge(band,google){
  const primary=(Array.isArray(band)?band:[]).filter(valid).map(e=>({...e,source:"band"}));
  const known=new Set(primary.map(signature)),keys=new Set();
  const secondary=(Array.isArray(google)?google:[]).filter(e=>valid(e)&&/^google:[a-f0-9]{64}$/.test(e.event_key||"")).filter(e=>{
   if(known.has(signature(e))||keys.has(e.event_key))return false;
   keys.add(e.event_key);return true;
  }).map(e=>({...e,source:"google",event_url:null}));
  return [...primary,...secondary].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.title.localeCompare(b.title));
 }
 async function readGoogle(client,unit){
  try{
   const {data,error}=await client.from("toolbox_google_calendar_events").select("enabled,events,refreshed_at").eq("unit_id",unit).maybeSingle();
   if(error||!data||!data.enabled||!Array.isArray(data.events))return null;
   return data;
  }catch{return null}
 }
 function latest(b,g){const values=[b?.refreshed_at,g?.refreshed_at].filter(v=>Number.isFinite(Date.parse(v)));return values.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]||null;}
 return {merge,readGoogle,latest};
})();