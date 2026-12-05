"use strict";
window.createBasecampBranding=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  const authorized=()=>!!getAdminUnit()&&getAdminUnit()===getUnit()&&!el("appearance-panel").hidden;
  const nameField=el("unit-display-name"),namePreview=el("branding-name-preview");
  const validName=v=>typeof v==="string"&&v.trim().length>0&&Array.from(v.trim()).length<=60&&!/[\u0000-\u001f\u007f-\u009f]/.test(v);
  const validNameRow=r=>r&&Number.isInteger(r.version)&&r.version>=0&&validName(r.display_name)&&r.display_name===r.display_name.trim();
  let publicName="Troop 120",namePublishedVersion=-1,nameSeq=0,nameUnit=null,nameReady=false,nameLoading=false,nameBusy=false,nameSaved=null;
  const nameDirty=()=>nameReady&&nameField.value.trim()!==nameSaved?.display_name;
  const nameEditable=()=>authorized()&&nameReady&&!nameLoading&&!nameBusy;
  function renderNamePreview(){
    const value=nameReady&&validName(nameField.value)?nameField.value.trim():publicName;
    namePreview.textContent=value+" Basecamp";
  }
  function applyName(row){
    if(!validNameRow(row)||row.version<namePublishedVersion)return;
    publicName=row.display_name;namePublishedVersion=row.version;
    const parts=publicName.match(/^(.*?)[\s]+(\d+)$/);
    el("banner-unit-type").textContent=parts?parts[1]:publicName;
    el("banner-unit-number").textContent=parts?parts[2]:"";
    for(const target of document.querySelectorAll("[data-unit-brand-text]")){
      target.textContent=target.dataset.unitBrandText.replace("{unit}",()=>publicName);
    }
    document.title=publicName+" Basecamp";
    el("brand-home").setAttribute("aria-label",publicName+" Basecamp Dashboard");
    for(const img of document.querySelectorAll(".welcome-troop-logo"))img.alt=publicName+" emblem";
    renderNamePreview();
  }
  function nameControls(){
    nameField.disabled=!nameEditable();
    el("unit-display-name-save").disabled=!nameEditable()||!nameDirty()||!validName(nameField.value);
    el("unit-display-name-reload").disabled=!authorized()||nameLoading||nameBusy;
    renderNamePreview();
  }
  async function readName(){
    const {data,error}=await client.rpc("get_toolbox_unit_display_name");
    if(error||!validNameRow(data))throw Error("Unit name unavailable");
    return data;
  }
  async function refreshNamePublic(){try{applyName(await readName());}catch{/* Default public name remains. */}}
  function closeName(){
    nameSeq++;nameUnit=null;nameReady=false;nameLoading=false;nameBusy=false;nameSaved=null;nameField.value=publicName;
    message("unit-display-name-status","");nameControls();
  }
  async function openName(force=false){
    if(!authorized())return;
    const unit=getUnit();
    if(!force&&nameUnit===unit&&(nameReady||nameLoading))return;
    closeName();nameUnit=unit;nameLoading=true;nameControls();
    const ticket=nameSeq,generation=getGeneration(),valid=()=>ticket===nameSeq&&generation===getGeneration()&&unit===getUnit()&&authorized();
    try{
      const row=await readName();if(!valid())return;
      nameSaved=row;nameField.value=row.display_name;nameReady=true;applyName(row);
      message("unit-display-name-status","");
    }catch{if(valid())message("unit-display-name-status","Unable to load the unit name. Reload after the database update.",true);}
    finally{if(valid()){nameLoading=false;nameControls();}}
  }
  nameField.addEventListener("input",nameControls);
  el("unit-display-name-reload").addEventListener("click",()=>{
    if(!authorized()||nameLoading||nameBusy||nameDirty()&&!window.confirm("Discard the unsaved unit name?"))return;
    void openName(true);
  });
  el("unit-display-name-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!nameEditable()||!nameDirty()||!validName(nameField.value))return;
    const unit=getUnit(),ticket=nameSeq,generation=getGeneration(),value=nameField.value.trim(),version=nameSaved.version;
    const valid=()=>ticket===nameSeq&&unit===getUnit()&&generation===getGeneration()&&authorized();
    nameBusy=true;nameControls();message("unit-display-name-status","Saving unit name…");
    try{
      const {data,error}=await client.rpc("save_toolbox_unit_display_name",{p_unit_id:unit,p_expected_version:version,p_display_name:value});
      if(!valid())return;
      if(error||!validNameRow(data))throw error||Error("Invalid response");
      nameSaved=data;nameField.value=data.display_name;applyName(data);
      message("unit-display-name-status","Unit name saved. Other members will see it when they reload.");
    }catch(err){if(valid())message("unit-display-name-status",err?.message==="Unit name changed; reload before saving"?"Another administrator changed the unit name. Reload before saving.":"Unable to save the unit name. Reload the saved name before trying again.",true);}
    finally{if(valid()){nameBusy=false;nameControls();}}
  });
  nameControls();
  return {refreshPublic:refreshNamePublic,open:openName,close:closeName,canLeave:next=>next==="appearance-panel"||(!nameBusy&&(!nameDirty()||window.confirm("Discard unsaved troop appearance changes?")))};
};

