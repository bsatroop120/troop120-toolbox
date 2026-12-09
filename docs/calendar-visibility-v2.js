"use strict";
// Troop-wide calendar display visibility; the server enforces the same preference.
window.createBasecampRSVPSourceSettings=function({client,el,getAdminUnit,getGeneration,onSaved}){
 const panels={"band-admin-panel":"band","google-calendar-admin-panel":"google","scoutbook-calendar-admin-panel":"scoutbook"};
 const sources=Object.values(panels);
 let seq=0,active=null,busy=false,saved=null;
 const check=source=>el(source+"-calendar-visible"),notice=source=>el(source+"-calendar-visibility-status");
 function status(source,text,error=false){notice(source).textContent=text;notice(source).dataset.error=String(error);}
 function reset(){
  seq++;active=null;busy=false;saved=null;
  for(const source of sources){check(source).checked=false;check(source).disabled=true;status(source,"");}
 }
 function valid(source,unit,g,ticket){return active===source&&seq===ticket&&getAdminUnit()===unit&&getGeneration()===g;}
 function validSettings(data){return sources.every(s=>typeof data?.[s]==="boolean");}
 async function open(panel){
  reset();const source=panels[panel],unit=getAdminUnit(),g=getGeneration(),ticket=seq;
  if(!source||!unit)return;active=source;busy=true;status(source,"Loading Calendar visibility…");
  try{
   const {data,error}=await client.rpc("get_toolbox_rsvp_source_settings",{p_unit_id:unit});
   if(!valid(source,unit,g,ticket))return;
   if(error||!validSettings(data))throw Error();
   saved=data[source];check(source).checked=saved;status(source,"");
  }catch{if(valid(source,unit,g,ticket))status(source,"Calendar visibility unavailable. Reopen this page to retry.",true);}
  finally{if(valid(source,unit,g,ticket)){busy=false;check(source).disabled=typeof saved!=="boolean";}}
 }
 async function save(source){
  const unit=getAdminUnit(),g=getGeneration(),ticket=seq;
  if(!unit||busy||typeof saved!=="boolean"||!valid(source,unit,g,ticket))return;
  const next=check(source).checked;busy=true;check(source).disabled=true;status(source,"Saving…");
  try{
   const {data,error}=await client.rpc("save_toolbox_rsvp_source_setting",{p_unit_id:unit,p_source:source,p_show_setup:next});
   if(!valid(source,unit,g,ticket))return;
   if(error||!validSettings(data))throw Error();
   saved=data[source];status(source,saved?"Calendar shown.":"Calendar hidden. Existing data and calendar connection are retained.");
   if(onSaved)onSaved();
  }catch{if(valid(source,unit,g,ticket))status(source,"Unable to confirm the setting. Reopen this page before trying again.",true);}
  finally{if(valid(source,unit,g,ticket)){busy=false;check(source).checked=saved;check(source).disabled=false;}}
 }
 for(const source of sources)check(source).addEventListener("change",()=>void save(source));
 return {open,reset};
};
