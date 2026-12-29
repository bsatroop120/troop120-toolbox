"use strict";
window.createBasecampBranding=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  const authorized=()=>!!getAdminUnit()&&getAdminUnit()===getUnit()&&!el("appearance-panel").hidden;
  const nameField=el("unit-display-name"),namePreview=el("branding-name-preview");
  const validName=v=>typeof v==="string"&&v.trim().length>0&&Array.from(v.trim()).length<=60&&!/[\u0000-\u001f\u007f-\u009f]/.test(v);
  const validNameRow=r=>r&&Number.isInteger(r.version)&&r.version>=0&&validName(r.display_name)&&r.display_name===r.display_name.trim();
  const validUnitNumber=v=>typeof v==="string"&&/^[0-9]{1,4}$/.test(v)&&Number(v)>0;
  const composeUnitName=number=>validUnitNumber(number)?"Troop "+number:null;
  const splitUnitName=value=>{
    const match=typeof value==="string"&&value.match(/^(Troop) ([0-9]{1,4})$/);
    return match&&validUnitNumber(match[2])?{type:match[1],number:match[2]}:null;
  };
  // Read older stored names without exposing non-troop branding or rewriting data.
  function legacyUnitNumber(value){
    const match=typeof value==="string"&&value.match(/^(?:Pack|Troop|Crew|Ship)\s+([0-9]{1,4})(?:\s|$)/i);
    return match&&validUnitNumber(match[1])?match[1]:null;
  }
  function fillUnitFields(value){
    nameField.value=legacyUnitNumber(value)||"";
  }
  const draftName=()=>composeUnitName(nameField.value);
  let publicName="Troop 120",namePublishedVersion=-1,nameSeq=0,nameUnit=null,nameReady=false,nameLoading=false,nameBusy=false,nameSaved=null;
  const nameDirty=()=>nameReady&&(draftName()!==null?draftName()!==nameSaved?.display_name:!!splitUnitName(nameSaved?.display_name)||nameField.value!=="");
  const nameEditable=()=>authorized()&&nameReady&&!nameLoading&&!nameBusy;
  function renderNamePreview(){
    const value=nameReady&&draftName()?draftName():publicName;
    namePreview.textContent=value+" Basecamp";
  }
  function applyName(row){
    if(!validNameRow(row)||row.version<namePublishedVersion)return;
    const unitNumber=legacyUnitNumber(row.display_name)||"120";
    publicName=composeUnitName(unitNumber);namePublishedVersion=row.version;
    el("banner-unit-type").textContent="Troop";
    el("banner-unit-number").textContent=unitNumber;
    for(const target of document.querySelectorAll("[data-unit-brand-text]")){
      target.textContent=target.dataset.unitBrandText.replace(/\{(unit|number)\}/g,(_,key)=>key==="unit"?publicName:unitNumber);
    }
    document.title=publicName+" Basecamp";
    el("brand-home").setAttribute("aria-label",publicName+" Basecamp Dashboard");
    renderNamePreview();
  }
  function nameControls(){
    nameField.disabled=!nameEditable();
    el("unit-display-name-save").disabled=!nameEditable()||!nameDirty()||!draftName();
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
    nameSeq++;nameUnit=null;nameReady=false;nameLoading=false;nameBusy=false;nameSaved=null;fillUnitFields(publicName);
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
      nameSaved=row;fillUnitFields(row.display_name);nameReady=true;applyName(row);
      message("unit-display-name-status",splitUnitName(row.display_name)?"":"Previous saved name: "+row.display_name+". Confirm the troop number and save.");
    }catch{if(valid())message("unit-display-name-status","Unable to load the unit name. Reload after the database update.",true);}
    finally{if(valid()){nameLoading=false;nameControls();}}
  }
  nameField.addEventListener("input",()=>{
    nameField.value=nameField.value.replace(/[^0-9]/g,"").slice(0,4);
    nameControls();
  });
  el("unit-display-name-reload").addEventListener("click",()=>{
    if(!authorized()||nameLoading||nameBusy||nameDirty()&&!window.confirm("Discard the unsaved unit name?"))return;
    void openName(true);
  });
  el("unit-display-name-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!nameEditable()||!nameDirty()||!draftName())return;
    const unit=getUnit(),ticket=nameSeq,generation=getGeneration(),value=draftName(),version=nameSaved.version;
    const valid=()=>ticket===nameSeq&&unit===getUnit()&&generation===getGeneration()&&authorized();
    nameBusy=true;nameControls();message("unit-display-name-status","Saving unit name…");
    try{
      const {data,error}=await client.rpc("save_toolbox_unit_display_name",{p_unit_id:unit,p_expected_version:version,p_display_name:value});
      if(!valid())return;
      if(error||!validNameRow(data))throw error||Error("Invalid response");
      nameSaved=data;fillUnitFields(data.display_name);applyName(data);
      if(locationUnit===unit){welcomeFallback=data.display_name;if(locationSaved)locationSaved={...locationSaved,unit_name:data.display_name};renderWelcome();}
      message("unit-display-name-status","Unit name saved. Other members will see it when they reload.");
    }catch(err){if(valid())message("unit-display-name-status",err?.message==="Unit name changed; reload before saving"?"Another administrator changed the unit name. Reload before saving.":"Unable to save the unit name. Reload the saved name before trying again.",true);}
    finally{if(valid()){nameBusy=false;nameControls();}}
  });

  const cityField=el("unit-location-city"),stateField=el("unit-location-state");
  const states=new Set(["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"]);
  let locationUnit=null,locationSaved=null,locationSeq=0,locationLoading=false,locationBusy=false,welcomeFallback="your troop";
  function renderWelcome(){
    const raw=locationSaved?.unit_name||welcomeFallback,number=legacyUnitNumber(raw),name=number?composeUnitName(number):raw;
    for(const target of document.querySelectorAll("[data-welcome-unit-text]")){
      target.textContent=target.dataset.welcomeUnitText.replace(/\{unit\}/g,()=>name);
    }
    const suffix=el("welcome-unit-location"),hasLocation=!!(locationSaved?.city&&locationSaved?.state);
    suffix.textContent=hasLocation?" · "+locationSaved.city+", "+locationSaved.state:"";
    suffix.hidden=!hasLocation;
  }
  const locationDraft=()=>({city:cityField.value.trim(),state:stateField.value});
  const validLocation=(city,state)=>city===""&&state===""||city.length>0&&Array.from(city).length<=80&&!/[\u0000-\u001f\u007f-\u009f]/.test(city)&&states.has(state);
  const locationDirty=()=>!!locationSaved&&(locationDraft().city!==(locationSaved.city||"")||locationDraft().state!==(locationSaved.state||""));
  const locationEditable=()=>authorized()&&locationUnit===getUnit()&&!!locationSaved&&!locationLoading&&!locationBusy;
  function fillLocation(){cityField.value=locationSaved?.city||"";stateField.value=locationSaved?.state||"";}
  function locationControls(){
    cityField.disabled=stateField.disabled=!locationEditable();
    const {city,state}=locationDraft();
    el("unit-location-save").disabled=!locationEditable()||!locationDirty()||!validLocation(city,state);
  }
  function validLocationRow(row){
    return row&&validName(row.unit_name)&&Number.isInteger(row.version)&&row.version>=0&&
      ((row.city===null&&row.state===null)||(typeof row.city==="string"&&typeof row.state==="string"&&row.city!==""&&validLocation(row.city,row.state)));
  }
  function resetLocation(){
    locationSeq++;locationUnit=null;locationSaved=null;locationLoading=false;locationBusy=false;welcomeFallback="your troop";
    fillLocation();renderWelcome();locationControls();message("unit-location-status","");
  }
  async function refreshLocation(fallback){
    const unit=getUnit();if(!unit){resetLocation();return;}
    if(locationUnit!==unit){resetLocation();locationUnit=unit;}
    if(fallback&&validName(fallback))welcomeFallback=fallback;
    renderWelcome();
    if(locationLoading||locationBusy)return;
    locationLoading=true;locationControls();
    const ticket=++locationSeq,generation=getGeneration(),valid=()=>ticket===locationSeq&&unit===getUnit()&&generation===getGeneration();
    try{
      const {data,error}=await client.rpc("get_toolbox_unit_location",{p_unit_id:unit});
      if(!valid())return;
      if(error||!validLocationRow(data))throw Error("Location unavailable");
      locationSaved=data;fillLocation();renderWelcome();message("unit-location-status","");
    }catch{if(valid())message("unit-location-status","Unable to load troop location. Reopen Troop Settings to retry.",true);}
    finally{if(valid()){locationLoading=false;locationControls();}}
  }
  async function openLocation(){
    if(!authorized())return;
    if(locationUnit!==getUnit()||!locationSaved){await refreshLocation();return;}
    locationControls();
  }
  function closeLocation(){if(!locationBusy)fillLocation();locationControls();}
  cityField.addEventListener("input",locationControls);
  stateField.addEventListener("change",locationControls);
  el("unit-location-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const {city,state}=locationDraft();if(!locationEditable()||!locationDirty()||!validLocation(city,state))return;
    const unit=getUnit(),ticket=locationSeq,generation=getGeneration(),version=locationSaved.version;
    const valid=()=>ticket===locationSeq&&unit===getUnit()&&generation===getGeneration();
    locationBusy=true;locationControls();message("unit-location-status","Saving location…");
    try{
      const {data,error}=await client.rpc("save_toolbox_unit_location",{p_unit_id:unit,p_expected_version:version,p_city:city||null,p_state:state||null});
      if(!valid())return;
      if(error||!validLocationRow(data))throw Error("Location unavailable");
      locationSaved=data;fillLocation();renderWelcome();
      message("unit-location-status","Troop location saved.");
    }catch{if(valid()){message("unit-location-status","Unable to save location. Reopen Troop Settings to reload before trying again.",true);locationSaved=null;}}
    finally{if(valid()){locationBusy=false;locationControls();}}
  });
  nameControls();locationControls();
  return {refreshLocation,openLocation,closeLocation,resetLocation,refreshPublic:refreshNamePublic,open:openName,close:closeName,canLeave:next=>next==="appearance-panel"||(!nameBusy&&!locationBusy&&(!(nameDirty()||locationDirty())||window.confirm("Discard unsaved troop appearance changes?")))};
};
