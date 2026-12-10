(function(root){
 "use strict";
 const original=root.createBasecampPlcAgendas;
 root.createBasecampPlcAgendas=function(options){
  const {client,el,getUnit,getAdminUnit,getGeneration}=options,legacy=original(options);
  let seq=0,box=null,reportBox=null,cleanupBox=null,heading=null;
  const n=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x;};
  const b=(text,fn,secondary=false)=>{const x=n("button",text,secondary?"secondary":undefined);x.type="button";x.addEventListener("click",fn);return x;};
  const field=(label,input)=>{const l=n("label",undefined,"plc-settings-field");l.append(n("span",label),input);return l;};
  const checkbox=(label,checked)=>{const l=n("label",undefined,"plc-settings-check"),input=n("input");input.type="checkbox";input.checked=checked;l.append(input,n("span",label));return [l,input];};
  const titleCase=value=>value.replaceAll("-"," ").replace(/\b\w/g,x=>x.toUpperCase());
  const validFolder=value=>{try{const u=new URL(value),m=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,150})\/?$/);return u.origin==="https://drive.google.com"&&!u.username&&!u.password&&m?m[1]:null;}catch{return null;}};
  async function rpc(name,args){const r=await client.rpc(name,args);if(r.error)throw r.error;return r.data;}
  function close(){
   seq++;box?.remove();reportBox?.remove();cleanupBox?.remove();heading?.remove();box=null;reportBox=null;cleanupBox=null;heading=null;
   el("leadership-plc-content").classList.remove("plc-settings-mode");
   legacy.close();
  }
  function reset(){close();legacy.reset();}
  async function open(asAdmin=false){
   close();
   const unit=getAdminUnit();
   if(!asAdmin||!unit||unit!==getUnit()){legacy.open(false);return;}
   const generation=getGeneration(),ticket=++seq;
   const section=el("leadership-plc-content"),source=el("plc-agenda-config");
   section.classList.add("plc-settings-mode");
   heading=n("header",undefined,"plc-settings-heading");
   heading.append(n("h2","PLC Settings"),n("p","Manage agenda sources, minutes archiving and leadership reports.","small"));
   source.before(heading);
   box=n("details",undefined,"plc-settings-card plc-settings-archive");box.open=true;
   box.append(n("summary","Google Drive PLC Minute Folder"),n("p","Loading archive settings…","small"));source.after(box);
   reportBox=n("details",undefined,"plc-settings-card plc-settings-reports");reportBox.open=true;
   reportBox.append(n("summary","PLC Report Settings"),n("p","Loading report settings…","small"));box.after(reportBox);
   cleanupBox=n("details",undefined,"plc-settings-card plc-settings-cleanup");reportBox.after(cleanupBox);
   legacy.open(true,true);
   const current=()=>ticket===seq&&unit===getAdminUnit()&&unit===getUnit()&&generation===getGeneration()&&box?.isConnected;
   drawCleanup(unit,current);
   void rpc("get_plc_report_settings",{p_unit_id:unit}).then(data=>{if(current())drawReports(data,unit,current);}).catch(()=>{if(current())reportBox.replaceChildren(n("summary","PLC Report Settings"),n("p","Report settings unavailable.","small"));});
   try{const settings=await rpc("get_plc_drive_settings",{p_unit_id:unit});if(current())draw(settings,unit,current);}
   catch{if(current())box.replaceChildren(n("summary","Google Drive PLC Minute Folder"),n("p","Archive settings are unavailable.","small"));}
  }
  function drawCleanup(unit,current){
   const card=cleanupBox,summary=n("summary","Delete PLC Minutes"),intro=n("p","For cleanup after testing. Deletes one structured minutes record and its linked reports, revisions and archive jobs. Original agendas, attendance and Google Drive PDFs are not deleted. This cannot be undone.","small"),status=n("p","","small status"),list=n("div"),actions=n("div",undefined,"plc-settings-actions");
   status.setAttribute("role","status");
   let offset=0,loading=false,loaded=false;
   const refresh=b("Refresh Minutes",()=>void load(offset),true),prev=b("Previous",()=>void load(Math.max(0,offset-50)),true),next=b("Next",()=>void load(offset+50),true);
   prev.hidden=next.hidden=true;actions.append(refresh,prev,next);card.append(summary,intro,actions,status,list);
   const valid=()=>current()&&card.isConnected;
   function disable(on){loading=on;for(const x of card.querySelectorAll("button"))x.disabled=on||x.dataset.archiveBusy==="true";}
   async function load(page=0,notice=""){
    if(!valid()||loading)return;disable(true);status.textContent="Loading PLC minutes…";
    try{
     const rows=await rpc("list_admin_plc_minutes",{p_unit_id:unit,p_offset:page});if(!valid())return;
     if(!Array.isArray(rows))throw Error("Invalid list");
     offset=page;loaded=true;list.replaceChildren();prev.hidden=offset===0;next.hidden=rows.length<=50;
     if(!rows.length)list.append(n("p","No PLC minutes on this page.","small"));
     for(const row of rows.slice(0,50)){
      const line=n("div",undefined,"plc-settings-deadlines"),label=n("p",row.meeting_date+" · "+titleCase(row.status)+" · "+row.report_count+" linked report(s)","small");
      line.append(label,n("p","Created "+new Date(row.created_at).toLocaleString(),"small"));
      if(row.archive_count){
       line.append(n("p","Check the PLC archive folder for test PDFs before deleting. Existing Google Drive files are not removed here.","small"));
       for(const id of row.archive_files||[])if(typeof id==="string"&&/^[A-Za-z0-9_-]{10,150}$/.test(id)){const link=n("a","Open archived PDF");link.href="https://drive.google.com/file/d/"+id+"/view";link.target="_blank";link.rel="noopener noreferrer";const p=n("p",undefined,"small");p.append(link);line.append(p);}
      }
      const remove=b("Delete Minutes",async()=>{
       if(!valid()||loading||row.archive_busy)return;
       const confirmation="DELETE "+row.meeting_date;
       const entered=window.prompt("Permanently delete PLC minutes dated "+row.meeting_date+" ("+row.status+") and "+row.report_count+" linked report(s)? This cannot be undone. "+(row.archive_count?"Confirm you checked the Google Drive archive for any test PDFs. They must be removed separately. ":"")+"Type "+confirmation+" to confirm.");
       if(entered!==confirmation)return;
       disable(true);status.textContent="Deleting minutes…";
       try{
        if(await rpc("delete_admin_plc_minutes",{p_unit_id:unit,p_id:row.id,p_expected_version:row.version,p_confirmation:entered,p_archive_ack:row.archive_count>0})!==true)throw Error("Deletion not confirmed");
        if(!valid())return;
        loading=false;await load(offset,"PLC minutes deleted.");
        if(valid())void rpc("get_plc_report_settings",{p_unit_id:unit}).then(data=>{if(valid())drawReports(data,unit,current);}).catch(()=>{});
       }catch(error){if(valid()){status.textContent="Minutes could not be deleted. Refresh the list and check for changes or an active archive job.";}}
       finally{if(valid())disable(false);}
      },true);
      remove.setAttribute("aria-label","Delete PLC minutes "+row.meeting_date+" "+row.status);
      if(row.archive_busy){remove.dataset.archiveBusy="true";line.append(n("p","An archive job is claimed. Resolve the job before deleting this meeting.","small"));}
      line.append(remove);list.append(line);
     }
     status.textContent=notice;
    }catch{if(valid())status.textContent="Minutes list unavailable. The database update may not be installed. Refresh to try again.";}
    finally{if(valid())disable(false);}
   }
   card.addEventListener("toggle",()=>{if(card.open&&!loaded&&!loading)void load();});
  }
  function drawReports(data,unit,current){
   const summary=n("summary","PLC Report Settings"),form=n("form"),status=n("p",undefined,"small status"),config=structuredClone(data.config);
   status.setAttribute("role","status");
   const timing=n("div",undefined,"plc-settings-timing");
   const number=(label,value)=>{const input=n("input");input.type="number";input.min="0";input.max="30";input.step="1";input.required=true;input.value=String(value);timing.append(field(label,input));return input;};
   const due=number("Default report deadline (days before PLC)",config.deadline_days),reminder=number("Show in-app reminder (days before deadline)",config.reminder_days);
   form.append(timing);
   const expected=n("fieldset",undefined,"plc-settings-expected");expected.append(n("legend","Expected reports"));
   const checkGrid=n("div",undefined,"plc-settings-check-grid"),checks=[];
   for(const position of data.positions||[]){const [label,input]=checkbox(titleCase(position),config.expected_positions.includes(position));checkGrid.append(label);checks.push([position,input]);}
   expected.append(checkGrid);form.append(expected);
   const templates={},questions=n("div",undefined,"plc-settings-questions");
   questions.append(n("h3","Report questions"),n("p","Expand a role to edit its questions.","small"));
   const groups=n("div",undefined,"plc-settings-question-grid");
   for(const [key,title] of [["troop","SPL & ASPL"],["patrol","Patrol Leader"],["equipment","Quartermaster"],["general","Other positions"]]){
    const group=n("details",undefined,"plc-settings-template");group.append(n("summary",title));templates[key]=[];
    for(const [index,value] of config.templates[key].entries()){const input=n("input");input.type="text";input.required=true;input.maxLength=160;input.value=value;group.append(field("Question "+(index+1),input));templates[key].push(input);}
    groups.append(group);
   }
   questions.append(groups);form.append(questions);
   const save=b("Save Report Settings",async()=>{
    if(!current())return;
    for(const fields of Object.values(templates))for(const input of fields)if(!input.checkValidity())input.closest("details").open=true;
    if(!form.reportValidity())return;
    save.disabled=true;status.textContent="Saving…";
    const next={deadline_days:Number(due.value),reminder_days:Number(reminder.value),expected_positions:checks.filter(x=>x[1].checked).map(x=>x[0]),templates:Object.fromEntries(Object.entries(templates).map(([key,fields])=>[key,fields.map(input=>input.value.trim())]))};
    try{const fresh=await rpc("save_plc_report_settings",{p_unit_id:unit,p_expected_version:data.version,p_config:next});if(current()){drawReports(fresh,unit,current);reportBox.querySelector('[role="status"]').textContent="Report settings saved.";}}
    catch{if(current())status.textContent="Report settings could not be saved. Reload and try again.";}
    finally{save.disabled=false;}
   });
   const actions=n("div",undefined,"plc-settings-actions");actions.append(save,status);
   form.addEventListener("submit",event=>{event.preventDefault();save.click();});form.append(actions);
   const meetings=n("div",undefined,"plc-settings-deadlines");meetings.append(n("h3","Upcoming PLC deadlines"));
   for(const meeting of data.meetings||[]){
    const line=n("div",undefined,"plc-settings-deadline-row"),date=n("input");date.type="date";date.max=meeting.meeting_date;date.value=meeting.due_on;
    const label=field(meeting.meeting_date+" deadline",date);
    const apply=b("Update Deadline",async()=>{if(!current()||!date.value)return;apply.disabled=true;try{const fresh=await rpc("save_plc_report_deadline",{p_unit_id:unit,p_minutes_id:meeting.id,p_expected_version:meeting.version,p_due_on:date.value});if(current())drawReports(fresh,unit,current);}catch{if(current())status.textContent="Deadline could not be changed. Reload and try again.";}finally{apply.disabled=false;}},true);
    line.append(label,apply);meetings.append(line);
   }
   if(!data.meetings?.length)meetings.append(n("p","No upcoming open PLC minutes have been created.","small"));
   reportBox.replaceChildren(summary,n("p","Defaults apply to new meetings; existing reports retain their original questions. Reminders are in-app only.","small"),form,meetings);reportBox.open=true;
  }
  function connectionText(settings){
   return (settings.heartbeat?"Last worker contact: "+new Date(settings.heartbeat).toLocaleString():"No worker contact recorded.")+" "+(settings.last_success?"Last successful archive: "+new Date(settings.last_success).toLocaleString():"No successful archive recorded.");
  }
  function draw(settings,unit,current){
   const summary=n("summary","Google Drive PLC Minute Folder"),form=n("form"),url=n("input"),status=n("p",connectionText(settings),"small status");
   url.type="url";url.autocomplete="off";url.value=settings.folder_id?"https://drive.google.com/drive/folders/"+settings.folder_id:"";url.required=true;url.placeholder="https://drive.google.com/drive/folders/…";
   const [enabledLabel,enabled]=checkbox("Enable PDF archive",settings.enabled);
   status.setAttribute("role","status");
   const save=b("Save",()=>void persist(false)),rotate=b("Generate Connection Key",()=>void persist(true),true);
   const check=b("Check Connection",async()=>{
    if(!current())return;check.disabled=true;status.textContent="Checking connection…";
    try{const fresh=await rpc("get_plc_drive_settings",{p_unit_id:unit});if(current()&&status.isConnected)status.textContent=connectionText(fresh);}
    catch{if(current()&&status.isConnected)status.textContent="Connection status could not be loaded. Try again.";}
    finally{check.disabled=false;}
   },true);
   async function persist(rotateKey){
    if(!current()||!form.isConnected)return;
    const folder=validFolder(url.value.trim());if(!folder){status.textContent="Enter a valid Google Drive folder URL.";return;}
    save.disabled=rotate.disabled=check.disabled=true;status.textContent="Saving…";
    try{
     const result=await rpc("save_plc_drive_settings",{p_unit_id:unit,p_expected_version:settings.version,p_folder_id:folder,p_enabled:enabled.checked,p_rotate:rotateKey});
     if(!current()||!form.isConnected)return;
     draw(result,unit,current);
     if(result.connection_key){const key=n("p","Copy this one-time connection key into the private Apps Script properties: ","plc-settings-key");key.append(n("code",result.connection_key));box.append(key);}
    }catch{if(current()&&status.isConnected)status.textContent="Settings could not be saved. Refresh and try again.";}
    finally{save.disabled=rotate.disabled=check.disabled=false;}
   }
   const actions=n("div",undefined,"plc-settings-actions");actions.append(save,rotate,check);
   form.addEventListener("submit",event=>{event.preventDefault();save.click();});form.append(field("Folder URL",url),enabledLabel,actions);
   const errors=n("div",undefined,"plc-settings-errors");
   void rpc("list_plc_archive_errors",{p_unit_id:unit}).then(jobs=>{
    if(!current()||!errors.isConnected)return;
    for(const job of jobs){const line=n("p",`${job.meeting_date} · ${job.kind} archive failed `);const retry=b("Retry",async()=>{
     if(!current()||!line.isConnected)return;retry.disabled=true;
     try{await rpc("retry_plc_archive_job",{p_unit_id:unit,p_id:job.id});if(current()&&line.isConnected)line.textContent="Retry queued.";}
     catch{if(current()&&line.isConnected){line.firstChild.textContent="Retry could not be queued. ";retry.disabled=false;}}
    },true);line.append(retry);errors.append(line);}
   }).catch(()=>{if(current()&&errors.isConnected)errors.textContent="Archive errors could not be loaded.";});
   box.replaceChildren(summary,form,status,n("p","Uses the troop-owned folder with approved individual sharing. Keep the connection key in private Apps Script properties.","small"),errors);box.open=true;
  }
  return {open,close,reset};
 };
})(window);
