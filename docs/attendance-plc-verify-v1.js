(function(root){
 "use strict";
 const original=root.createBasecampAttendanceAdmin;
 root.createBasecampAttendanceAdmin=function(options){
  const {client,el,getUnit,getGeneration}=options,legacy=original(options);let section=null,seq=0,rows=[];
  const n=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  function close(){seq++;section?.remove();section=null;rows=[];legacy.reset();}
  async function open(){
   legacy.open();const unit=getUnit(),generation=getGeneration(),ticket=++seq;if(!unit)return;
   section?.remove();section=n("section");section.className="plc-verification";el("attendance-admin-panel").append(section);section.append(n("h3","PLC participation verification"),n("p","Loading attendance sheets…"));
   try{
    const {data,error}=await client.from("toolbox_attendance").select("id,title,event_date,event_type,roster,version,plc_roster_verified,plc_cancelled").eq("unit_id",unit).order("event_date",{ascending:false}).limit(2000);
    if(ticket!==seq||unit!==getUnit()||generation!==getGeneration())return;
    if(error||!Array.isArray(data))throw error||Error();rows=data;draw();
   }catch{if(ticket===seq)section.replaceChildren(n("h3","PLC participation verification"),n("p","Verification is unavailable until the database update is installed."));}
  }
  function draw(){
   const heading=n("h3","PLC participation verification"),help=n("p","Review the saved roster against membership on the activity date and confirm whether the activity was canceled. Unverified sheets are excluded from PLC participation.");
   const select=n("select");select.setAttribute("aria-label","Attendance sheet to verify");
   for(const row of rows){const option=n("option",`${row.event_date} · ${row.title}`);option.value=row.id;select.append(option);}
   const details=n("div"),status=n("p");status.setAttribute("role","status");
   function selected(){
    const row=rows.find(r=>r.id===select.value);details.replaceChildren();if(!row)return;
    const roster=n("details");roster.append(n("summary","View saved roster"));
    for(const scout of row.roster||[])roster.append(n("p",`${scout.display_name||"Scout"} · ${scout.patrol_name||"Unassigned"} · ${scout.status||"unmarked"}`));
    const rosterLabel=n("label","Roster matches eligible membership on the activity date "),verified=n("input");verified.type="checkbox";verified.checked=row.plc_roster_verified===true;rosterLabel.append(verified);
    const cancelLabel=n("label","Activity status "),cancel=n("select");
    for(const [value,text] of [["","Choose"],["false","Held"],["true","Canceled"]]){const option=n("option",text);option.value=value;cancel.append(option);}
    cancel.value=row.plc_cancelled===null?"":String(row.plc_cancelled);cancelLabel.append(cancel);
    const save=n("button","Save Verification");save.type="button";save.addEventListener("click",async()=>{
     if(!cancel.value){status.textContent="Choose whether the activity was held or canceled.";return;}
     save.disabled=true;status.textContent="Saving…";
     try{const result=await client.rpc("verify_plc_attendance",{p_unit_id:getUnit(),p_id:row.id,p_expected_version:row.version,p_roster_verified:verified.checked,p_cancelled:cancel.value==='true'});
      if(result.error||!result.data)throw result.error||Error();Object.assign(row,result.data);status.textContent="Verification saved.";
     }catch{status.textContent="Could not save verification. Refresh and try again.";}finally{save.disabled=false;}
    });details.append(roster,rosterLabel,cancelLabel,save);
   }
   select.addEventListener("change",selected);section.replaceChildren(heading,help,select,details,status);selected();
  }
  return {open,reset:close,canLeave:legacy.canLeave};
 };
})(window);
