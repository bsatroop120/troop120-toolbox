"use strict";
window.createBasecampAttendanceAdmin=function({client,el,message,getUnit,getGeneration}){
 const form=el("attendance-admin-form"),name=el("attendance-admin-name"),list=el("attendance-admin-list");
 let seq=0,active=false,busy=false,ready=false,rows=[],editing=null,original="";
 const say=(s,e=false)=>message("attendance-admin-status",s,e);
 const valid=(call,unit,ticket)=>active&&seq===call&&getUnit()===unit&&getGeneration()===ticket;
 function canLeave(){return !busy&&(name.value.trim()===original||window.confirm("Discard unsaved activity type changes?"));}
 function controls(){
  for(const c of [...form.querySelectorAll("input,button"),...list.querySelectorAll("button")])c.disabled=busy||!ready;
  el("attendance-admin-refresh").disabled=busy;
  el("attendance-admin-cancel").hidden=!editing&&!name.value;
  el("attendance-admin-save").textContent=editing?"Save Changes":"Add Activity Type";
 }
 function clearForm(){editing=null;name.value="";original="";controls();}
 function reset(){seq++;active=false;busy=false;ready=false;rows=[];list.replaceChildren();el("attendance-admin-workspace").hidden=true;clearForm();say("");}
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
   const actions=document.createElement("div");actions.className="attendance-actions";actions.append(edit,toggle);line.append(info,actions);list.append(line);
  }
  controls();
 }
 async function load(){
  if(!active||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();say("Loading activity types...");
  try{
   const {data,error}=await client.rpc("get_toolbox_attendance_types",{p_unit_id:unit});
   if(!valid(call,unit,ticket))return;if(error||!Array.isArray(data))throw error||Error("Invalid response");
   rows=data;ready=true;el("attendance-admin-workspace").hidden=false;render();say("");
  }catch{if(valid(call,unit,ticket)){ready=false;rows=[];list.replaceChildren();el("attendance-admin-workspace").hidden=true;say("Activity types are not available. Verify administrator access and database deployment, then refresh.",true);}}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function open(){reset();active=true;if(getUnit())await load();}
 async function save(row,value,isActive){
  if(!active||!ready||busy)return;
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
 return {open,reset,canLeave};
};
