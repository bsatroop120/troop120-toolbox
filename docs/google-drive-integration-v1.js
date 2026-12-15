"use strict";
(function(root){
 function create({client,el,getScope}){
  let serial=0,popup=null,timer=null,state=null,view=null,busy=false;
  const panel=el("google-drive-admin-panel"),status=el("google-drive-connection-status"),account=el("google-drive-connected-account"),
   connect=el("google-drive-connect"),test=el("google-drive-test"),disconnect=el("google-drive-disconnect"),instructions=el("google-drive-setup-instructions");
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
   instructions.hidden=!!view?.connected;
  }
  function reset(){serial++;closePopup();view=null;busy=false;status.textContent="";render();}
  async function call(s,action,fields={}){
   const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action,unit_id:s.unit,...fields}});
   if(!valid(s))throw Error("Context changed");
   if(error)throw Error("Google Drive request failed");
   return data;
  }
  async function open(){
   reset();const s=snapshot();if(!s)return;busy=true;status.textContent="Checking connection…";render();
   try{view=await call(s,"drive-status");
    status.textContent=view?.connected?(view.available?"Connected":"Connected account — access temporarily unavailable."):(view?.available?"Not connected":"Google Drive connection is not yet enabled for this unit.");
   }catch{if(valid(s))status.textContent="Connection status unavailable. Please try again.";}
   finally{if(valid(s)){busy=false;render();}}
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
   finally{if(valid(s)){busy=false;render();}}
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
   finally{if(valid(s)){busy=false;render();}}
  });
  render();return {open,reset};
 }
 root.createBasecampGoogleDriveIntegration=create;
})(window);
