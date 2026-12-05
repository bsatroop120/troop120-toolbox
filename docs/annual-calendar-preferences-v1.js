"use strict";
(function(root){
 const legacy=new Set(["scoutbook","band","google","us-holidays"]),types=new Set(["meeting","noMeeting","holiday","school","leadership","council","district","outing","fundraising","other"]);
 // Keep event classification and server keys unchanged. Only these five
 // groups are user-filterable; obsolete saved hide flags cannot hide core events.
 const filterGroups=Object.freeze([
   Object.freeze({label:"Holiday",keys:Object.freeze(["holiday"])}),
   Object.freeze({label:"School Event",keys:Object.freeze(["school"])}),
   Object.freeze({label:"PLC & Committee",keys:Object.freeze(["leadership"])}),
   Object.freeze({label:"Council & District",keys:Object.freeze(["council","district"])}),
   Object.freeze({label:"Uncategorized",keys:Object.freeze(["other"])})
 ]);
 function groupsFor(catalog){
   if(!catalog||catalog.version===0)return filterGroups;
   return catalog.types.filter(t=>t.filter===true).map(t=>({label:t.label,keys:[t.key]}));
 }
 const typeKey=k=>typeof k==="string"&&(types.has(k)||/^custom_[0-9a-f]{32}$/.test(k));
 function typeVisibility(hiddenTypes,catalog=null){
   const hidden=new Set(hiddenTypes),result=Object.create(null);
   // A previous individual selection hides the combined group only if both
   // were hidden. Do not unexpectedly hide a previously visible event type.
   for(const group of groupsFor(catalog))if(group.keys.every(k=>hidden.has(k)))for(const k of group.keys)result[k]=false;
   return result;
 }
 const sourceKey=k=>typeof k==="string"&&(legacy.has(k)||/^supplemental:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(k));
 const validKey=(group,key)=>group==="source"?sourceKey(key):group==="type"&&typeKey(key);
 function parse(data){
   const check=(items,valid)=>Array.isArray(items)&&items.every(valid)&&new Set(items).size===items.length;
   if(!data||!check(data.hidden_sources,sourceKey)||!check(data.hidden_types,typeKey))throw Error("Invalid filter preferences");
   return {hidden_sources:data.hidden_sources.slice(),hidden_types:data.hidden_types.slice()};
 }
 function create(client,getContext){
   let tail=Promise.resolve();
   const current=c=>{const live=getContext();return !!c?.unit&&!!c?.actor&&live.unit===c.unit&&live.actor===c.actor&&live.generation===c.generation;};
   async function read(c){
     // A navigation or year change must not reload settings ahead of a queued save.
     await tail;
     if(!current(c))return null;
     try{
       const params={p_unit_id:c.unit,p_expected_actor:c.actor};
       let r=await client.rpc("get_toolbox_annual_filter_preferences_with_holidays",params);
       if(r.error?.code==="PGRST202"&&current(c))r=await client.rpc("get_toolbox_annual_filter_preferences",params);
       return current(c)&&!r.error?parse(r.data):null;
     }catch{return null;}
   }
   function save(c,group,key,visible){
     if(!(group==="reset"&&key===null&&visible===null)&&!(validKey(group,key)&&typeof visible==="boolean"))return Promise.resolve(false);
     const run=tail.then(async()=>{
       if(!current(c))return false;
       try{
         const r=await client.rpc("save_toolbox_annual_filter_preference",{p_unit_id:c.unit,p_expected_actor:c.actor,p_group:group,p_key:key,p_visible:visible});
         return current(c)&&!r.error&&r.data===true;
       }catch{return false;}
     });
     tail=run.then(()=>undefined,()=>undefined);
     return run;
   }
   return {read,save};
 }
 const api={create,parse,validKey,filterGroups,groupsFor,typeVisibility};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root)root.BasecampAnnualPreferences=api;
})(typeof window!=="undefined"?window:null);
