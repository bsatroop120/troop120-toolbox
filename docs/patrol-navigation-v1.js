"use strict";
// Presentation only: callers supply the server-authorized patrols and routes.
(function(root){
  function model(rows, roles, memberType, ownPatrolId=null){
    const unique=new Map();
    for(const p of Array.isArray(rows)?rows:[]){
      if(p&&typeof p.id==="string"&&typeof p.name==="string"&&!unique.has(p.id))unique.set(p.id,p);
    }
    const patrols=[...unique.values()];
    const staff=memberType==="adult"&&roles.some(r=>r==="admin"||r==="leader");
    const own=!staff&&memberType==="youth"?patrols.find(p=>p.id===ownPatrolId)||null:null;
    const others=own?patrols.length-1:patrols.length;
    return {patrols,staff,own,grouped:staff||(own?others>0:patrols.length>1),
      title:staff?"Patrols":own?"Other Patrols":"My Patrols",count:own?others:patrols.length,defaultOpen:!staff};
  }
  function preferenceKey(unit,actor){return "basecamp:patrol-navigation:v1:"+encodeURIComponent(unit)+":"+encodeURIComponent(actor);}
  function readPreference(storage,key,fallback){
    try{const value=storage.getItem(key);if(value==="open")return true;if(value==="closed")return false;}catch{}
    return fallback;
  }
  function savePreference(storage,key,open){try{storage.setItem(key,open?"open":"closed");}catch{}}
  const api={model,preferenceKey,readPreference,savePreference};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPatrolNavigation=api;
})(typeof window!=="undefined"?window:globalThis);
