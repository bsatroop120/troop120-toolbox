"use strict";
(function(root){
 function create({client,panel,getScope,feature="historian"}){
  const el=id=>panel.querySelector("#"+id),url=el("feature-folder-url"),details=el("feature-folder-details"),status=el("feature-folder-status"),save=el("feature-folder-save"),verify=el("feature-folder-verify"),clear=el("feature-folder-clear"),cancel=el("feature-folder-cancel");
  let seq=0,scope=null,baseline=null,verified=null,busy=false,loaded=false;
  const valid=()=>!!scope&&getScope()?.unit===scope.unit&&getScope()?.generation===scope.generation&&!panel.hidden;
  const dirty=()=>loaded&&url.value.trim()!==(baseline?.url||"");
  const message=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
  function draw(){
   const idle=valid()&&loaded&&!busy;
   url.disabled=!idle;verify.disabled=!idle||!url.value.trim();clear.disabled=!idle||!url.value.trim();
   save.disabled=!idle||!dirty()||!!url.value.trim()&&(!verified||verified.input!==url.value.trim()||!verified.can_edit);
   cancel.disabled=!idle||!dirty();
   const info=verified?.result||(!dirty()?baseline:null);
   details.replaceChildren();if(info?.folder_name){
    const strong=panel.ownerDocument.createElement("strong");strong.textContent=info.folder_name;
    const state=panel.ownerDocument.createElement("p");state.textContent=info.shared_drive?"Shared Drive folder. Document creation requires separate verification.":"My Drive folder. Add Google Docs in this folder for the Historian to edit. New native document creation is unavailable.";
    details.append(strong,state);
    if(info.verified_at){const at=panel.ownerDocument.createElement("p");at.className="small";at.textContent="Last access verification: "+new Date(info.verified_at).toLocaleString();details.append(at);}
   }
  }
  async function request(action,payload={}){
   const {data,error}=await client.functions.invoke("resource-document-sources",{body:{action,unit_id:scope.unit,feature_code:feature,...payload}});
   if(error||!data||data.error)throw Error("Request failed");return data;
  }
  function close(){seq++;scope=null;baseline=null;verified=null;loaded=false;busy=false;url.value="";message("");draw();}
  async function open(){close();scope=getScope();if(!scope)return;const ticket=++seq;busy=true;message("Loading folder settings...");draw();try{
   const data=await request("feature-folder-status");if(ticket!==seq||!valid())return;baseline=data;loaded=true;url.value=data.url||"";message(data.url?"":"No folder configured.");
  }catch{if(ticket===seq&&valid())message("Unable to load folder settings.",true);}
  finally{if(ticket===seq){busy=false;draw();}}}
  function canLeave(){if(busy&&loaded)return false;if(!dirty())return true;return root.confirm("Discard unsaved folder settings?");}
  url.addEventListener("input",()=>{verified=null;message("");draw();});
  cancel.addEventListener("click",()=>{url.value=baseline?.url||"";verified=null;message("");draw();});
  clear.addEventListener("click",()=>{url.value="";verified=null;message("Save Changes to clear this folder configuration. Existing Drive files will not be changed.");draw();});
  verify.addEventListener("click",async()=>{if(!valid()||!loaded||busy||!url.value.trim())return;const ticket=seq,input=url.value.trim();busy=true;verified=null;message("Verifying access...");draw();try{
   const result=await request("feature-folder-verify",{folder_url:input});if(ticket!==seq||!valid())return;verified={input,result,can_edit:result.can_edit===true};message(verified.can_edit?"Folder access verified.":"The service account needs Editor access to this folder.",!verified.can_edit);
  }catch{if(ticket===seq&&valid())message("Folder access could not be verified. Check the URL, service account and folder sharing.",true);}finally{if(ticket===seq){busy=false;draw();}}});
  save.addEventListener("click",async()=>{if(save.disabled||!valid()||busy)return;const input=url.value.trim();if(baseline?.url&&input!==baseline.url&&!root.confirm("Change the configured folder? Existing Google Drive files will not be moved or deleted."))return;
   const ticket=seq;busy=true;message("Saving folder settings...");draw();try{
    const data=await request("feature-folder-save",{folder_url:input,expected_version:baseline?.version||0});if(ticket!==seq||!valid())return;
    baseline=data;url.value=data.url||"";verified=null;message("Folder settings saved.");
   }catch{if(ticket===seq&&valid())message("Unable to save. Refresh the settings before retrying; existing settings were not overwritten.",true);}finally{if(ticket===seq){busy=false;draw();}}});
  panel.addEventListener("google-settings-can-leave",event=>{if(!canLeave())event.preventDefault();});
  panel.addEventListener("google-settings-discard",close);
  close();return {open,close,canLeave};
 }
 root.createBasecampGoogleFeatureFolder=create;
})(window);
