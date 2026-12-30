"use strict";
// Route payloads remain in memory. Browser history carries only an opaque
// session marker and index, never member IDs, form values or event details.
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
 function create(win,restore){
  const history=win.history,pageState=createPageState(win);
  if("scrollRestoration" in history)history.scrollRestoration="manual";
  let marker=null,index=-1,routes=[],replaying=false,returning=false;
  const state=()=>({basecampHistory:marker,index});
  function clear(){pageState.clear();marker=null;index=-1;routes=[];replaying=false;returning=false;}
  function record(args){
   if(replaying||returning)return;
   const key=JSON.stringify(args);
   if(index>=0&&routes[index]?.key===key)return;
   if(index<0){
    marker=String(Date.now())+"-"+String(Math.random());index=0;routes=[{key,args}];
    history.replaceState(state(),"");
   }else{
    routes.splice(++index);routes[index]={key,args};
    history.pushState(state(),"");
   }
  }
  win.addEventListener("popstate",event=>{
   if(!marker)return;
   const target=event.state;
   if(returning){returning=false;if(target?.basecampHistory===marker&&target.index===index)return;}
   if(target?.basecampHistory!==marker||!Number.isInteger(target.index)||!routes[target.index]){
    history.replaceState(state(),"");return;
   }
   if(target.index===index)return;
   let accepted=false;
   replaying=true;
   try{accepted=restore(...routes[target.index].args)===true;}
   finally{
    replaying=false;
    if(accepted)index=target.index;
    else{ returning=true;history.go(index-target.index); }
   }
  });
  return {record,clear,pageState};
 }
 if(typeof module!=="undefined"&&module.exports)module.exports=create;
 else root.createBasecampBrowserHistory=create;
})(typeof window!=="undefined"?window:null);
