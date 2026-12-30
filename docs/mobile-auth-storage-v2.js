"use strict";
// Mobile remembering remains an explicit, device-local choice. Desktop tabs
// share temporary sessions in memory, without opting into durable storage.
window.createBasecampMobileAuthStorage=function(win,doc){
 const mobile=doc.documentElement.dataset.mobilePreview==="true";
 const key="troop120-toolbox-mobile-auth",modeKey=key+"-mode",verifierKey=key+"-code-verifier";
 if(!mobile)return desktopAuth(win);
 const field=doc.getElementById("mobile-stay-signed-in"),choice=doc.getElementById("mobile-stay-signed-in-choice"),note=doc.getElementById("mobile-stay-signed-in-note");
 function available(name){
  try{const s=win[name],probe=key+"-storage-test";s.setItem(probe,"1");s.removeItem(probe);return s;}catch{return null;}
 }
 const memory=new Map(),temporary=available("sessionStorage")||{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const persistent=available("localStorage");
 // An explicit temporary choice in this tab takes precedence over a saved login
 // elsewhere in the same browser. A new app launch resumes an opted-in session.
 const priorMode=temporary.getItem(modeKey);
 let remembered=!!persistent&&(priorMode==="persistent"||
  (priorMode!=="temporary"&&temporary.getItem(key)===null&&temporary.getItem(verifierKey)===null&&(persistent.getItem(key)!==null||persistent.getItem(verifierKey)!==null)));
 // Freeze the selected storage for this tab across reloads, even before the
 // user signs in. Another tab must not silently replace a temporary identity.
 temporary.setItem(modeKey,remembered?"persistent":"temporary");
 const selected=()=>remembered?persistent:temporary;
 function syncChoice(){choice.hidden=false;field.checked=remembered;field.disabled=!persistent;note.textContent=persistent?"Use only on your personal device. Sign out when sharing it.":"This browser does not allow persistent sign-in.";}
 syncChoice();
 field.addEventListener("change",()=>{
  const want=!!persistent&&field.checked;
  if(want===remembered){syncChoice();return;}
  // Never switch an authenticated client to a different stored identity.
  // The control is offered only while signed out, and frozen during sign-in.
  if(selected().getItem(key)!==null||(want&&persistent.getItem(key)!==null)){
   syncChoice();note.textContent="A session is already saved in this browser. Sign out of it before changing this option.";return;
  }
  selected().removeItem(verifierKey);
  remembered=want;
  temporary.setItem(modeKey,want?"persistent":"temporary");
  syncChoice();
 });
 return {storageKey:key,storage:{
   getItem:k=>selected().getItem(k),
   setItem:(k,v)=>selected().setItem(k,v),
   removeItem:k=>selected().removeItem(k)
  },subscribe(listener){
   win.addEventListener?.("storage",event=>{if(remembered&&event.storageArea===persistent&&event.key===key)listener(event.newValue);});
  },lockChoice(){field.disabled=true;},unlockChoice(){syncChoice();}};
};


// Supabase supports asynchronous custom storage. Share only its session entry;
// the OAuth PKCE verifier remains tab-local. The SDK still controls expiration,
// renewal, locking and revocation. Unsupported browsers retain tab storage.
function desktopAuth(win){
 const key="troop120-toolbox-auth",memory=new Map();
 let tab;
 try{tab=win.sessionStorage;tab.getItem(key);}catch{
  tab={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 }
 const listeners=new Set();
 const result={storageKey:key,storage:tab,lockChoice(){},unlockChoice(){},subscribe(fn){listeners.add(fn);}};
 if(!win.SharedWorker)return result;
 let port;
 try{port=new win.SharedWorker("./desktop-auth-session-worker-v1.js","basecamp-desktop-auth").port;}catch{return result;}
 let sequence=0,connected=false,disabled=false;
 const pending=new Map();
 function mirror(value){if(value===null)tab.removeItem(key);else tab.setItem(key,value);}
 function request(op,fields={}){
  return new Promise((resolve,reject)=>{
   const id=++sequence;
   const timer=setTimeout(()=>{pending.delete(id);reject(new Error("Session storage unavailable"));},2500);
   pending.set(id,{resolve,reject,timer});
   try{port.postMessage({id,op,...fields});}catch(error){clearTimeout(timer);pending.delete(id);reject(error);}
  });
 }
 port.onmessage=({data:m})=>{
  if(disabled||!m)return;
  if(m.changed){mirror(m.value);for(const fn of listeners)fn(m.value);return;}
  const item=pending.get(m.id);
  if(item){clearTimeout(item.timer);pending.delete(m.id);item.resolve(m.value);}
 };
 port.start();
 const ready=request("init",{seed:tab.getItem(key)}).then(value=>{connected=true;mirror(value);},()=>{
  disabled=true;port.close();
 });
 async function access(op,k,value){
  if(k!==key)return op==="get"?tab.getItem(k):op==="set"?tab.setItem(k,value):tab.removeItem(k);
  await ready;
  if(!connected)return op==="get"?tab.getItem(k):op==="set"?tab.setItem(k,value):tab.removeItem(k);
  const current=await request(op,{value});
  mirror(current);
  return op==="get"?current:undefined;
 }
 result.storage={getItem:k=>access("get",k),setItem:(k,v)=>access("set",k,v),removeItem:k=>access("remove",k)};
 return result;
}
