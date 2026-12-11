"use strict";
// Bounded, re-encoded raster images. No arbitrary remote URLs, SVG or HTML.
(function(root){
  const MAX_DATA=98304,MAX_FILE=10*1024*1024,MAX_PIXELS=25*1000*1000;
  function validDataUrl(value){
    if(typeof value!=="string"||value.length>MAX_DATA)return false;
    const match=/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if(!match||match[2].length%4!==0||match[2].length<16)return false;
    try{
      const head=atob(match[2].slice(0,16));
      return match[1]==="png"?head.slice(0,8)==="\x89PNG\r\n\x1a\n":head.slice(0,4)==="RIFF"&&head.slice(8,12)==="WEBP";
    }catch{return false;}
  }
  function sourceFormat(bytes){
    if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return "png";
    if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "jpeg";
    if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==="RIFF"&&String.fromCharCode(...bytes.slice(8,12))==="WEBP")return "webp";
    return null;
  }
  async function normalize(file){
    if(!file||file.size<12||file.size>MAX_FILE)throw Error("Choose a PNG, JPG or WebP image under 10 MB.");
    const format=sourceFormat(new Uint8Array(await file.slice(0,12).arrayBuffer()));
    if(!format||file.type&&file.type!=="image/"+format)throw Error("Choose a valid PNG, JPG or WebP image.");
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("The selected image could not be opened."));img.src=url;});
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h||w*h>MAX_PIXELS)throw Error("Choose an image smaller than 25 megapixels.");
      const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
      if(!ctx)throw Error("Image processing is unavailable.");
      for(const max of [320,256,192,128]){
        const scale=Math.min(1,max/Math.max(w,h));
        canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
        ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
        // PNG keeps line art exact when it already fits; WebP preserves alpha
        // while shrinking larger artwork. Canvas strips source EXIF metadata.
        const png=canvas.toDataURL("image/png");
        if(validDataUrl(png))return png;
        for(const quality of [0.9,0.75,0.6]){
          const data=canvas.toDataURL("image/webp",quality);
          if(validDataUrl(data))return data;
        }
      }
      throw Error("This patch is too large after resizing. Choose a simpler image.");
    }finally{URL.revokeObjectURL(url);}
  }
  const requests=new WeakMap();
  function clear(container){
    if(!container)return;
    container.querySelector(":scope > .patrol-patch-image")?.remove();
    container.classList.remove("has-patrol-patch");
  }
  function display(container,data,alt=""){
    clear(container);
    if(!container||!validDataUrl(data))return;
    const image=document.createElement("img");image.className="patrol-patch-image";
    image.alt=alt;image.decoding="async";image.draggable=false;
    image.addEventListener("error",()=>{if(image.parentNode===container)clear(container);},{once:true});
    container.append(image);container.classList.add("has-patrol-patch");image.src=data;
  }
  function begin(target){const token={};requests.set(target,token);return ()=>requests.get(target)===token;}
  async function paintOverview(client,unit,grid,stillValid){
    const current=begin(grid),cards=[...grid.querySelectorAll("[data-patrol-patch-id]")];
    if(!unit||!cards.length)return;
    try{
      const {data,error}=await client.from("toolbox_patrol_patches").select("patrol_id,patch_data").eq("unit_id",unit).in("patrol_id",cards.map(c=>c.dataset.patrolPatchId));
      if(!current()||!stillValid())return;
      const byId=new Map(!error&&Array.isArray(data)?data.map(p=>[p.patrol_id,p.patch_data]):[]);
      for(const card of cards)if(card.parentNode===grid)display(card,byId.get(card.dataset.patrolPatchId));
    }catch{/* Patch loading must never break patrol navigation. */}
  }
  async function paintCenter(client,unit,patrolId,panel,stillValid){
    const current=begin(panel);
    if(panel.dataset.patchPatrol!==patrolId){clear(panel);panel.dataset.patchPatrol=patrolId||"";}
    if(!unit||!patrolId)return;
    try{
      const {data,error}=await client.from("toolbox_patrol_patches").select("patch_data").eq("unit_id",unit).eq("patrol_id",patrolId).maybeSingle();
      if(!current()||!stillValid())return;
      display(panel,error?null:data?.patch_data,"Patrol patch");
    }catch{if(current()&&stillValid())clear(panel);}
  }
  function createEditor({client,el,getUnit,getGeneration,onState}){
    const input=el("patrol-patch-file"),preview=el("patrol-patch-preview"),remove=el("patrol-patch-remove"),status=el("patrol-patch-status");
    if(!input||!preview||!remove||!status)return null;
    let seq=0,original=null,draft=null,pending=false,ready=false,enabled=false,unit=null,generation=null;
    const current=t=>t===seq&&unit===getUnit()&&generation===getGeneration()&&!el("patrol-form").hidden;
    function render(){
      input.disabled=!enabled||!ready||pending;remove.disabled=input.disabled||!draft;remove.hidden=!draft;
      preview.hidden=!draft;if(draft&&preview.getAttribute("src")!==draft)preview.src=draft;else if(!draft)preview.removeAttribute("src");
      onState?.();
    }
    function reset(){
      seq++;unit=null;generation=null;original=draft=null;pending=false;ready=false;input.value="";status.textContent="";render();
    }
    async function open(p){
      reset();unit=getUnit();generation=getGeneration();const ticket=seq;
      if(!p){ready=true;render();return;}
      pending=true;status.textContent="Loading patch…";render();
      try{
        const {data,error}=await client.from("toolbox_patrol_patches").select("patch_data").eq("unit_id",unit).eq("patrol_id",p.id).maybeSingle();
        if(!current(ticket))return;
        if(error)throw error;
        original=draft=validDataUrl(data?.patch_data)?data.patch_data:null;
        ready=true;status.textContent="";
      }catch{if(current(ticket))status.textContent="Patch unavailable. You can still save the patrol name.";}
      finally{if(current(ticket)){pending=false;render();}}
    }
    input.addEventListener("change",async()=>{
      const file=input.files?.[0];input.value="";
      if(!file||!enabled||!ready||pending)return;
      const ticket=seq;pending=true;status.textContent="Preparing patch…";render();
      try{
        const value=await normalize(file);if(!current(ticket))return;
        draft=value;status.textContent="Patch ready. Select Save Patrol to apply.";
      }catch(err){if(current(ticket))status.textContent=err.message||"Unable to prepare the patch.";}
      finally{if(current(ticket)){pending=false;render();}}
    });
    remove.addEventListener("click",()=>{if(!enabled||!ready||pending)return;draft=null;input.value="";status.textContent="Patch will be removed when you save.";render();});
    return {open,reset,setEnabled(value){enabled=!!value;render();},isPending:()=>pending,hasDraft:()=>draft!==original,change:()=>draft!==original?{data:draft}:null};
  }
  const api={MAX_DATA,validDataUrl,sourceFormat,normalize,clear,display,paintCenter,paintOverview,createEditor};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPatrolPatches=api;
})(typeof window!=="undefined"?window:globalThis);
