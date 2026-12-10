(function(root){
 "use strict";
 const original=root.createBasecampPlcAgendas;
 root.createBasecampPlcAgendas=function(options){
  const {client,el,getAdminUnit,getGeneration}=options,legacy=original(options);
  let seq=0,box=null,settings=null,reportBox=null;
  const n=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const b=(text,fn)=>{const x=n("button",text);x.type="button";x.addEventListener("click",fn);return x;};
  const validFolder=value=>{try{const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,150})\/?$/);return u.origin==='https://drive.google.com'&&m?m[1]:null;}catch{return null;}};
  async function rpc(name,args){const r=await client.rpc(name,args);if(r.error)throw r.error;return r.data;}
  function close(){seq++;box?.remove();reportBox?.remove();box=null;reportBox=null;settings=null;legacy.close();}
  function reset(){close();legacy.reset();}
  async function open(asAdmin=false){
   legacy.open(asAdmin);if(!asAdmin||!getAdminUnit())return;
   const unit=getAdminUnit(),generation=getGeneration(),ticket=++seq;
   box?.remove();box=n("details");box.append(n("summary","Google Drive PLC Minute Folder"));el("plc-agenda-config").after(box);
   box.append(n("p","Loading archive settings…"));
   reportBox?.remove();reportBox=n("details");reportBox.append(n("summary","PLC Report Settings"),n("p","Loading report settings…"));box.after(reportBox);
   const current=()=>ticket===seq&&unit===getAdminUnit()&&generation===getGeneration();
   void rpc("get_plc_report_settings",{p_unit_id:unit}).then(data=>{if(current())drawReports(data,unit,current);}).catch(()=>{if(current())reportBox.append(n("p","Report settings unavailable."));});
   try{settings=await rpc("get_plc_drive_settings",{p_unit_id:unit});if(ticket!==seq||unit!==getAdminUnit()||generation!==getGeneration())return;draw();}
   catch{if(ticket===seq)box.append(n("p","Archive settings are unavailable."));}
  }
  function drawReports(data,unit,current){
   const summary=n("summary","PLC Report Settings"),form=n("form"),status=n("p"),config=structuredClone(data.config);
   status.setAttribute("role","status");
   const number=(label,value)=>{const l=n("label",label+" "),input=n("input");input.type="number";input.min="0";input.max="30";input.step="1";input.required=true;input.value=String(value);l.append(input);form.append(l);return input;};
   const due=number("Default report deadline (days before PLC)",config.deadline_days),reminder=number("Show in-app reminder (days before deadline)",config.reminder_days);
   const expected=n("fieldset");expected.append(n("legend","Expected reports"));
   const checks=[];for(const position of data.positions||[]){const label=n("label"," "+position.replaceAll("-"," ")),input=n("input");input.type="checkbox";input.checked=config.expected_positions.includes(position);label.prepend(input);expected.append(label,n("br"));checks.push([position,input]);}form.append(expected);
   const templates={};
   for(const [key,title] of [["troop","SPL & ASPL"],["patrol","Patrol Leader"],["equipment","Quartermaster"],["general","Other positions"]]){
    const group=n("fieldset");group.append(n("legend",title+" questions"));templates[key]=[];
    for(const [index,value] of config.templates[key].entries()){const label=n("label","Question "+(index+1)+" "),input=n("input");input.type="text";input.required=true;input.maxLength=160;input.value=value;label.append(input);group.append(label,n("br"));templates[key].push(input);}form.append(group);
   }
   const save=b("Save Report Settings",async()=>{
    if(!current()||!form.reportValidity())return;
    save.disabled=true;status.textContent="Saving…";
    const next={deadline_days:Number(due.value),reminder_days:Number(reminder.value),expected_positions:checks.filter(x=>x[1].checked).map(x=>x[0]),templates:Object.fromEntries(Object.entries(templates).map(([key,fields])=>[key,fields.map(input=>input.value.trim())]))};
    try{const fresh=await rpc("save_plc_report_settings",{p_unit_id:unit,p_expected_version:data.version,p_config:next});if(current()){drawReports(fresh,unit,current);reportBox.append(n("p","Report settings saved."));}}
    catch{if(current())status.textContent="Report settings could not be saved. Reload and try again.";}
    finally{save.disabled=false;}
   });form.addEventListener("submit",event=>event.preventDefault());form.append(save,status);
   const meetings=n("div");meetings.append(n("h3","Upcoming PLC deadlines"));
   for(const meeting of data.meetings||[]){
    const line=n("div"),label=n("label",meeting.meeting_date+" deadline "),date=n("input");date.type="date";date.max=meeting.meeting_date;date.value=meeting.due_on;label.append(date);
    const apply=b("Update Deadline",async()=>{if(!current()||!date.value)return;apply.disabled=true;try{const fresh=await rpc("save_plc_report_deadline",{p_unit_id:unit,p_minutes_id:meeting.id,p_expected_version:meeting.version,p_due_on:date.value});if(current())drawReports(fresh,unit,current);}catch{if(current())status.textContent="Deadline could not be changed. Reload and try again.";}finally{apply.disabled=false;}});line.append(label,apply);meetings.append(line);
   }
   if(!data.meetings?.length)meetings.append(n("p","No upcoming open PLC minutes have been created."));
   reportBox.replaceChildren(summary,n("p","Settings apply to newly created meetings. Existing reports retain their original questions. Reminders are shown inside the app; this does not enable email or push delivery."),form,meetings);reportBox.open=true;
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
