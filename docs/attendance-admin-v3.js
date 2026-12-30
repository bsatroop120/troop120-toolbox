"use strict";
window.createBasecampAttendanceAdmin=function({client,el,message,getUnit,getGeneration,pageState}){
 const form=el("attendance-admin-form"),name=el("attendance-admin-name"),list=el("attendance-admin-list"),history=el("attendance-admin-records");
 let seq=0,active=false,busy=false,ready=false,manageAllowed=false,rows=[],editing=null,original="",records=[],hasMore=false,offset=0;
 const pageSize=50;let total=null;
 const say=(s,e=false)=>message("attendance-admin-status",s,e);
 const recordStatus=(s,e=false)=>message("attendance-admin-records-status",s,e);
 const filters=window.createBasecampAttendanceHistoryFilters({el,prefix:"attendance-admin-history",pageState,onApply:()=>void loadRecords(),onError:s=>recordStatus(s,true)});
 const valid=(call,unit,ticket)=>active&&seq===call&&getUnit()===unit&&getGeneration()===ticket;
 function canLeave(){return !busy&&(name.value.trim()===original||window.confirm("Discard unsaved activity type changes?"));}
 function controls(){
  for(const c of [...form.querySelectorAll("input,button"),...list.querySelectorAll("button"),...history.querySelectorAll("button")])c.disabled=busy||!ready||!manageAllowed;
  form.hidden=!manageAllowed;el("attendance-admin-delete-help").hidden=!manageAllowed;
  el("attendance-admin-refresh").disabled=busy;
  el("attendance-admin-more").hidden=!hasMore;
  el("attendance-admin-more").disabled=busy||!ready;
  filters.controls(busy||!ready);
  el("attendance-admin-cancel").hidden=!editing&&!name.value;
  el("attendance-admin-save").textContent=editing?"Save Changes":"Add Activity Type";
 }
 function clearForm(){editing=null;name.value="";original="";controls();}
 function reset(){seq++;active=false;busy=false;ready=false;manageAllowed=false;rows=[];records=[];hasMore=false;offset=0;total=null;filters.reset();list.replaceChildren();history.replaceChildren();el("attendance-admin-workspace").hidden=true;clearForm();say("");recordStatus("");}
 function render(){
  list.replaceChildren();
  for(const r of rows){
   const line=document.createElement("div");line.className="attendance-type-row";
   const info=document.createElement("div");info.className="attendance-type-info";
   const title=document.createElement("strong");title.textContent=r.name;
   const label=document.createElement("small");label.textContent=r.active?"Active":"Retired";
   label.dataset.state=r.active?"active":"retired";info.append(title,label);
   const edit=document.createElement("button");edit.type="button";edit.className="secondary";edit.textContent="Edit";
   edit.addEventListener("click",()=>{if(!canLeave())return;editing=r;name.value=r.name;original=r.name;controls();name.focus();});
   const toggle=document.createElement("button");toggle.type="button";toggle.className="secondary";toggle.textContent=r.active?"Retire":"Restore";
   toggle.addEventListener("click",()=>{if(!canLeave())return;if(!window.confirm((r.active?"Retire ":"Restore ")+r.name+"? Existing attendance records will remain."))return;clearForm();void save(r,r.name,!r.active);});
   const actions=document.createElement("div");actions.className="attendance-actions";actions.append(edit,toggle);line.append(info);if(manageAllowed)line.append(actions);list.append(line);
  }
  controls();
 }
 function renderRecords(){
  history.replaceChildren();
  for(const r of records){
   const row=document.createElement("div");row.className="attendance-archive-row";
   const info=document.createElement("div");info.className="attendance-archive-info";
   const title=document.createElement("strong");title.textContent=r.title;
   const detail=document.createElement("small");detail.textContent=r.event_date+" · "+(rows.find(t=>t.code===r.event_type)?.name||"Activity");
   const attribution=document.createElement("small");window.BasecampSubmissionAttribution.paint(attribution,r);
   info.append(title,detail,attribution);
   const remove=document.createElement("button");remove.type="button";remove.className="danger attendance-delete";remove.textContent="Delete";
   remove.setAttribute("aria-label","Delete attendance for "+r.title+" on "+r.event_date);
   remove.addEventListener("click",()=>void deleteRecord(r));
   row.append(info);if(manageAllowed)row.append(remove);history.append(row);
  }
  if(!records.length){const empty=document.createElement("p");empty.className="small";empty.textContent=filters.filtered()?"No attendance records match these filters.":"No saved attendance records.";history.append(empty);}
  controls();
 }
 async function fetchRecords(call,unit,ticket,append=false){
  const start=append?offset:0;
  if(!append){records=[];offset=0;hasMore=false;total=null;history.replaceChildren();filters.clearCount();controls();}
  const {data,error,count}=await window.BasecampSubmissionAttribution.select(columns=>
   filters.query(client.from("toolbox_attendance").select(columns,{count:"exact"}).eq("unit_id",unit)).range(start,start+pageSize),
   "id,title,event_date,event_type,version");
  if(!valid(call,unit,ticket))return false;
  if(error||!Array.isArray(data))throw error||Error("Invalid attendance records");
  const page=data.slice(0,pageSize);
  records=append?[...records,...page.filter(r=>!records.some(old=>old.id===r.id))]:page;
  offset=start+page.length;hasMore=data.length>pageSize;total=count;
  renderRecords();filters.setCount(records.length,total);return true;
 }
 async function loadRecords(append=false){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();recordStatus("Loading attendance records...");
  try{
   if(await fetchRecords(call,unit,ticket,append)&&valid(call,unit,ticket))recordStatus("");
  }catch{if(valid(call,unit,ticket))recordStatus("Unable to load attendance records. Refresh to try again.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function deleteRecord(row){
  if(!active||!ready||busy||!manageAllowed)return;
  if(!window.confirm("Permanently delete attendance for "+row.title+" on "+row.event_date+"? All attendance marks on this sheet will be removed. This cannot be undone."))return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();recordStatus("Deleting attendance record...");
  try{
   const {data,error}=await client.rpc("delete_toolbox_attendance",{p_unit_id:unit,p_id:row.id,p_expected_version:row.version});
   if(!valid(call,unit,ticket))return;
   if(error){
    const safe=["Administrator access required","Attendance changed or no longer exists; refresh before deleting","Invalid attendance record"];
    recordStatus(safe.includes(error.message)?error.message+".":"Unable to delete attendance. Check deployment or refresh before retrying.",true);return;
   }
   if(data!==true)throw Error("Deletion not confirmed");
   records=records.filter(r=>r.id!==row.id);offset=Math.max(0,offset-1);if(Number.isInteger(total))total=Math.max(0,total-1);if(Number.isInteger(total))hasMore=offset<total;renderRecords();filters.setCount(records.length,total);
   recordStatus("Attendance record deleted.");
  }catch{if(valid(call,unit,ticket))recordStatus("Deletion status uncertain. Refresh before trying again.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function load(){
  if(!active||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();say("Loading activity types...");
  try{
   manageAllowed=false;controls();
   const access=await client.rpc("get_toolbox_attendance_access",{p_unit_id:unit});
   if(!valid(call,unit,ticket))return;
   if(access.error||access.data?.can_view!==true||typeof access.data.matrix_enforced!=="boolean")throw Error("Attendance access unavailable");
   // The existing legacy admin route already requires the unit administration
   // grant. Under the active matrix, use the authoritative Manage flag.
   manageAllowed=access.data.matrix_enforced===false||access.data.can_manage===true;
   const {data,error}=await client.rpc("get_toolbox_attendance_types",{p_unit_id:unit});
   if(!valid(call,unit,ticket))return;if(error||!Array.isArray(data))throw error||Error("Invalid response");
   rows=data;filters.setTypes(rows);ready=true;el("attendance-admin-workspace").hidden=false;render();say(manageAllowed?"":"Read-only attendance access.");
   try{if(await fetchRecords(call,unit,ticket)&&valid(call,unit,ticket))recordStatus("");}catch{if(valid(call,unit,ticket)){records=[];hasMore=false;offset=0;total=null;filters.clearCount();history.replaceChildren();recordStatus("Unable to load attendance records. Refresh to try again.",true);}}
  }catch{if(valid(call,unit,ticket)){ready=false;manageAllowed=false;rows=[];records=[];hasMore=false;offset=0;list.replaceChildren();history.replaceChildren();el("attendance-admin-workspace").hidden=true;say("Activity types are not available. Verify administrator access and database deployment, then refresh.",true);}}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function open(){reset();active=true;if(getUnit())await load();}
 async function save(row,value,isActive){
  if(!active||!ready||busy||!manageAllowed)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();say("Saving activity type...");
  try{
   const {data,error}=await client.rpc("save_toolbox_attendance_type",{p_unit_id:unit,p_code:row?.code||null,p_name:value,p_active:isActive,p_expected_version:row?.version||0});
   if(!valid(call,unit,ticket))return;
   if(error){const safe=["Administrator access required","Activity type changed; refresh before saving","Keep at least one active activity type","Activity type limit reached","Invalid activity type"];say(error.code==="23505"?"That activity type name already exists. Edit or restore the existing type.":safe.includes(error.message)?error.message+".":"Unable to save activity type.",true);return;}
   if(!data?.code)throw Error("Missing result");clearForm();busy=false;await load();if(active&&getUnit()===unit&&getGeneration()===ticket&&ready)say("Activity type saved.");
  }catch{if(valid(call,unit,ticket))say("Save status uncertain. Refresh before trying again.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 form.addEventListener("submit",e=>{e.preventDefault();const value=name.value.trim();if(!value||value.length>80){say("Enter an activity type name of 1–80 characters.",true);return;}void save(editing,value,editing?editing.active:true);});
 name.addEventListener("input",controls);
 el("attendance-admin-cancel").addEventListener("click",()=>{clearForm();say("");});
 el("attendance-admin-refresh").addEventListener("click",()=>{if(canLeave()){clearForm();void load();}});
 el("attendance-admin-more").addEventListener("click",()=>void loadRecords(true));
 return {open,reset,canLeave};
};
