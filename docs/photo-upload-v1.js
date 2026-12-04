"use strict";
// Destination lives in member-only database settings; no Google credentials or photo data in Basecamp.
window.createBasecampPhotoUpload=function({client,el,getUnit,getGeneration,canManage}){
 const upload=el("photos-upload"),settings=el("photos-upload-settings"),dialog=el("photo-upload-dialog"),input=el("photo-upload-url"),form=el("photo-upload-form"),status=el("photo-upload-status"),save=el("photo-upload-save");
 const validURL=value=>typeof value==="string"&&/^https:\/\/(?:photos\.app\.goo\.gl\/[A-Za-z0-9_-]+|goo\.gl\/photos\/[A-Za-z0-9_-]+|photos\.google\.com\/share\/[A-Za-z0-9_-]+(?:\?key=[A-Za-z0-9_-]+)?)$/.test(value)&&value.length<=2048;
 let url=null,epoch=0;
 function paint(){
  const allowed=!!getUnit();
  upload.hidden=!allowed||!url;
  if(!upload.hidden)upload.href=url;else upload.removeAttribute("href");
  settings.hidden=!allowed||!canManage();
 }
 function reset(){epoch++;url=null;input.value="";status.textContent="";save.disabled=false;if(dialog.open)dialog.close();upload.hidden=true;upload.removeAttribute("href");settings.hidden=true;}
 async function load(){
  const unit=getUnit(),gen=getGeneration(),ticket=++epoch;url=null;paint();
  if(!unit)return;
  try{
   const {data,error}=await client.rpc("get_toolbox_photo_upload_url",{p_unit_id:unit});
   if(ticket!==epoch||unit!==getUnit()||gen!==getGeneration())return;
   if(error)throw error;
   url=validURL(data)?data:null;paint();
  }catch{if(ticket===epoch&&unit===getUnit()&&gen===getGeneration()){url=null;paint();}}
 }
 settings.addEventListener("click",()=>{
  if(!getUnit()||!canManage()||dialog.open)return;
  input.value=url||"";status.textContent="";dialog.showModal();
 });
 el("photo-upload-close").addEventListener("click",()=>{if(!save.disabled)dialog.close();});
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  const unit=getUnit(),gen=getGeneration(),ticket=++epoch,value=input.value.trim();
  if(!unit||!canManage()||save.disabled||!dialog.open)return;
  if(value&&!validURL(value)){status.textContent="Enter a valid Google Photos sharing link.";return;}
  save.disabled=true;status.textContent="Saving...";
  const current=()=>ticket===epoch&&unit===getUnit()&&gen===getGeneration();
  try{
   const {error}=await client.rpc("save_toolbox_photo_upload_url",{p_unit_id:unit,p_album_url:value||null});
   if(!current())return;
   if(error)throw error;
   url=value||null;paint();dialog.close();input.value="";status.textContent="";
  }catch{if(current())status.textContent="Save could not be confirmed. Reopen Pictures & Albums and try again.";}
  finally{if(current())save.disabled=false;}
 });
 return {load,reset,paint};
};
