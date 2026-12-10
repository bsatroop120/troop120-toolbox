(function(root){
 "use strict";
 const original=root.createBasecampPlcAgendas;
 root.createBasecampPlcAgendas=function(options){
  const {client,el,getAdminUnit,getGeneration}=options,legacy=original(options);
  let seq=0,box=null,settings=null;
  const n=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const b=(text,fn)=>{const x=n("button",text);x.type="button";x.addEventListener("click",fn);return x;};
  const validFolder=value=>{try{const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,150})\/?$/);return u.origin==='https://drive.google.com'&&m?m[1]:null;}catch{return null;}};
  async function rpc(name,args){const r=await client.rpc(name,args);if(r.error)throw r.error;return r.data;}
  function close(){seq++;box?.remove();box=null;settings=null;legacy.close();}
  function reset(){close();legacy.reset();}
  async function open(asAdmin=false){
   legacy.open(asAdmin);if(!asAdmin||!getAdminUnit())return;
   const unit=getAdminUnit(),generation=getGeneration(),ticket=++seq;
   box?.remove();box=n("details");box.append(n("summary","Google Drive PLC Minute Folder"));el("plc-agenda-config").after(box);
   box.append(n("p","Loading archive settings…"));
   try{settings=await rpc("get_plc_drive_settings",{p_unit_id:unit});if(ticket!==seq||unit!==getAdminUnit()||generation!==getGeneration())return;draw();}
   catch{if(ticket===seq)box.append(n("p","Archive settings are unavailable."));}
  }
  function draw(){
   const summary=n("summary","Google Drive PLC Minute Folder"),form=n("form"),label=n("label","Folder URL"),url=n("input"),enabledLabel=n("label"," Enable PDF archive"),enabled=n("input"),status=n("p");
   url.type="url";url.value=settings.folder_id?"https://drive.google.com/drive/folders/"+settings.folder_id:"";url.required=true;label.append(url);
   enabled.type="checkbox";enabled.checked=settings.enabled;enabledLabel.prepend(enabled);
   status.setAttribute("role","status");status.textContent=settings.last_success?"Last successful archive: "+new Date(settings.last_success).toLocaleString():"No successful archive recorded.";
   const save=b("Save",()=>void persist(false)),rotate=b("Generate Connection Key",()=>void persist(true));
   const check=b("Check Connection",()=>{status.textContent=settings.heartbeat?"Last worker contact: "+new Date(settings.heartbeat).toLocaleString()+". Last success: "+(settings.last_success?new Date(settings.last_success).toLocaleString():"none")+".":"No worker contact recorded.";});
   async function persist(rotateKey){
    const folder=validFolder(url.value.trim());if(!folder){status.textContent="Enter a valid Google Drive folder URL.";return;}
    save.disabled=rotate.disabled=true;status.textContent="Saving…";
    try{
     const result=await rpc("save_plc_drive_settings",{p_unit_id:getAdminUnit(),p_expected_version:settings.version,p_folder_id:folder,p_enabled:enabled.checked,p_rotate:rotateKey});
     settings=result;draw();
     if(result.connection_key){const key=n("p","Copy this one-time connection key into the private Apps Script properties: ");const code=n("code",result.connection_key);key.append(code);box.append(key);}
    }catch{status.textContent="Settings could not be saved. Refresh and try again.";}
    finally{save.disabled=rotate.disabled=false;}
   }
   form.addEventListener("submit",event=>event.preventDefault());form.append(label,enabledLabel,save,rotate,check);
   const errors=n("div");
   void rpc("list_plc_archive_errors",{p_unit_id:getAdminUnit()}).then(jobs=>{
    if(!box?.isConnected)return;
    for(const job of jobs){const line=n("p",`${job.meeting_date} · ${job.kind} archive failed `);line.append(b("Retry",async()=>{
     try{await rpc("retry_plc_archive_job",{p_unit_id:getAdminUnit(),p_id:job.id});line.textContent="Retry queued.";}catch{line.textContent="Retry could not be queued.";}
    }));errors.append(line);}
   }).catch(()=>{errors.textContent="Archive errors could not be loaded.";});
   box.replaceChildren(summary,form,status,n("p","The archive worker requires a troop-owned folder with only approved individual sharing. Configure approved accounts in the private Apps Script properties."),errors);box.open=true;
  }
  return {open,close,reset};
 };
})(window);
