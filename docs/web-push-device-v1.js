"use strict";
window.createBasecampWebPush=function({client,el,message,getUnit,getActor,getGeneration}){
 const statusId="web-push-device-status",enable=el("web-push-enable"),disable=el("web-push-disable"),test=el("web-push-test"),refreshButton=el("web-push-refresh");
 const panel=el("my-settings-notifications");
 let registration=null,state=null,subscription=null,seq=0,busy=false;
 const supported=()=>window.isSecureContext&&"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
 const mobile=()=>document.documentElement.dataset.mobilePreview==="true";
 const visible=()=>!panel.hidden&&!el("my-settings-panel").hidden&&!!getUnit()&&!!getActor();
 const say=(s,e=false)=>message(statusId,s,e);
 const scope=()=>new URL("./",location.href).href;
 const script=()=>new URL("basecamp-push-sw.js",scope()).href;
 function ownWorker(r){return r&&r.scope===scope()&&[r.active,r.waiting,r.installing].filter(Boolean).every(w=>w.scriptURL===script());}
 function ticket(){const unit=getUnit(),actor=getActor(),generation=getGeneration(),n=++seq;return {unit,valid:()=>n===seq&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()};}
 function render(){
  enable.disabled=busy||!visible()||!state?.enabled||!registration?.active||!!subscription||!supported()||Notification.permission==="denied";
  disable.disabled=busy||!visible()||!subscription;
  test.disabled=busy||!visible()||!state?.enabled||!state?.enrolled||!subscription||!supported()||Notification.permission!=="granted";
  refreshButton.disabled=busy||!visible();
 }
 async function rpc(name,args){const {data,error}=await client.rpc(name,args);if(error)throw Error("Request unavailable");return data;}
 async function getRegistration(create=false){
  let r=await navigator.serviceWorker.getRegistration(scope());
  if(r&&!ownWorker(r))throw Error("Conflicting service worker");
  if(!r&&create)r=await navigator.serviceWorker.register(script(),{scope:scope()});
  if(r&&!r.active&&create){
   r=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("Worker not ready")),10000))]);
  }
  if(r&&!ownWorker(r))throw Error("Unexpected service worker");
  return r||null;
 }
 async function refresh(){
  if(!visible()||busy)return;
  state=null;subscription=null;registration=null;
  if(!mobile()){say("Open Base C.A.M.P. on your phone to enable phone notifications.");render();return;}
  if(!supported()){say("Phone notifications require a supported HTTPS browser. On iPhone, add Base C.A.M.P. to your Home Screen and open it there.");render();return;}
  const {unit,valid}=ticket();busy=true;render();say("Checking this device…");
  try{
   let r=await getRegistration(false),s=r?await r.pushManager.getSubscription():null;
   let value=await rpc("get_toolbox_web_push_status",{p_unit_id:unit,p_endpoint:s?.endpoint??null});
   if(!valid())return;
   if(value?.enabled&&!r){r=await getRegistration(true);s=await r.pushManager.getSubscription();
    value=await rpc("get_toolbox_web_push_status",{p_unit_id:unit,p_endpoint:s?.endpoint??null});}
   if(!valid())return;
   registration=r;subscription=s;state=value;
   if(!state?.enabled)say("Phone notification delivery is not enabled for this account.");
   else if(Notification.permission==="denied")say("Notifications are blocked. Change your phone or browser notification settings and select Refresh.");
   else if(s&&!value.enrolled)say("This browser subscription is not enrolled for your account. Disable it, then enable notifications.");
   else if(s&&value.enrolled&&Notification.permission==="granted")say("Phone notifications are enabled on this device.");
   else say("Enable phone notifications, then select the activities you want below.");
  }catch{if(valid())say("Phone notifications are unavailable. Select Refresh to retry.",true);}
  finally{if(valid()){busy=false;render();}}
 }
 function key(value){if(typeof value!=="string"||!/^[A-Za-z0-9_-]{87}$/.test(value))throw Error("Invalid server key");const b=atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=");return Uint8Array.from(b,c=>c.charCodeAt(0));}
 async function enroll(){
  if(enable.disabled)return;
  const {unit,valid}=ticket(),r=registration,serverKey=state.public_key;let created=null;
  busy=true;render();say("Requesting notification permission…");
  try{
   // Call the permission API directly from the user's click.
   const permission=await Notification.requestPermission();
   if(!valid())return;
   if(permission!=="granted"){say("Notification permission was not granted.");return;}
   created=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key(serverKey)});
   if(!valid()){await created.unsubscribe();return;}
   const json=created.toJSON();
   await rpc("register_toolbox_web_push_device",{p_unit_id:unit,p_endpoint:json.endpoint,p_p256dh:json.keys?.p256dh,p_auth:json.keys?.auth});
   if(!valid()){await created.unsubscribe();return;}
   subscription=created;state={...state,enrolled:true};say("Phone notifications are enabled on this device.");
  }catch{if(created)try{await created.unsubscribe();}catch{}if(valid())say("Device enrollment could not be confirmed. Select Refresh and try again.",true);}
  finally{if(valid()){busy=false;render();}}
 }
 async function removeDevice(unit){
  if(!supported())return true;
  let r,s;try{r=await getRegistration(false);s=await r?.pushManager.getSubscription();}catch{return false;}
  if(!s)return true;
  let removed=false,revoked=false;
  try{removed=await s.unsubscribe();if(!removed)removed=!(await r.pushManager.getSubscription());}catch{}
  if(unit)try{await rpc("revoke_toolbox_web_push_device",{p_unit_id:unit,p_endpoint:s.endpoint});revoked=true;}catch{}
  // A successful unsubscribe or a successful authenticated revocation
  // is sufficient to stop dispatch to this browser subscription.
  return removed||revoked;
 }
 async function turnOff(){
  if(disable.disabled)return;
  const {unit,valid}=ticket();busy=true;render();
  const ok=await removeDevice(unit);
  if(!valid())return;
  busy=false;
  if(ok)await refresh();else{say("Could not disable this device. Retry or revoke notification permission in phone settings.",true);render();}
 }
 async function requestTest(){
  if(test.disabled)return;
  const {unit,valid}=ticket(),endpoint=subscription.endpoint;busy=true;render();
  try{await rpc("queue_toolbox_web_push_test",{p_unit_id:unit,p_endpoint:endpoint});if(valid())say("Test queued. Delivery is not confirmed until the notification appears.");}
  catch{if(valid())say("Test could not be queued. Wait five minutes before trying again.",true);}
  finally{if(valid()){busy=false;render();}}
 }
 enable.addEventListener("click",()=>void enroll());disable.addEventListener("click",()=>void turnOff());test.addEventListener("click",()=>void requestTest());refreshButton.addEventListener("click",()=>void refresh());
 function reset(){seq++;state=null;registration=null;subscription=null;busy=false;render();say("");}
 return {open:()=>{if(visible())void refresh();},reset,canLeave:()=>!busy,disableOnSignOut:()=>mobile()?removeDevice(getUnit()):Promise.resolve(true),clearAfterAuthLoss:()=>{if(mobile())void removeDevice(null);}};
};
