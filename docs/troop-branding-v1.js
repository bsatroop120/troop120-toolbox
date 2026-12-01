"use strict";
window.createBasecampBranding=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  const fallback="./troop-logo-v1.png",prefix="data:image/png;base64,";
  const validPng=v=>typeof v==="string"&&v.length>=48&&v.length<=400000&&v.length%4===0&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(v);
  const validRow=r=>r&&Number.isInteger(r.version)&&r.version>=0&&(r.logo_png===null||validPng(r.logo_png));
  const src=v=>validPng(v)?prefix+v:fallback;
  let seq=0,loadedUnit=null,ready=false,loading=false,reading=false,busy=false,saved=null,draft=null,publishedVersion=-1;
  const images=[...document.querySelectorAll(".unit-brand-logo,.welcome-troop-logo")];
  const preview=el("branding-preview");
  for(const img of [...images,preview])img.addEventListener("error",()=>{if(img.getAttribute("src")!==fallback)img.src=fallback;});
  const authorized=()=>!!getAdminUnit()&&getAdminUnit()===getUnit()&&!el("appearance-panel").hidden;
  const editable=()=>authorized()&&ready&&!loading&&!reading&&!busy;
  const dirty=()=>ready&&draft!==saved?.logo_png;
  function apply(row){
    if(!validRow(row)||row.version<publishedVersion)return;
    publishedVersion=row.version;
    for(const img of images)img.src=src(row.logo_png);
  }
  function controls(){
    el("branding-file").disabled=!editable();
    el("branding-save").disabled=!editable()||!dirty();
    el("branding-default").disabled=!editable()||draft===null;
    el("branding-reload").disabled=!authorized()||loading||reading||busy;
    preview.src=src(draft);
    el("branding-state").textContent=loading?"Loading saved logo…":reading?"Preparing image…":!ready?"Default image preview":dirty()?(draft===null?"Default logo selected — not saved":"New logo selected — not saved"):draft===null?"Original troop logo":"Custom troop logo";
  }
  async function read(){
    const {data,error}=await client.rpc("get_toolbox_troop_logo");
    if(error||!validRow(data))throw Error("Logo unavailable");
    return data;
  }
  async function refreshPublic(){try{apply(await read());}catch{/* Existing bundled logo remains visible. */}}
  function close(){
    seq++;loadedUnit=null;ready=false;loading=false;reading=false;busy=false;saved=null;draft=null;
    el("branding-file").value="";message("branding-status","");controls();
  }
  function canLeave(next){
    if(next==="appearance-panel")return true;
    if(busy)return false;
    return !dirty()||window.confirm("Discard the unsaved troop logo?");
  }
  async function open(force=false){
    if(!authorized())return;
    const unit=getUnit();
    if(!force&&loadedUnit===unit&&(ready||loading))return;
    close();loadedUnit=unit;loading=true;controls();
    const ticket=seq,generation=getGeneration(),valid=()=>ticket===seq&&generation===getGeneration()&&unit===getUnit()&&authorized();
    try{
      const row=await read();
      if(!valid())return;
      saved=row;draft=row.logo_png;ready=true;apply(row);
      message("branding-status","");
    }catch{if(valid())message("branding-status","Unable to load troop logo settings. The original logo remains available. Reload after the database update.",true);}
    finally{if(valid()){loading=false;controls();}}
  }
  async function convert(file){
    if(!file||!file.size||file.size>10000000||!(["image/png","image/jpeg","image/webp"].includes(file.type)||(!file.type&&/\.(png|jpe?g|webp)$/i.test(file.name))))throw Error("Choose a PNG, JPG or WebP image smaller than 10 MB.");
    const objectURL=URL.createObjectURL(file);
    try{
      const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("Unable to read the image."));img.src=objectURL;});
      if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>40000000)throw Error("Choose a smaller image.");
      const scale=Math.min(1,256/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image conversion is unavailable.");
      // Preserve transparency, normalize the image and strip original file metadata.
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const png=canvas.toDataURL("image/png").split(",")[1];
      if(!validPng(png))throw Error("Image is too large after conversion. Try a simpler logo.");
      return png;
    }finally{URL.revokeObjectURL(objectURL);}
  }
  el("branding-file").addEventListener("change",async()=>{
    const file=el("branding-file").files?.[0];if(!file||!editable())return;
    const ticket=seq,unit=getUnit(),generation=getGeneration(),valid=()=>ticket===seq&&unit===getUnit()&&generation===getGeneration()&&authorized();
    reading=true;controls();
    try{
      const png=await convert(file);if(!valid())return;
      draft=png;message("branding-status","Preview the new logo, then select Save Logo to publish it.");
    }catch(err){if(valid())message("branding-status",err instanceof Error?err.message:"Unable to prepare the logo.",true);}
    finally{if(valid()){reading=false;el("branding-file").value="";controls();}}
  });
  el("branding-default").addEventListener("click",()=>{if(!editable())return;draft=null;controls();message("branding-status",dirty()?"Original logo selected. Save Logo to restore it.":"No unsaved logo changes.");});
  el("branding-reload").addEventListener("click",()=>{if(!authorized()||loading||busy||reading||dirty()&&!window.confirm("Discard the unsaved troop logo?"))return;void open(true);});
  el("branding-form").addEventListener("submit",async event=>{
    event.preventDefault();if(!editable()||!dirty())return;
    if(!window.confirm(draft===null?"Restore the original troop logo for everyone?":"Publish this logo for everyone, including visitors to the sign-in page? Only use an approved public troop logo."))return;
    const unit=getUnit(),ticket=seq,generation=getGeneration(),value=draft,version=saved.version;
    const valid=()=>ticket===seq&&unit===getUnit()&&generation===getGeneration()&&authorized();
    busy=true;controls();message("branding-status","Saving troop logo…");
    try{
      const {data,error}=await client.rpc("save_toolbox_troop_logo",{p_unit_id:unit,p_expected_version:version,p_logo_png:value});
      if(!valid())return;
      if(error||!validRow(data))throw Error();
      saved=data;draft=data.logo_png;apply(data);
      message("branding-status","Troop logo saved. Other users will see it when they reload.");
    }catch{if(valid())message("branding-status","Save could not be confirmed. Reload the saved logo before trying again.",true);}
    finally{if(valid()){busy=false;controls();}}
  });
  controls();
  return {refreshPublic,open,close,canLeave};
};
