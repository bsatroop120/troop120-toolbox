"use strict";
// Explicitly opted-in, JSON-like read data only, never authorization decisions,
// credentials, private document URLs or writes. One verified account/unit per
// instance; no browser persistence, background timers or network interception.
window.createBasecampApplicationCache=function({
 freshForMs=300000,maxStaleMs=300000,maxEntries=128,now=()=>performance.now()
}={}){
 if(!Number.isFinite(freshForMs)||freshForMs<0||!Number.isFinite(maxStaleMs)||maxStaleMs<0||
    !Number.isInteger(maxEntries)||maxEntries<1)throw Error("Invalid cache limits");
 let active=null;
 const copy=value=>structuredClone(value);
 function clear(){
  if(active){active.entries.clear();active.requests.clear();}
  active=null;
 }
 function bind(actor,unit){
  if(typeof actor!=="string"||!actor||typeof unit!=="string"||!unit)throw Error("Verified account and unit required");
  clear();
  const scope={entries:new Map(),requests:new Map()},entries=scope.entries,requests=scope.requests;
  active=scope;
  const isActive=()=>active===scope;
  const assertActive=()=>{if(!isActive())throw Error("Cache scope ended");};
  function assertEntry(key,entry){assertActive();if(entries.get(key)!==entry)throw Error("Cache entry invalidated");}
  function isFresh(key){
   const entry=entries.get(key);
   return isActive()&&!!entry?.hasValue&&now()-entry.savedAt<freshForMs;
  }
  function invalidate(...keys){
   if(!isActive())return;
   for(const key of keys){entries.delete(key);requests.delete(key);}
  }
  function invalidatePrefix(prefix){
   if(!isActive()||typeof prefix!=="string"||!prefix)return;
   for(const store of [entries,requests])for(const key of store.keys())if(key.startsWith(prefix))store.delete(key);
  }
  function load(key,entry,loader){
   if(entry.pending)return entry.pending;
   entry.pending=Promise.resolve().then(()=>{
    assertEntry(key,entry);
    return loader();
   }).then(value=>{
    assertEntry(key,entry);
    entry.value=copy(value);entry.hasValue=true;entry.savedAt=now();
    return entry.value;
   }).finally(()=>{
    if(isActive()&&entries.get(key)===entry){
     entry.pending=null;
     if(!entry.hasValue)entries.delete(key);
    }
   });
   return entry.pending;
  }
  async function read(key,loader,{force=false}={}){
   assertActive();
   if(typeof key!=="string"||!key||typeof loader!=="function")throw Error("Cache key and loader required");
   let entry=entries.get(key);
   if(!entry){
    if(entries.size>=maxEntries){
     const victim=[...entries].find(([,candidate])=>!candidate.pending);
     if(!victim)throw Error("Cache capacity reached; retry later");
     entries.delete(victim[0]);
    }
    entry={hasValue:false,pending:null,savedAt:0,value:undefined};
   }else entries.delete(key);
   entries.set(key,entry); // LRU among entries with no request running.
   const age=now()-entry.savedAt;
   if(!force&&entry.hasValue&&age<freshForMs)return {value:copy(entry.value),stale:false,refresh:null};
   const pending=load(key,entry,loader);
   if(!force&&entry.hasValue&&age<freshForMs+maxStaleMs){
    // Stale-while-revalidate within a bounded window. Callers can await the
    // refresh to update visible UI; an ignored background failure is handled.
    const refresh=pending.then(value=>{assertEntry(key,entry);return copy(value);});
    refresh.catch(()=>{});
    return {value:copy(entry.value),stale:true,refresh};
   }
   const value=await pending;
   assertEntry(key,entry);
   return {value:copy(value),stale:false,refresh:null};
  }
  // Live reads (including permission checks) may share an in-flight request
  // but never a settled result. Invalidation and account changes revoke it.
  function share(key,loader){
   assertActive();
   if(requests.has(key))return requests.get(key);
   const pending=Promise.resolve().then(()=>{
    assertActive();if(requests.get(key)!==pending)throw Error("Request invalidated");
    return loader();
   }).then(value=>{
    assertActive();if(requests.get(key)!==pending)throw Error("Request invalidated");
    return value;
   }).finally(()=>{if(requests.get(key)===pending)requests.delete(key);});
   requests.set(key,pending);return pending;
  }
  return Object.freeze({read,share,isFresh,invalidate,invalidatePrefix,matches:(expectedActor,expectedUnit)=>isActive()&&actor===expectedActor&&unit===expectedUnit});
 }
 return Object.freeze({bind,clear});
};
