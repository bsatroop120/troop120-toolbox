"use strict";
// The three sources retain independent snapshots and their original stable event identifiers.
window.BasecampEventSources=(()=>{
 const cleanTitle=s=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
 const valid=e=>e&&typeof e.title==="string"&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at));
 const signature=e=>JSON.stringify([cleanTitle(e.title),Date.parse(e.starts_at),Date.parse(e.ends_at),!!e.all_day]);
 const allVisible={band:true,google:true,scoutbook:true};
 const visible=(settings,source)=>settings?.[source]===true;
 function merge(band,google,scoutbook,settings=allVisible){
  const result=(visible(settings,"band")&&Array.isArray(band)?band:[]).filter(valid).map(e=>({...e,source:"band"}));
  const known=new Set(result.map(signature)),keys=new Set();
  for(const [source,rows] of [["google",google],["scoutbook",scoutbook]]){
   const next=(visible(settings,source)&&Array.isArray(rows)?rows:[]).filter(e=>valid(e)&&new RegExp("^"+source+":[a-f0-9]{64}$").test(e.event_key||"")).filter(e=>{
    if(known.has(signature(e))||keys.has(e.event_key))return false;
    keys.add(e.event_key);return true;
   }).map(e=>({...e,source,event_url:null}));
   for(const e of next){result.push(e);known.add(signature(e));}
  }
  return result.sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at)||a.title.localeCompare(b.title));
 }
 async function readSource(client,unit,source){
  try{
   const {data,error}=await client.from("toolbox_"+source+"_calendar_events").select("enabled,events,refreshed_at").eq("unit_id",unit).maybeSingle();
   if(error||!data||!data.enabled||!Array.isArray(data.events))return null;
   return data;
  }catch{return null}
 }
 const readGoogle=(client,unit)=>readSource(client,unit,"google");
 const readScoutbook=(client,unit)=>readSource(client,unit,"scoutbook");
 function latest(...snapshots){const values=snapshots.map(s=>s?.refreshed_at).filter(v=>Number.isFinite(Date.parse(v)));return values.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]||null;}
 const label=e=>e.source==="google"?"Google Calendar":e.source==="scoutbook"?"Scoutbook Calendar":"";
 async function readVisibility(client,unit){
  try{
   const {data,error}=await client.rpc("get_toolbox_calendar_visibility",{p_unit_id:unit});
   if(error||!Object.keys(allVisible).every(s=>typeof data?.[s]==="boolean"))return null;
   return data;
  }catch{return null}
 }
 return {merge,readGoogle,readScoutbook,readVisibility,visible,latest,label};
})();