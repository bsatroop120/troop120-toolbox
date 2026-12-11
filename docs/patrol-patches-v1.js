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
  const defaults=Object.freeze({shape:"circle",x:0.5,y:0.5,scale:1});
  const bound=(v,min,max,fallback)=>v===null||v===""||v===undefined||!Number.isFinite(Number(v))?fallback:Math.min(max,Math.max(min,Number(v)));
  function cropSettings(row={}){
    return {shape:(row.crop_shape??row.shape)==="original"?"original":"circle",x:bound(row.crop_x??row.x,0,1,0.5),y:bound(row.crop_y??row.y,0,1,0.5),scale:bound(row.crop_scale??row.scale,1,3,1)};
  }
  function cropRect(w,h,crop){
    const c=cropSettings(crop),side=Math.min(w,h)/c.scale;
    return {x:(w-side)*c.x,y:(h-side)*c.y,side};
  }
  const sameCrop=(a,b)=>a.shape===b.shape&&a.x===b.x&&a.y===b.y&&a.scale===b.scale;
  async function loadRaster(data){
    if(!validDataUrl(data))throw Error("Invalid patch image");
    const image=new Image();
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error("Patch image could not be opened"));image.src=data;});
    if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>MAX_PIXELS)throw Error("Invalid patch dimensions");
    return image;
  }
  function renderCrop(image,crop){
    const canvas=document.createElement("canvas");canvas.width=320;canvas.height=320;
    const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image processing unavailable");
    const r=cropRect(image.naturalWidth,image.naturalHeight,crop);
    ctx.beginPath();ctx.arc(160,160,160,0,Math.PI*2);ctx.clip();
    ctx.drawImage(image,r.x,r.y,r.side,r.side,0,0,320,320);
    return canvas.toDataURL("image/png");
  }
  async function croppedData(row){
    if(!row||!validDataUrl(row.patch_data))return null;
    const crop=cropSettings(row);
    if(crop.shape==="original")return row.patch_data;
    try{return renderCrop(await loadRaster(row.patch_data),crop);}catch{return null;}
  }
  // A Pages release may briefly precede the migration. Read old records using
  // the same default crop, but never discard crop settings on a failed write.
  const cropColumns="crop_shape,crop_x,crop_y,crop_scale";
  async function readPatches(query,columns){
    const result=await query(columns+","+cropColumns);
    if(result.error?.code==="42703"||result.error?.code==="PGRST204")return query(columns);
    return result;
  }
  const requests=new WeakMap();
  function clear(container){
    if(!container)return;
    container.querySelector(":scope > .patrol-patch-image")?.remove();
    container.classList.remove("has-patrol-patch");
  }
  function display(container,data,alt=""){
    clear(container);
    if(!container||!data)return;
    // Only called with validated stored raster data or our own canvas output.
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
      const {data,error}=await readPatches(columns=>client.from("toolbox_patrol_patches").select(columns).eq("unit_id",unit).in("patrol_id",cards.map(c=>c.dataset.patrolPatchId)),"patrol_id,patch_data");
      if(!current()||!stillValid())return;
      const byId=new Map(!error&&Array.isArray(data)?data.map(p=>[p.patrol_id,p]):[]);
      await Promise.all(cards.map(async card=>{
        const source=await croppedData(byId.get(card.dataset.patrolPatchId));
        if(current()&&stillValid()&&card.parentNode===grid)display(card,source);
      }));
    }catch{/* Patch loading must never break patrol navigation. */}
  }
  async function paintCenter(client,unit,patrolId,panel,stillValid){
    const current=begin(panel);
    if(panel.dataset.patchPatrol!==patrolId){clear(panel);panel.dataset.patchPatrol=patrolId||"";}
    if(!unit||!patrolId)return;
    try{
      const {data,error}=await readPatches(columns=>client.from("toolbox_patrol_patches").select(columns).eq("unit_id",unit).eq("patrol_id",patrolId).maybeSingle(),"patch_data");
      if(!current()||!stillValid())return;
      const source=await croppedData(error?null:data);
      if(current()&&stillValid())display(panel,source,"Patrol patch");
    }catch{if(current()&&stillValid())clear(panel);}
  }
  function createEditor({client,el,getUnit,getGeneration,onState}){
    const input=el("patrol-patch-file"),preview=el("patrol-patch-preview"),remove=el("patrol-patch-remove"),status=el("patrol-patch-status");
    if(!input||!preview||!remove||!status)return null;
    const controls=el("patrol-patch-crop-controls"),round=el("patrol-patch-round"),zoom=el("patrol-patch-zoom"),zoomLabel=el("patrol-patch-zoom-value"),resetCrop=el("patrol-patch-reset-crop");
    let seq=0,original=null,draft=null,pending=false,ready=false,enabled=false,unit=null,generation=null;
    let crop={...defaults},originalCrop={...defaults},decoded=null,decodedFor=null,decodePromise=null,previewSeq=0,previewKey=null,drag=null;
    const current=t=>t===seq&&unit===getUnit()&&generation===getGeneration()&&!el("patrol-form").hidden;
    const editable=()=>enabled&&ready&&!pending&&!!draft;
    const hasDraft=()=>draft!==original||!!draft&&!sameCrop(crop,originalCrop);
    function setCrop(next){
      crop=cropSettings(next);render();
    }
    function forgetRaster(){
      decoded=null;decodedFor=null;decodePromise=null;previewKey=null;previewSeq++;drag=null;
      preview.removeAttribute("src");
    }
    async function updatePreview(){
      if(!draft){forgetRaster();return;}
      const key=JSON.stringify([draft,crop]);
      if(key===previewKey)return;
      previewKey=key;const ticket=++previewSeq,source=draft,settings={...crop};
      if(settings.shape==="original"){
        preview.src=source;return;
      }
      try{
        if(decodedFor!==source){
          decodedFor=source;decoded=null;preview.removeAttribute("src");decodePromise=loadRaster(source);
        }
        const image=decoded||await decodePromise;
        if(ticket!==previewSeq||source!==draft)return;
        decoded=image;preview.src=renderCrop(image,settings);
      }catch{
        if(ticket===previewSeq){preview.removeAttribute("src");previewKey=null;status.textContent="Patch preview unavailable. Choose another image or keep its original shape.";}
      }
    }
    function render(){
      const available=editable(),circle=crop.shape==="circle";
      input.disabled=!enabled||!ready||pending;remove.disabled=!available;remove.hidden=!draft;
      preview.hidden=!draft;preview.classList.toggle("patrol-patch-draggable",available&&circle);
      if(controls)controls.hidden=!draft;
      if(round){round.checked=circle;round.disabled=!available;}
      if(zoom){zoom.value=String(crop.scale);zoom.disabled=!available||!circle;}
      if(zoomLabel)zoomLabel.textContent=Math.round(crop.scale*100)+"%";
      if(resetCrop)resetCrop.disabled=!available||!circle;
      preview.tabIndex=available&&circle?0:-1;
      void updatePreview();
      onState?.();
    }
    function reset(){
      seq++;unit=null;generation=null;original=draft=null;pending=false;ready=false;crop={...defaults};originalCrop={...defaults};
      forgetRaster();input.value="";status.textContent="";render();
    }
    async function open(p){
      reset();unit=getUnit();generation=getGeneration();const ticket=seq;
      if(!p){ready=true;render();return;}
      pending=true;status.textContent="Loading patch…";render();
      try{
        const {data,error}=await readPatches(columns=>client.from("toolbox_patrol_patches").select(columns).eq("unit_id",unit).eq("patrol_id",p.id).maybeSingle(),"patch_data");
        if(!current(ticket))return;
        if(error)throw error;
        original=draft=validDataUrl(data?.patch_data)?data.patch_data:null;
        originalCrop=crop=cropSettings(data||{});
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
        draft=value;crop={...defaults};forgetRaster();status.textContent="Patch ready. Adjust the crop and select Save Patrol.";
      }catch(err){if(current(ticket))status.textContent=err.message||"Unable to prepare the patch.";}
      finally{if(current(ticket)){pending=false;render();}}
    });
    remove.addEventListener("click",()=>{if(!editable())return;draft=null;crop={...defaults};forgetRaster();input.value="";status.textContent="Patch will be removed when you save.";render();});
    round?.addEventListener("change",()=>{if(editable())setCrop({...crop,shape:round.checked?"circle":"original"});});
    zoom?.addEventListener("input",()=>{if(editable()&&crop.shape==="circle")setCrop({...crop,scale:Number(zoom.value)});});
    resetCrop?.addEventListener("click",()=>{if(editable()&&crop.shape==="circle")setCrop({...defaults});});
    preview.addEventListener("dragstart",e=>e.preventDefault());
    preview.addEventListener("pointerdown",e=>{
      if(!editable()||crop.shape!=="circle"||!decoded||e.button!==0)return;
      const r=preview.getBoundingClientRect(),source=cropRect(decoded.naturalWidth,decoded.naturalHeight,crop);
      if(!r.width||!r.height)return;
      drag={id:e.pointerId,px:e.clientX,py:e.clientY,x:crop.x,y:crop.y,dx:decoded.naturalWidth-source.side,dy:decoded.naturalHeight-source.side,side:source.side,w:r.width,h:r.height};
      preview.setPointerCapture?.(e.pointerId);e.preventDefault();
    });
    preview.addEventListener("pointermove",e=>{
      if(!drag||e.pointerId!==drag.id||!editable()||crop.shape!=="circle")return;
      const x=drag.dx>0?drag.x-(e.clientX-drag.px)*drag.side/(drag.w*drag.dx):drag.x;
      const y=drag.dy>0?drag.y-(e.clientY-drag.py)*drag.side/(drag.h*drag.dy):drag.y;
      setCrop({...crop,x,y});
    });
    for(const event of ["pointerup","pointercancel","lostpointercapture"])preview.addEventListener(event,e=>{if(drag?.id===e.pointerId)drag=null;});
    preview.addEventListener("keydown",e=>{
      if(!editable()||crop.shape!=="circle")return;
      const steps={ArrowLeft:[0.05,0],ArrowRight:[-0.05,0],ArrowUp:[0,0.05],ArrowDown:[0,-0.05]},step=steps[e.key];
      if(!step)return;e.preventDefault();setCrop({...crop,x:crop.x+step[0],y:crop.y+step[1]});
    });
    return {open,reset,setEnabled(value){enabled=!!value;render();},isPending:()=>pending,hasDraft,change:()=>hasDraft()?draft?{data:draft,crop:{...crop}}:{data:null}:null};
  }
  const api={MAX_DATA,validDataUrl,sourceFormat,normalize,cropSettings,cropRect,croppedData,clear,display,paintCenter,paintOverview,createEditor};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampPatrolPatches=api;
})(typeof window!=="undefined"?window:globalThis);
