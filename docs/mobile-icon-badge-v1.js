"use strict";
// Foundation only: never requests permission, creates notifications, or polls.
// The OS chooses the badge appearance. Background delivery requires the
// separately validated, opt-in notification enrollment and push system.
window.createBasecampIconBadge=function({
 navigator:nav=window.navigator,
 installed=()=>document.documentElement.dataset.mobilePreview==="true"&&(window.matchMedia("(display-mode: standalone)").matches||nav.standalone===true),
 permitted=()=>window.Notification?.permission==="granted"
}={}){
 let running=false,pending=null;
 async function drain(){
  if(running)return;
  running=true;
  try{
   while(pending!==null){
    const count=pending;pending=null;
    try{
     if(!installed()||typeof nav?.setAppBadge!=="function")continue;
     if(count>0&&permitted())await nav.setAppBadge(count);
     else if(typeof nav.clearAppBadge==="function")await nav.clearAppBadge();
     else await nav.setAppBadge(0);
    }catch{/* Unsupported OS, revoked permission, or a platform error must not affect Basecamp. */}
   }
  }finally{running=false;}
 }
 return {update(count){
  // No names, content, room identifiers, or persisted account information.
  pending=Number.isSafeInteger(count)&&count>=0?count:0;
  void drain();
 }};
};
