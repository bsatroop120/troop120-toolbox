"use strict";
// Separate mobile authentication namespace. Remembering a session is an explicit,
// device-local choice; desktop storage and server-side authorization are unchanged.
window.createBasecampMobileAuthStorage=function(win,doc){
 const mobile=doc.documentElement.dataset.mobilePreview==="true";
 const key="troop120-toolbox-mobile-auth",modeKey=key+"-mode",verifierKey=key+"-code-verifier";
 if(!mobile)return {storage:win.sessionStorage,storageKey:"troop120-toolbox-auth",lockChoice(){},unlockChoice(){}};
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
  },lockChoice(){field.disabled=true;},unlockChoice(){syncChoice();}};
};
