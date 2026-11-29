"use strict";
window.createBasecampLeadershipReports=function({client,el,message,getUnit,getGeneration,todayKey}){
  function reportMonth(key){
  return typeof key==="string"&&/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(key)?key.slice(0,7):"";
}
  function nextReportMonth(key){
  const month=reportMonth(key);
  if(!month)return "";
  const y=Number(month.slice(0,4)),m=Number(month.slice(5,7));
  return String(y+(m===12?1:0)).padStart(4,"0")+"-"+String(m===12?1:m+1).padStart(2,"0");
}
  function isReportMonth(month,today){
  return typeof month==="string"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&month>="2020-01"&&month<=nextReportMonth(today);
}
  function reportKey(target){return [target.owner_member_id,target.position_code,target.patrol_id||""].join("|");}
  function targetKey(target){return target.selectionKey||reportKey(target);}
  function mergeReportTargets(assignments,reports,ownId,supervisor){
  const map=new Map();
  for(const a of assignments){
    if(!supervisor&&!a.can_submit)continue;
    map.set(reportKey(a),{...a,current:true,report:null});
  }
  for(const r of reports.slice().sort((a,b)=>b.week_of.localeCompare(a.week_of)||a.id.localeCompare(b.id))){
    const key=reportKey(r),target=map.get(key);
    if(target){
      if(!target.report)target.report=r;
      else{
        target.legacyMultiple=true;
        const extra={...target,report:r,legacyExtra:true,selectionKey:key+"|"+r.id};
        map.set(extra.selectionKey,extra);
      }
    }else if(supervisor)map.set(key,{owner_member_id:r.owner_member_id,owner_name:r.owner_name,position_code:r.position_code,patrol_id:r.patrol_id,patrol_name:r.patrol_name,can_submit:false,current:false,report:r});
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
  const validReport=r=>validTarget(r)&&typeof r.id==="string"&&uuid.test(r.id)&&typeof r.completed==="string"&&typeof r.planned==="string"&&typeof r.assistance==="string"&&typeof r.last_editor_name==="string"&&Number.isSafeInteger(r.version)&&r.version>0&&typeof r.week_of==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.week_of)&&typeof r.report_month==="string";
  const fields=["leadership-completed","leadership-planned","leadership-assistance"];
  const visible=()=>!el("leadership-reports-panel").hidden&&!el("leadership-report-content").hidden;
  const validMonth=month=>isReportMonth(month,todayKey());
  const readForm=()=>({completed:el(fields[0]).value,planned:el(fields[1]).value,assistance:el(fields[2]).value});
  let seq=0,ownId=null,supervisor=false,targets=[],selected=null,month="",baseline=null,ready=false,loading=false,saving=false;
  const current=()=>targets.find(t=>targetKey(t)===selected)||null;
  const dirty=()=>baseline!==null&&JSON.stringify(readForm())!==baseline;
  const mayEdit=t=>!!t&&ready&&(!!t.report||t.current&&t.can_submit);
  function label(t){
    return positions.get(t.position_code)+(t.patrol_name?" — "+t.patrol_name:"")+" — "+t.owner_name+(t.legacyMultiple?" (week of "+t.report.week_of+")":"");
  }
  function controls(){
    const busy=loading||saving,editable=!busy&&mayEdit(current());
    el("leadership-refresh").disabled=busy||!getUnit();
    el("leadership-month").disabled=busy||!ready;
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
    el("leadership-workspace").hidden=true;el("leadership-current-report").hidden=true;el("leadership-position").replaceChildren();
    el("leadership-position-choice").hidden=true;el("leadership-position-fixed").hidden=true;
    el("leadership-position-name").textContent="";el("leadership-summary").textContent="";
    el("leadership-access-note").textContent="";clearEditor();
  }
  function close(){
    seq++;loading=false;saving=false;month="";clearScope();el("leadership-month").value="";
    message("leadership-status","");controls();
  }
  function canLeave(){
    if(!visible())return true;
    if(saving){message("leadership-status","Wait for the report save to finish.");return false;}
    return !dirty()||window.confirm("Discard unsaved leadership report changes?");
  }
  function showTarget(key){
    const target=targets.find(t=>targetKey(t)===key);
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
      note.textContent=(!target.current?"Previous assignment. ":"")+(own?"":linked?"Editing your Scout’s report. ":"Editing another Scout’s report. ")+"Last saved "+new Date(row.updated_at).toLocaleString()+" by "+row.last_editor_name+".";
      el(fields[0]).value=row.completed;el(fields[1]).value=row.planned;el(fields[2]).value=row.assistance;
      el("leadership-form").hidden=false;
    }else if(target.can_submit&&target.current){
      note.textContent=own?"Submit your update for the PLC meeting.":"Submit your Scout’s PLC report. Your account is recorded as the submitter.";
      el("leadership-form").hidden=false;
    }else{
      note.textContent="Awaiting the assigned Scout or linked parent/guardian.";
    }
    if(!el("leadership-form").hidden)baseline=JSON.stringify(readForm());
    controls();
  }
  function renderTargets(preferred){
    const active=targets.filter(t=>t.current&&!t.legacyExtra),mine=active.filter(t=>t.can_submit);
    const choices=targets.slice().sort((a,b)=>Number(b.can_submit)-Number(a.can_submit)||Number(b.current)-Number(a.current)||label(a).localeCompare(label(b))||Number(!!a.legacyExtra)-Number(!!b.legacyExtra)||String(b.report?.week_of||"").localeCompare(String(a.report?.week_of||"")));
    el("leadership-workspace").hidden=!choices.length&&!supervisor;
    el("leadership-current-report").hidden=!choices.length;
    el("leadership-access-note").textContent=supervisor?"Review all positions.":mine.some(t=>t.owner_member_id!==ownId)?"Reports for your linked Scouts.":"Your assigned reports.";
    el("leadership-summary").textContent=supervisor?active.filter(t=>t.report).length+" of "+active.length+" submitted":"";
    if(!choices.length){controls();return;}
    const choose=supervisor||choices.length>1;
    el("leadership-position-choice").hidden=!choose;el("leadership-position-fixed").hidden=choose;
    el("leadership-position").replaceChildren(...choices.map(t=>new Option((t.owner_member_id===ownId?"My report: ":t.can_submit?"My Scout: ":"")+label(t)+(t.current?"":" (previous assignment)")+" — "+(t.report?"Submitted":"Not submitted"),targetKey(t))));
    el("leadership-position-name").textContent=label(choices[0]);
    const key=choices.some(t=>targetKey(t)===preferred)?preferred:targetKey(mine[0]||choices[0]);
    showTarget(key);
  }
  async function load(requestedMonth,preferred=null){
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    if(!unit||!visible())return false;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    clearScope();month=requestedMonth;loading=true;
    el("leadership-month").value=month;el("leadership-month").max=nextReportMonth(todayKey());
    controls();message("leadership-status","Loading leadership reports…");
    try{
      const [access,records]=await Promise.all([
        client.rpc("get_toolbox_leadership_report_access",{p_unit_id:unit}),
        client.from("toolbox_leadership_reports").select("id,owner_member_id,owner_name,position_code,patrol_id,patrol_name,week_of,report_month,completed,planned,assistance,version,created_at,updated_at,last_editor_name,last_edit_by_supervisor,last_edit_by_parent").eq("unit_id",unit).eq("report_month",month+"-01").order("position_code").order("id").limit(501)
      ]);
      if(!valid())return false;
      const a=access.data;
      if(access.error||records.error||!a||typeof a.supervisor!=="boolean"||!Array.isArray(a.assignments)||!a.assignments.every(x=>validTarget(x)&&typeof x.can_submit==="boolean")||!Array.isArray(records.data)||records.data.length>500||!records.data.every(r=>validReport(r)&&r.report_month===month+"-01"))throw Error("Invalid report scope");
      if(a.member_id===null){
        message("leadership-status","Reports are available to assigned Scout leaders, linked parents and guardians, and Adult Leaders. No reporting access is assigned to your account.");
        return true;
      }
      if(typeof a.member_id!=="string"||!uuid.test(a.member_id))throw Error("Invalid account scope");
      ownId=a.member_id;supervisor=a.supervisor;
      targets=mergeReportTargets(a.assignments,records.data,ownId,supervisor);ready=true;
      if(!targets.length&&!supervisor){message("leadership-status","No current Scout leadership position is available to your account or linked Scouts.");return true;}
      if(!targets.length){renderTargets(preferred);message("leadership-status","No assigned positions or submitted reports for this month.");return true;}
      renderTargets(preferred);message("leadership-status","");return true;
    }catch{
      if(valid()){clearScope();message("leadership-status","Leadership reports are unavailable. Refresh or contact an administrator if the database update has not finished.",true);}
      return false;
    }finally{if(valid()){loading=false;controls();}}
  }
  function open(){
    close();const date=reportMonth(todayKey());
    if(validMonth(date))void load(date);
  }
  el("leadership-position").addEventListener("change",()=>{
    const key=el("leadership-position").value;
    if(!ready||loading||saving)return;
    if(dirty()&&!window.confirm("Discard unsaved changes to this report?")){el("leadership-position").value=selected;return;}
    showTarget(key);
  });
  el("leadership-month").addEventListener("change",()=>{
    const requested=el("leadership-month").value;
    if(!validMonth(requested)){el("leadership-month").value=month;message("leadership-status","Choose a report month from January 2020 through next month.",true);return;}
    if(!canLeave()){el("leadership-month").value=month;return;}
    void load(requested,selected);
  });
  el("leadership-refresh").addEventListener("click",()=>{
    if(loading||saving||!canLeave())return;
    const requested=validMonth(month)?month:reportMonth(todayKey());
    if(validMonth(requested))void load(requested,selected);
  });
  for(const id of fields)el(id).addEventListener("input",controls);
  el("leadership-form").addEventListener("submit",async event=>{
    event.preventDefault();
    const target=current(),unit=getUnit(),ticket=getGeneration(),call=seq,key=selected;
    if(!unit||!visible()||loading||saving||!mayEdit(target)||!dirty()||!validMonth(month))return;
    const form=readForm(),completed=form.completed.trim(),planned=form.planned.trim(),assistance=form.assistance.trim();
    if(!completed||[...completed].length>1500||[...planned].length>1500||[...assistance].length>1000){
      message("leadership-status","Enter an accomplishment and keep the report within the field limits.",true);return;
    }
    if(target.owner_member_id!==ownId&&!window.confirm((target.report?"Save changes to ":"Submit on behalf of ")+label(target)+"? The report belongs to the Scout and this action is recorded under your account."))return;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    saving=true;controls();message("leadership-status","Saving leadership report…");
    try{
      const {data,error}=await client.rpc("save_toolbox_monthly_leadership_report",{
        p_unit_id:unit,p_owner_member_id:target.owner_member_id,p_position_code:target.position_code,p_patrol_id:target.patrol_id,p_report_month:month+"-01",p_report_id:target.report?.id||null,
        p_completed:completed,p_planned:planned,p_assistance:assistance,p_expected_version:target.report?.version||0
      });
      if(!valid())return;
      if(error){
        if(["Leadership report access required","Current position assignment required","Only the assigned Scout or linked parent may create a report"].includes(error.message)){
          saving=false;await load(month,key);
          if(unit===getUnit()&&ticket===getGeneration()&&visible())message("leadership-status","Your reporting access or position has changed. The report was not saved.",true);
          return;
        }
        message("leadership-status",error.message==="Report changed; refresh before saving"?"This report has changed. Copy your edits before refreshing.":"Unable to save the leadership report. Check the fields and try again.",true);return;
      }
      if(!validReport(data)||reportKey(data)!==reportKey(target)||data.report_month!==month+"-01"||(target.report&&data.id!==target.report.id))throw Error("Unconfirmed save");
      saving=false;baseline=null;const loaded=await load(month,key);
      if(unit===getUnit()&&ticket===getGeneration()&&visible())message("leadership-status",loaded?"Report saved.":"Report saved, but the page could not refresh. Select Refresh.",!loaded);
    }catch{if(valid())message("leadership-status","Unable to confirm the save. Refresh before retrying.",true);}
    finally{if(valid()){saving=false;controls();}}
  });
  return {open,close,reset:close,canLeave};
};
