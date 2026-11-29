"use strict";
window.createBasecampLeadershipReports=function({client,el,message,getUnit,getGeneration,todayKey}){
  function reportMonday(key){
  if(typeof key!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(key))return "";
  const d=new Date(key+"T00:00:00Z");
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==key)return "";
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
  function reportKey(target){return [target.owner_member_id,target.position_code,target.patrol_id||""].join("|");}
  function mergeReportTargets(assignments,reports,ownId,supervisor){
  const map=new Map();
  for(const a of assignments){
    if(!supervisor&&!a.can_submit)continue;
    map.set(reportKey(a),{...a,current:true,report:null});
  }
  for(const r of reports){
    const key=reportKey(r),target=map.get(key);
    if(target)target.report=r;
    else if(supervisor)map.set(key,{owner_member_id:r.owner_member_id,owner_name:r.owner_name,position_code:r.position_code,patrol_id:r.patrol_id,patrol_name:r.patrol_name,can_submit:false,current:false,report:r});
  }
  return [...map.values()];
}
  const positions=new Map([
    ["senior-patrol-leader","Senior Patrol Leader"],
    ["assistant-senior-patrol-leader","Assistant Senior Patrol Leader"],["patrol-leader","Patrol Leader"],
    ["assistant-patrol-leader","Assistant Patrol Leader"],["troop-guide","Troop Guide"],
    ["quartermaster","Quartermaster"],["scribe","Scribe"],["historian","Historian"],
    ["librarian","Librarian"],["chaplain-aide","Chaplain's Aide"],["instructor","Instructor"],
    ["den-chief","Den Chief"],["outdoor-ethics","Outdoor Ethics Guide"],["webmaster","Webmaster"],
    ["bugler","Bugler"],["oa-representative","Order of the Arrow Representative"],
    ["junior-assistant-scoutmaster","Junior Assistant Scoutmaster"]
  ]);
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const patrolPositions=new Set(["patrol-leader","assistant-patrol-leader"]);
  const validTarget=a=>!!a&&typeof a.owner_member_id==="string"&&uuid.test(a.owner_member_id)&&typeof a.owner_name==="string"&&positions.has(a.position_code)&&
    (patrolPositions.has(a.position_code)?typeof a.patrol_id==="string"&&uuid.test(a.patrol_id)&&typeof a.patrol_name==="string":a.patrol_id===null&&a.patrol_name===null);
  const validReport=r=>validTarget(r)&&typeof r.id==="string"&&uuid.test(r.id)&&typeof r.completed==="string"&&typeof r.planned==="string"&&typeof r.assistance==="string"&&typeof r.last_editor_name==="string"&&Number.isSafeInteger(r.version)&&r.version>0;
  const fields=["leadership-completed","leadership-planned","leadership-assistance"];
  const visible=()=>!el("leadership-reports-panel").hidden&&!el("leadership-report-content").hidden;
  const validWeek=week=>typeof week==="string"&&week>="2020-01-06"&&week<=todayKey()&&reportMonday(week)===week;
  const readForm=()=>({completed:el(fields[0]).value,planned:el(fields[1]).value,assistance:el(fields[2]).value});
  let seq=0,ownId=null,supervisor=false,targets=[],selected=null,week="",baseline=null,ready=false,loading=false,saving=false;
  const current=()=>targets.find(t=>reportKey(t)===selected)||null;
  const dirty=()=>baseline!==null&&JSON.stringify(readForm())!==baseline;
  const mayEdit=t=>!!t&&ready&&(!!t.report||t.current&&t.can_submit);
  function label(t){
    return positions.get(t.position_code)+(t.patrol_name?" — "+t.patrol_name:"")+" — "+t.owner_name;
  }
  function controls(){
    const busy=loading||saving,editable=!busy&&mayEdit(current());
    el("leadership-refresh").disabled=busy||!getUnit();
    el("leadership-week").disabled=busy||!ready;
    el("leadership-position").disabled=busy||!ready;
    for(const id of fields)el(id).disabled=!editable;
    el("leadership-send").disabled=!editable||!dirty()||!el("leadership-completed").value.trim();
    el("leadership-send").textContent=current()?.report?"Save Changes":"Submit Report";
  }
  function clearEditor(){
    el("leadership-form").reset();el("leadership-form").hidden=true;
    el("leadership-target-title").textContent="";el("leadership-report-state").textContent="";
    el("leadership-report-state").hidden=true;el("leadership-editor-note").textContent="";el("leadership-editor-note").hidden=true;
    baseline=null;
  }
  function clearScope(){
    ownId=null;supervisor=false;targets=[];selected=null;ready=false;baseline=null;
    el("leadership-workspace").hidden=true;el("leadership-position").replaceChildren();
    el("leadership-position-choice").hidden=true;el("leadership-position-fixed").hidden=true;
    el("leadership-position-name").textContent="";el("leadership-summary").textContent="";
    el("leadership-access-note").textContent="";clearEditor();
  }
  function close(){
    seq++;loading=false;saving=false;week="";clearScope();el("leadership-week").value="";
    message("leadership-status","");controls();
  }
  function canLeave(){
    if(!visible())return true;
    if(saving){message("leadership-status","Wait for the report save to finish.");return false;}
    return !dirty()||window.confirm("Discard unsaved leadership report changes?");
  }
  function showTarget(key){
    const target=targets.find(t=>reportKey(t)===key);
    if(!target)return;
    selected=key;el("leadership-position").value=key;
    clearEditor();
    const row=target.report,own=target.owner_member_id===ownId,linked=target.can_submit&&!own;
    el("leadership-target-title").textContent=label(target);
    const state=el("leadership-report-state");
    state.hidden=false;state.textContent=row?"Submitted":target.current?"Not submitted":"Previous assignment";
    state.dataset.state=row?"submitted":"pending";
    const note=el("leadership-editor-note");note.hidden=false;
    if(row){
      note.textContent=(own?"Your report. ":linked?"Your Scout's report; changes are recorded under your account. ":"Editing another member's report; your edits are recorded under your own account. ")+
        (!target.current?"Previous assignment. ":"")+"Last saved "+new Date(row.updated_at).toLocaleString()+" by "+row.last_editor_name+".";
      el(fields[0]).value=row.completed;el(fields[1]).value=row.planned;el(fields[2]).value=row.assistance;
      el("leadership-form").hidden=false;
    }else if(target.can_submit&&target.current){
      note.textContent=own?"Enter your leadership update for the selected reporting week.":"Submit a leadership update on behalf of your Scout. The report belongs to the Scout; the submission is recorded under your account.";
      el("leadership-form").hidden=false;
    }else{
      note.textContent="This position has not submitted a report for the selected week. Only the assigned Scout or their linked parent or guardian can create it.";
    }
    if(!el("leadership-form").hidden)baseline=JSON.stringify(readForm());
    controls();
  }
  function renderTargets(preferred){
    const active=targets.filter(t=>t.current),mine=active.filter(t=>t.can_submit);
    const choices=targets.slice().sort((a,b)=>Number(b.can_submit)-Number(a.can_submit)||Number(b.current)-Number(a.current)||label(a).localeCompare(label(b)));
    el("leadership-workspace").hidden=!choices.length;
    el("leadership-access-note").textContent=supervisor?"View and edit submitted reports across all positions. Submit only for your own assigned position or linked Scouts; no adult leadership report is required.":mine.some(t=>t.owner_member_id!==ownId)?"View, create and edit reports for your linked Scouts’ assigned positions.":"View, create and edit reports for your own assigned positions.";
    el("leadership-summary").textContent=supervisor?active.filter(t=>t.report).length+" of "+active.length+" assigned positions have submitted for this week.":"";
    if(!choices.length){controls();return;}
    const choose=supervisor||choices.length>1;
    el("leadership-position-choice").hidden=!choose;el("leadership-position-fixed").hidden=choose;
    el("leadership-position").replaceChildren(...choices.map(t=>new Option((t.owner_member_id===ownId?"My report: ":t.can_submit?"My Scout: ":"")+label(t)+(t.current?"":" (previous assignment)")+" — "+(t.report?"Submitted":"Not submitted"),reportKey(t))));
    el("leadership-position-name").textContent=label(choices[0]);
    const key=choices.some(t=>reportKey(t)===preferred)?preferred:reportKey(mine[0]||choices[0]);
    showTarget(key);
  }
  async function load(requestedWeek,preferred=null){
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    if(!unit||!visible())return false;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    clearScope();week=requestedWeek;loading=true;
    el("leadership-week").value=week;el("leadership-week").max=todayKey();
    controls();message("leadership-status","Loading leadership reports…");
    try{
      const [access,records]=await Promise.all([
        client.rpc("get_toolbox_leadership_report_access",{p_unit_id:unit}),
        client.from("toolbox_leadership_reports").select("id,owner_member_id,owner_name,position_code,patrol_id,patrol_name,week_of,completed,planned,assistance,version,created_at,updated_at,last_editor_name,last_edit_by_supervisor,last_edit_by_parent").eq("unit_id",unit).eq("week_of",week).order("position_code").order("id").limit(501)
      ]);
      if(!valid())return false;
      const a=access.data;
      if(access.error||records.error||!a||typeof a.supervisor!=="boolean"||!Array.isArray(a.assignments)||!a.assignments.every(x=>validTarget(x)&&typeof x.can_submit==="boolean")||!Array.isArray(records.data)||records.data.length>500||!records.data.every(r=>validReport(r)&&r.week_of===week))throw Error("Invalid report scope");
      if(a.member_id===null){
        message("leadership-status","Reports are available to assigned Scout leaders, linked parents and guardians, and Adult Leaders. No reporting access is assigned to your account.");
        return true;
      }
      if(typeof a.member_id!=="string"||!uuid.test(a.member_id))throw Error("Invalid account scope");
      ownId=a.member_id;supervisor=a.supervisor;
      targets=mergeReportTargets(a.assignments,records.data,ownId,supervisor);ready=true;
      if(!targets.length){message("leadership-status","No current Scout leadership position is available to your account or linked Scouts.");return true;}
      renderTargets(preferred);message("leadership-status","");return true;
    }catch{
      if(valid()){clearScope();message("leadership-status","Leadership reports are unavailable. Refresh or contact an administrator if the database update has not finished.",true);}
      return false;
    }finally{if(valid()){loading=false;controls();}}
  }
  function open(){
    close();const date=reportMonday(todayKey());
    if(validWeek(date))void load(date);
  }
  el("leadership-position").addEventListener("change",()=>{
    const key=el("leadership-position").value;
    if(!ready||loading||saving)return;
    if(dirty()&&!window.confirm("Discard unsaved changes to this report?")){el("leadership-position").value=selected;return;}
    showTarget(key);
  });
  el("leadership-week").addEventListener("change",()=>{
    const requested=el("leadership-week").value;
    if(!validWeek(requested)){el("leadership-week").value=week;message("leadership-status","Choose a Monday that is not in the future.",true);return;}
    if(!canLeave()){el("leadership-week").value=week;return;}
    void load(requested,selected);
  });
  el("leadership-refresh").addEventListener("click",()=>{
    if(loading||saving||!canLeave())return;
    const requested=validWeek(week)?week:reportMonday(todayKey());
    if(validWeek(requested))void load(requested,selected);
  });
  for(const id of fields)el(id).addEventListener("input",controls);
  el("leadership-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const target=current(),unit=getUnit(),ticket=getGeneration(),call=seq,key=selected;
    if(!unit||!visible()||loading||saving||!mayEdit(target)||!dirty()||!validWeek(week))return;
    const form=readForm(),completed=form.completed.trim(),planned=form.planned.trim(),assistance=form.assistance.trim();
    if(!completed||[...completed].length>1500||[...planned].length>1500||[...assistance].length>1000){
      message("leadership-status","Enter an accomplishment and keep the report within the field limits.",true);return;
    }
    if(target.owner_member_id!==ownId&&!window.confirm((target.report?"Save changes to ":"Submit on behalf of ")+label(target)+"? The report belongs to the Scout and this action is recorded under your account."))return;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    saving=true;controls();message("leadership-status","Saving leadership report…");
    try{
      const {data,error}=await client.rpc("save_toolbox_leadership_report",{
        p_unit_id:unit,p_owner_member_id:target.owner_member_id,p_position_code:target.position_code,p_patrol_id:target.patrol_id,p_week_of:week,
        p_completed:completed,p_planned:planned,p_assistance:assistance,p_expected_version:target.report?.version||0
      });
      if(!valid())return;
      if(error){
        if(["Leadership report access required","Current position assignment required","Only the assigned Scout or linked parent may create a report"].includes(error.message)){
          saving=false;await load(week,key);
          if(unit===getUnit()&&ticket===getGeneration()&&visible())message("leadership-status","Your reporting access or position has changed. The report was not saved.",true);
          return;
        }
        message("leadership-status",error.message==="Report changed; refresh before saving"?"This report has changed. Copy your edits before refreshing.":"Unable to save the leadership report. Check the fields and try again.",true);return;
      }
      if(!validReport(data)||reportKey(data)!==key||data.week_of!==week)throw Error("Unconfirmed save");
      saving=false;baseline=null;const loaded=await load(week,key);
      if(unit===getUnit()&&ticket===getGeneration()&&visible())message("leadership-status",loaded?"Report saved.":"Report saved, but the page could not refresh. Select Refresh.",!loaded);
    }catch{if(valid())message("leadership-status","Unable to confirm the save. Refresh before retrying.",true);}
    finally{if(valid()){saving=false;controls();}}
  });
  return {open,close,reset:close,canLeave};
};
