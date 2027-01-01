"use strict";
// Detailed route payloads remain in memory. History may also carry an
// allowlisted static page hint, never member IDs, form values or event details.
(function(root){
 // Only explicitly supported view preferences are stored. No DOM, drafts,
 // fetched records or credentials are retained, and nothing is serialized.
 function createPageState(win){
  let scope=null,values=new Map(),route=null,pending=null;
  const stop=()=>{if(pending){pending.disconnect();pending=null;}};
  function clear(){stop();scope=null;values.clear();route=null;}
  function bind(actor,unit,generation){
   const key=actor&&unit?JSON.stringify([actor,unit,generation]):null;
   if(key!==scope){clear();scope=key;}
  }
  function get(key){return scope&&values.has(key)?JSON.parse(values.get(key)):undefined;}
  function set(key,value){
   if(!scope)return;
   values.delete(key);values.set(key,JSON.stringify(value));
   if(values.size>150)values.delete(values.keys().next().value);
  }
  function leave(){
   if(route&&!pending){const {key,pane}=route;set("scroll:"+key,{top:pane.scrollTop,y:win.scrollY||0});}
   stop();route=null;
  }
  function enter(key,pane,content){
   if(!scope||!pane||!content)return;
   const visit={key,pane};route=visit;
   const saved=get("scroll:"+key);
   if(!saved){if(!win.matchMedia("(min-width:901px)").matches)win.scrollTo(0,0);return;}
   const desktop=win.matchMedia("(min-width:901px)").matches;
   const restore=()=>{
    if(route!==visit)return;
    if(content.hidden){stop();return;}
    if(desktop)pane.scrollTop=saved.top;else win.scrollTo(0,saved.y);
    if(Math.abs((desktop?pane.scrollTop:win.scrollY)-(desktop?saved.top:saved.y))<=1)stop();
   };
   // Retry only on layout/content changes while the target has not yet
   // become reachable. Never fight deliberate user scrolling.
   if(win.ResizeObserver&&win.MutationObserver){
    const resize=new win.ResizeObserver(restore),mutation=new win.MutationObserver(restore);
    resize.observe(content);mutation.observe(content,{childList:true,subtree:true});
    pending={disconnect(){resize.disconnect();mutation.disconnect();}};
   }
   restore();
  }
  for(const type of ["wheel","touchstart","pointerdown","keydown"])win.addEventListener(type,stop,{passive:true,capture:true});
  return {bind,clear,get,set,leave,enter};
 }
 // Reload and old history entries can restore only static destinations.
 // Record-specific screens resume at a safe parent, not a saved editor.
 const staticPanels=new Set(["dashboard-panel","overview-panel","annual-calendar-panel","advancement-panel","resource-center-panel","welcome-panel","photos-panel","my-scouts-panel","posts-chats-panel","profile-panel","my-settings-panel","packing-panel","eagles-panel","all-patrols-panel","leadership-reports-panel","electronic-policy-panel","parent-handbook-panel","orientation-panel","first-campout-panel","eagle-resources-panel","venmo-panel"]);
 const leadershipSections=new Set(["home","plc","meetings","reports","structured-reports","minutes","committee-minutes","quartermaster","attendance","advancement-planning","historian"]);
 const adminPanels=new Set(["admin-panel","system-health-panel","patrol-admin-panel","announcements-admin-panel","chat-admin-panel","roles-permissions-panel","merit-badge-library-panel","system-accounts-panel","photos-panel","attendance-admin-panel","quartermaster-admin-panel","eagle-admin-panel","appearance-panel","scoutbook-admin-panel","calendar-sources-admin-panel","band-admin-panel","scoutbook-calendar-admin-panel","google-calendar-admin-panel","google-drive-admin-panel","historian-settings-panel","trip-drive-admin-panel","eagle-resources-admin-panel","electronic-policy-panel","parent-handbook-panel","venmo-panel","backups-panel","issue-admin-panel"]);
 const storageKey="basecamp-navigation-session-v1";
 function hint(args){
  const [id,tool,mode]=args;
  if(mode==="admin"){
   if(id==="admin-panel"&&tool==="administration-home")return "administration-home";
   return adminPanels.has(id)?"admin:"+id:"administration-home";
  }
  if(id==="event-details-panel")return ["annual-calendar-panel","dashboard-panel","overview-panel"].includes(tool?.back)?tool.back:"overview-panel";
  if(id==="leadership-reports-panel")return "leadership:"+ (leadershipSections.has(tool)?tool:"home");
  if(["patrol-center-panel","patrol-roster-panel","meal-planning-panel"].includes(id))return "dashboard-panel";
  if(id==="trip-planner-panel")return args[7]?.panel==="resource-center-panel"?"resource-center-panel":"leadership:home";
  if(id==="resource-library-panel")return "resource-center-panel";
  return staticPanels.has(id)?id:"dashboard-panel";
 }
 function decode(value){
  if(value==="administration-home")return ["admin-panel","administration-home","admin"];
  if(staticPanels.has(value))return [value,null,"troop"];
  if(typeof value==="string"&&value.startsWith("admin:")&&adminPanels.has(value.slice(6)))return [value.slice(6),null,"admin"];
  if(typeof value==="string"&&value.startsWith("leadership:")&&leadershipSections.has(value.slice(11)))return ["leadership-reports-panel",value.slice(11),"troop"];
  return null;
 }
 function create(win,restore){
  const history=win.history,pageState=createPageState(win);
  if("scrollRestoration" in history)history.scrollRestoration="manual";
  let marker=null,index=-1,routes=[],replaying=false,returning=false,replayArgs=null;
  let resumeEntry=null,resumeScope=null,revision=0;
  const state=()=>({basecampHistory:marker,index,...(resumeScope?{page:hint(routes[index]?.args||["dashboard-panel"])}:{})});
  function clear(){revision++;pageState.clear();marker=null;index=-1;routes=[];replaying=false;returning=false;resumeEntry=null;resumeScope=null;replayArgs=null;}
  function forgetResume(){clear();try{win.sessionStorage.removeItem(storageKey);}catch{}}
  async function bindResume(actor,unit){
   // The tab-local binding contains a digest, not raw identity or unit IDs.
   // A missing/blocked storage or crypto API merely disables reload restore.
   if(!actor||!unit)return null;
   const ticket=revision;
   try{
    const bytes=new TextEncoder().encode(JSON.stringify([actor,unit]));
    const digest=await win.crypto.subtle.digest("SHA-256",bytes);
    if(ticket!==revision)return null;
    const scope=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
    const saved=JSON.parse(win.sessionStorage.getItem(storageKey)||"null"),entry=history.state;
    resumeScope=scope;
    if(saved?.scope===scope&&typeof saved.marker==="string"&&entry?.basecampHistory===saved.marker&&Number.isSafeInteger(entry.index)&&entry.index>=0&&entry.index<1000000&&decode(entry.page)){
     resumeEntry=entry;return decode(entry.page);
    }
    win.sessionStorage.removeItem(storageKey);
   }catch{resumeScope=null;}
   return null;
  }
  function record(args){
   if(replaying){replayArgs=args;return;}
   if(returning)return;
   const key=JSON.stringify(args);
   if(index>=0&&routes[index]?.key===key)return;
   if(index<0){
    marker=resumeEntry?.basecampHistory||(String(Date.now())+"-"+String(Math.random()));
    index=resumeEntry?.index??0;resumeEntry=null;routes[index]={key,args};
    if(resumeScope)try{win.sessionStorage.setItem(storageKey,JSON.stringify({scope:resumeScope,marker}));}catch{resumeScope=null;}
    history.replaceState(state(),"");
   }else{
    routes.splice(++index);routes[index]={key,args};
    history.pushState(state(),"");
   }
  }
  // Resource detail is held only in the current in-memory history route,
  // like other detailed routes. Reload intentionally resumes the parent.
  function recordFolder(detail,replace=false){
   if(index<0||replaying||returning)return;
   const args=routes[index].args.slice(0,8);
   while(args.length<8)args.push(null);
   args.push(detail);
   if(replace&&routes[index].args[8]){
    routes[index]={key:JSON.stringify(args),args};
    history.replaceState(state(),"");
   }else record(args);
  }
  function backFolder(){
   if(index<=0||!routes[index]?.args[8])return false;
   history.back();return true;
  }
  win.addEventListener("popstate",event=>{
   if(!marker)return;
   const target=event.state;
   if(returning){returning=false;if(target?.basecampHistory===marker&&target.index===index)return;}
   if(target?.basecampHistory!==marker||!Number.isSafeInteger(target.index)||target.index<0||target.index>=1000000){
    history.replaceState(state(),"");return;
   }
   if(target.index===index)return;
   const args=routes[target.index]?.args||(resumeScope?decode(target.page):null);
   let accepted=false;
   replaying=true;replayArgs=null;
   try{accepted=!!args&&restore(...args)===true;}
   finally{
    replaying=false;
    if(accepted){index=target.index;const actual=replayArgs||args;routes[index]={key:JSON.stringify(actual),args:actual};history.replaceState(state(),"");}
    else{ returning=true;history.go(index-target.index); }
    replayArgs=null;
   }
  });
  function backAdvancement(){
   if(index<=0||routes[index-1]?.args[0]!=="advancement-panel")return false;
   history.back();return true;
  }
  return {record,backAdvancement,recordFolder,backFolder,clear,forgetResume,bindResume,pageState};
 }
 if(typeof module!=="undefined"&&module.exports)module.exports=create;
 else root.createBasecampBrowserHistory=create;
})(typeof window!=="undefined"?window:null);

