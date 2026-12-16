"use strict";
// Public release metadata only; never read or modify application data, auth storage,
// service-worker registration, or offline state. Reload only on an explicit user action.
(function(root){
 const validId=value=>typeof value==="string"&&/^[a-f0-9]{40}$/.test(value);
 function authPending(url){
  const query=url.searchParams,fragment=new URLSearchParams(url.hash.slice(1));
  return ["code","access_token","refresh_token","token_hash","error","error_description"].some(k=>query.has(k)||fragment.has(k));
 }
 function create({win,doc,fetcher=win.fetch.bind(win),now=Date.now}){
  const loaded=doc.querySelector('meta[name="basecamp-release"]')?.content;
  if(!validId(loaded))return null; // Unstamped source, legacy GitHub Pages, or development.
  let pending=null,notice=null,busy=false,lastCheck=-Infinity,snoozedUntil=0;
  const interval=120000;
  function hide(){if(notice)notice.hidden=true;}
  function display(){
   if(!pending||doc.hidden||now()<snoozedUntil||authPending(new URL(win.location.href)))return;
   if(!notice){
    notice=doc.createElement("aside");notice.className="basecamp-release-notice";
    notice.setAttribute("aria-label","Application update");
    const heading=doc.createElement("p");heading.setAttribute("role","status");heading.textContent="A BASE C.A.M.P. update is available.";
    const message=doc.createElement("p");message.textContent="Save any unfinished work before loading the update.";
    const actions=doc.createElement("div");actions.className="basecamp-release-notice-actions";
    const later=doc.createElement("button");later.type="button";later.textContent="Later";later.className="secondary";
    later.addEventListener("click",()=>{snoozedUntil=now()+15*60*1000;hide();});
    const reload=doc.createElement("button");reload.type="button";reload.textContent="Load update";
    reload.addEventListener("click",()=>{
     const url=new URL(win.location.href);
     if(!validId(pending)||authPending(url))return;
     url.searchParams.set("release",pending);
     win.location.replace(url.href);
    });
    actions.append(later,reload);notice.append(heading,message,actions);doc.body.append(notice);
   }
   notice.hidden=false;
  }
  async function check(){
   if(doc.hidden||win.navigator.onLine===false||busy||authPending(new URL(win.location.href)))return;
   if(now()-lastCheck<interval){display();return;}
   busy=true;lastCheck=now();
   try{
    // A nonce also defeats older CDN/browser entries from before this cache policy.
    const url=new URL("./release-info.json",win.location.href);
    url.searchParams.set("check",String(now()));
    const response=await fetcher(url.href,{cache:"no-store",credentials:"omit",redirect:"error"});
    if(!response.ok)return;
    const release=await response.json();
    if(!validId(release?.release))return;
    if(release.release===loaded){pending=null;hide();return;}
    if(pending!==release.release){pending=release.release;snoozedUntil=0;}
    display();
   }catch{/* Offline or temporary network failure: keep this session untouched. */}
   finally{busy=false;}
  }
  return {check};
 }
 if(typeof module==="object"&&module.exports){module.exports={create,authPending,validId};return;}
 const doc=root.document;
 function mount(){
  const update=create({win:root,doc});
  if(!update)return;
  root.addEventListener("focus",update.check);
  root.addEventListener("pageshow",update.check);
  root.addEventListener("online",update.check);
  doc.addEventListener("visibilitychange",update.check);
  root.setInterval(update.check,120000);
  void update.check();
 }
 if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",mount,{once:true});
 else mount();
})(typeof window==="object"?window:globalThis);
