"use strict";
// Stage 1: off. Do not change until the reviewed production backend deployment
// and all three function smoke checks have succeeded. Stage 2: admin-pilot.
// Stage 3: everyone. Owner approved direct troop-wide release; signed-in pilot deferred.
// This is a rollout guard, not an access-control mechanism.
(function(root){
 const mode="everyone";
 const panels=new Set(["annual-calendar-panel","calendar-sources-admin-panel"]);
 function eligible(stage,member,roles){
   if(!member||member.active!==true||!Array.isArray(roles)||!roles.length)return false;
   if(stage==="admin-pilot")return member.member_type==="adult"&&roles.includes("admin");
   return stage==="everyone";
 }
 async function ready(client,{unit,actor,member,roles,stage=mode}={}){
   // Off, unknown stages and ineligible accounts do not contact new RPCs.
   if(!unit||!actor||!eligible(stage,member,roles))return false;
   try{
     const r=await client.rpc("get_toolbox_annual_calendar_release_readiness",{p_unit_id:unit,p_expected_actor:actor});
     return !r.error&&r.data===true;
   }catch{return false;}
 }
 function canOpen(panel,available){return !panels.has(panel)||available===true;}
 function setControls(doc,available){
   for(const node of doc.querySelectorAll("[data-annual-release]"))node.hidden=available!==true;
 }
 const api={mode,eligible,ready,canOpen,setControls};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root)root.BasecampAnnualCalendarRelease=Object.freeze(api);
})(typeof window!=="undefined"?window:null);
