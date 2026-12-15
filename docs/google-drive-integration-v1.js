"use strict";
(function(root){
 function create({client,el,getScope}){
  let serial=0,popup=null,timer=null,state=null,view=null,busy=false,reviewSerial=0;
  const panel=el("google-drive-admin-panel"),status=el("google-drive-connection-status"),account=el("google-drive-connected-account"),
   connect=el("google-drive-connect"),test=el("google-drive-test"),disconnect=el("google-drive-disconnect"),instructions=el("google-drive-setup-instructions");
  const review=el("google-drive-resource-review"),reviewList=el("google-drive-review-list"),reviewRefresh=el("google-drive-review-refresh");
  const snapshot=()=>{const s=getScope();return s?{...s,serial}:null;};
  const valid=s=>{const n=getScope();return !!s&&!!n&&s.serial===serial&&s.unit===n.unit&&s.actor===n.actor&&s.generation===n.generation&&!panel.hidden;};
  function closePopup(){
   if(timer!==null){root.clearInterval(timer);timer=null;}
   if(popup&&!popup.closed){try{popup.close();}catch{}}
   popup=null;state=null;
  }
  function render(){
   account.textContent=view?.connected&&view.account?"Connected account: "+view.account:"No Google account connected.";
   connect.textContent=view?.connected?"Reconnect Google Drive":"Connect Google Drive";
   connect.disabled=busy||!view?.available;
   test.disabled=busy||!view?.available||!view?.connected;
   disconnect.disabled=busy||!view?.connected;
   instructions.hidden=!!view?.connected;review.hidden=!view?.connected||!view?.available;reviewRefresh.disabled=busy;
  }
  function reset(){serial++;reviewSerial++;closePopup();view=null;busy=false;status.textContent="";reviewList.replaceChildren();render();}
  async function call(s,action,fields={}){
   const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action,unit_id:s.unit,...fields}});
   if(!valid(s))throw Error("Context changed");
   if(error)throw Error("Google Drive request failed");
   return data;
  }
  async function loadReview(){
   const s=snapshot(),seq=++reviewSerial;if(!valid(s)||!view?.connected||!view?.available)return;
   const doc=reviewList.ownerDocument,make=(tag,txt,cls)=>{const e=doc.createElement(tag);if(txt)e.textContent=txt;if(cls)e.className=cls;return e;};
   reviewList.replaceChildren(make("p","Loading saved Google Drive buttons…","small"));
   try{
    const data=await call(s,"drive-resources");
    if(!valid(s)||seq!==reviewSerial)return;
    if(!Array.isArray(data?.resources)||data.resources.length>500)throw Error();
    reviewList.replaceChildren();
    if(!data.resources.length)reviewList.append(make("p","No saved Google Drive file or folder buttons yet.","small"));
    for(const item of data.resources){
     const row=make("div","","calendar-source-card"),label=make("strong",item.label),audience=make("p",item.audience,"small"),approve=make("button",item.approved?"Revoke private access":"Approve private access","secondary");
     approve.type="button";
     approve.addEventListener("click",async()=>{
      if(!valid(s)||seq!==reviewSerial||busy)return;
      if(!item.approved&&!root.confirm("Allow the selected BASE C.A.M.P. audience to read this private Google Drive resource? "+item.audience))return;
      approve.disabled=true;
      try{await call(s,"drive-approve",{button_id:item.id,drive_signature:item.signature,drive_decision:item.approved?"revoke":"approve"});if(valid(s))await loadReview();}
      catch{if(valid(s)&&seq===reviewSerial){status.textContent="Resource approval failed. Refresh the resources and try again.";approve.disabled=false;}}
     });
     row.append(label,audience,make("p",item.approved?"Private access approved":"Uses original Google access only","small"),approve);reviewList.append(row);
    }
   }catch{if(valid(s)&&seq===reviewSerial)reviewList.replaceChildren(make("p","Unable to load saved Google Drive buttons. Refresh to try again.","small"));}
  }
  reviewRefresh.addEventListener("click",()=>void loadReview());
  async function open(){
   reset();const s=snapshot();if(!s)return;busy=true;status.textContent="Checking connection…";render();
   try{view=await call(s,"drive-status");
    status.textContent=view?.connected?(view.available?"Connected":"Connected account — access temporarily unavailable."):(view?.available?"Not connected":"Google Drive connection is not yet enabled for this unit.");
   }catch{if(valid(s))status.textContent="Connection status unavailable. Please try again.";}
   finally{if(valid(s)){busy=false;render();void loadReview();}}
  }
  connect.addEventListener("click",async()=>{
   const s=snapshot();if(!valid(s)||busy||!view?.available)return;
   // Open synchronously in the administrator's click event; no passwords or
   // provider tokens ever enter the BASE C.A.M.P. form or browser storage.
   popup=root.open("about:blank","basecamp-drive-connect","popup,width=600,height=720");
   if(!popup){status.textContent="Allow pop-ups for BASE C.A.M.P. and try again.";return;}
   busy=true;status.textContent="Opening Google sign-in…";render();
   try{
    const data=await call(s,"drive-start"),url=new URL(data.authorization_url);
    if(url.origin!=="https://accounts.google.com"||url.pathname!=="/o/oauth2/v2/auth"||url.searchParams.get("redirect_uri")!==root.location.origin+"/google-drive-connect.html")throw Error();
    state=url.searchParams.get("state");if(!state||popup.closed)throw Error();
    popup.location.replace(url.href);status.textContent="Complete sign-in and approve access in the Google window.";
    let checks=0;timer=root.setInterval(()=>{
     if(!valid(s)||!popup||popup.closed||++checks>=600){
      closePopup();
      if(valid(s)){busy=false;status.textContent="Google sign-in was closed or expired. Connect again to retry.";render();}
     }
    },1000);
   }catch{if(valid(s)){closePopup();busy=false;status.textContent="Unable to start Google sign-in. Check the unit connection or pop-up settings.";render();}}
  });
  root.addEventListener("message",async event=>{
   const s=snapshot(),data=event.data;
   if(!valid(s)||event.origin!==root.location.origin||!popup||event.source!==popup||!state||data?.type!=="basecamp-google-drive-callback"||data.state!==state)return;
   const returnedState=state,code=data.code;
   closePopup();
   if(typeof code!=="string"||!code){busy=false;status.textContent="Google access was not approved. Connect again when ready.";render();return;}
   status.textContent="Saving the private connection…";
   try{view=await call(s,"drive-finish",{drive_state:returnedState,drive_code:code});status.textContent="Google Drive connected.";}
   catch{if(valid(s))status.textContent="Connection could not be saved. Use the unit’s Google account; disconnect an existing different account first.";}
   finally{if(valid(s)){busy=false;render();void loadReview();}}
  });
  test.addEventListener("click",async()=>{
   const s=snapshot();if(!valid(s)||busy||!view?.available||!view.connected)return;
   busy=true;status.textContent="Testing Google Drive access…";render();
   try{view=await call(s,"drive-test");status.textContent=view?.healthy?"Connection healthy. Add the Google Drive links you want your unit to use.":"Connection unavailable. Reconnect Google Drive.";}
   catch{if(valid(s))status.textContent="Google Drive could not be reached. Reconnect using your unit’s account.";}
   finally{if(valid(s)){busy=false;render();}}
  });
  disconnect.addEventListener("click",async()=>{
   const s=snapshot();if(!valid(s)||busy||!view?.connected||!root.confirm("Disconnect Google Drive for this unit? Connected private resources may no longer open."))return;
   busy=true;status.textContent="Disconnecting…";render();
   try{view=await call(s,"drive-disconnect");status.textContent=view?.revoked===false?"Disconnected from BASE C.A.M.P. Revoke any remaining app access in your Google Account settings.":"Google Drive disconnected.";}
   catch{if(valid(s))status.textContent="Disconnect failed. Check the connection status and try again.";}
   finally{if(valid(s)){busy=false;render();reviewSerial++;reviewList.replaceChildren();}}
  });
  render();return {open,reset};
 }
 root.createBasecampGoogleDriveIntegration=create;
})(window);
