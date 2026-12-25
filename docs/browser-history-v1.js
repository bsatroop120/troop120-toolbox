"use strict";
// Route payloads remain in memory. Browser history carries only an opaque
// session marker and index, never member IDs, form values or event details.
(function(root){
 function create(win,restore){
  const history=win.history;
  let marker=null,index=-1,routes=[],replaying=false,returning=false;
  const state=()=>({basecampHistory:marker,index});
  function clear(){marker=null;index=-1;routes=[];replaying=false;returning=false;}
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
  return {record,clear};
 }
 if(typeof module!=="undefined"&&module.exports)module.exports=create;
 else root.createBasecampBrowserHistory=create;
})(typeof window!=="undefined"?window:null);
