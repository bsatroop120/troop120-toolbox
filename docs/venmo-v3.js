"use strict";
window.createBasecampVenmo=function({client,el,message,getUnit,getAdminUnit,getGeneration}){
  let seq=0,uploadSeq=0,admin=false,ready=false,busy=false,reading=false,row=null,qr=null,qrName="";
  const visible=()=>!el("venmo-panel").hidden;
  const canEdit=()=>admin&&!!getAdminUnit()&&getAdminUnit()===getUnit()&&visible();
  const username=value=>{
    const clean=String(value??"").trim().replace(/^@/,"");
    return /^[A-Za-z0-9_-]{1,50}$/.test(clean)?clean:null;
  };
  const payLink=name=>"https://venmo.com/u/"+encodeURIComponent(name);
  const validQr=value=>typeof value==="string"&&value.length<=1400000&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value);
  function showImage(id,value){
    const img=el(id);img.hidden=!validQr(value);
    if(img.hidden)img.removeAttribute("src");else img.src="data:image/png;base64,"+value;
  }
  function controls(){
    const disabled=!canEdit()||!ready||busy||reading;
    for(const id of ["venmo-admin-username","venmo-admin-qr","venmo-admin-instructions","venmo-remove-qr"])el(id).disabled=disabled;
    const name=username(el("venmo-admin-username").value);
    el("venmo-admin-link").textContent=name?payLink(name):"";
    el("venmo-save").disabled=disabled||!name;
    el("venmo-refresh").disabled=busy||reading;
    el("venmo-remove-qr").hidden=!qr;
    showImage("venmo-admin-preview",qr);
    el("venmo-qr-state").textContent=reading?"Reading QR image…":qrName?qrName+" — attached, not yet saved":qr?"QR image attached and saved.":row?.qr_png?"QR image removed — save to publish the change.":"No QR image attached.";
  }
  function close(){
    seq++;uploadSeq++;admin=false;ready=false;busy=false;reading=false;row=null;qr=null;qrName="";
    el("venmo-member-view").hidden=true;el("venmo-admin-form").hidden=true;
    el("venmo-admin-username").value="";el("venmo-admin-qr").value="";el("venmo-admin-instructions").value="";
    el("venmo-username").textContent="";el("venmo-pay").removeAttribute("href");
    el("venmo-instructions").textContent="";el("venmo-instructions-wrap").hidden=true;
    el("venmo-qr-wrap").hidden=true;showImage("venmo-qr",null);
    message("venmo-status","");message("venmo-copy-status","");controls();
  }
  function render(){
    if(canEdit()){
      el("venmo-admin-form").hidden=false;
      el("venmo-admin-username").value=row?.username?"@"+row.username:"";
      el("venmo-admin-instructions").value=row?.instructions??"";
      qr=validQr(row?.qr_png)?row.qr_png:null;qrName="";
      controls();
      return;
    }
    const name=username(row?.username);
    if(!name){message("venmo-status","Venmo payment information has not been set up yet.");return;}
    el("venmo-username").textContent="@"+name;
    el("venmo-pay").href=payLink(name);
    el("venmo-qr-wrap").hidden=!validQr(row?.qr_png);
    showImage("venmo-qr",row?.qr_png);
    el("venmo-instructions").textContent=row?.instructions??"";
    el("venmo-instructions-wrap").hidden=!row?.instructions?.trim();
    el("venmo-member-view").hidden=false;
  }
  async function open(adminMode=false){
    close();const unit=getUnit(),generation=getGeneration(),ticket=seq;
    admin=adminMode&&!!unit&&getAdminUnit()===unit;
    const valid=()=>seq===ticket&&generation===getGeneration()&&unit===getUnit()&&visible();
    if(!unit||!valid())return;
    message("venmo-status","Loading Venmo payment information…");
    try{
      const {data,error}=await client.from("toolbox_venmo_settings").select("username,instructions,qr_png,version").eq("unit_id",unit).maybeSingle();
      if(!valid())return;if(error)throw Error();
      row=data;ready=true;message("venmo-status","");render();
    }catch{if(valid())message("venmo-status","Unable to load Venmo settings. Check deployment or try Refresh.",true);}
    finally{if(valid())controls();}
  }
  async function convertImage(file){
    if(!(["image/png","image/jpeg","image/webp"].includes(file.type)||(!file.type&&/\.(png|jpe?g|webp)$/i.test(file.name)))||file.size>10000000)throw Error("Choose a PNG, JPG, or WebP image smaller than 10 MB.");
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error("Unable to read the image."));image.src=url;});
      if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40000000)throw Error("Choose a smaller image.");
      const canvas=document.createElement("canvas"),ratio=Math.min(1,1000/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
      const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image conversion is unavailable.");
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      let png=canvas.toDataURL("image/png").split(",")[1];
      if(!validQr(png))throw Error("The converted image is too large. Crop to the QR code and try again.");
      return png;
    }finally{URL.revokeObjectURL(url);}
  }
  el("venmo-refresh").addEventListener("click",()=>{if(busy||reading)return;if(canEdit()&&ready&&!window.confirm("Reload saved Venmo settings? Unsaved changes will be discarded."))return;void open(admin);});
  el("venmo-admin-username").addEventListener("input",controls);
  el("venmo-admin-qr").addEventListener("change",async()=>{
    const file=el("venmo-admin-qr").files?.[0];
    if(!file||!canEdit()||busy||!ready)return;
    const ticket=seq,upload=++uploadSeq,generation=getGeneration(),unit=getUnit();
    const valid=()=>ticket===seq&&upload===uploadSeq&&generation===getGeneration()&&unit===getUnit()&&canEdit();
    reading=true;controls();
    try{const png=await convertImage(file);if(valid()){qr=png;qrName=file.name;message("venmo-status","QR image attached. Verify the preview and save Venmo Settings to publish it.");}}
    catch(error){if(valid())message("venmo-status",error instanceof Error?error.message:"Unable to read the image.",true);}
    finally{if(valid()){reading=false;el("venmo-admin-qr").value="";controls();}}
  });
  el("venmo-remove-qr").addEventListener("click",()=>{if(!canEdit()||!ready||busy||reading)return;qr=null;qrName="";el("venmo-admin-qr").value="";controls();});
  el("venmo-copy").addEventListener("click",async()=>{
    const name=username(row?.username);if(!name||!visible()||el("venmo-member-view").hidden)return;
    const ticket=seq;
    try{await navigator.clipboard.writeText("@"+name);if(ticket===seq)message("venmo-copy-status","Venmo username copied.");}
    catch{if(ticket===seq)message("venmo-copy-status","Select and copy the username manually.",true);}
  });
  el("venmo-admin-form").addEventListener("submit",async event=>{
    event.preventDefault();
    if(!canEdit()||!ready||busy||reading)return;
    const name=username(el("venmo-admin-username").value),instructions=el("venmo-admin-instructions").value.trim();
    if(!name){message("venmo-status","Enter a valid Venmo username.",true);return;}
    if(!window.confirm("Publish these payment settings to authorized troop members? Verify the username and QR code identify the troop's Venmo account."))return;
    const unit=getUnit(),generation=getGeneration(),ticket=seq;
    const valid=()=>ticket===seq&&generation===getGeneration()&&unit===getUnit()&&canEdit();
    busy=true;controls();message("venmo-status","Saving Venmo settings…");
    try{
      const {data,error}=await client.rpc("save_toolbox_venmo_settings",{p_unit_id:unit,p_expected_version:row?.version??0,p_username:name,p_instructions:instructions,p_qr_png:qr});
      if(!valid())return;if(error||!data?.version)throw Error();
      row=data;render();message("venmo-status","Venmo settings saved.");
    }catch{if(valid())message("venmo-status","Unable to save Venmo settings. Verify deployment or refresh if another administrator changed them.",true);}
    finally{if(valid()){busy=false;controls();}}
  });
  return {open,close};
};
