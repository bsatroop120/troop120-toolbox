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
    if(!supervisor&&!a.can_submit&&!a.can_read)continue;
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
  // Position-specific prompts are examples only; they are never saved as report text.
  const reportTips={
    "senior-patrol-leader": [
      "Meetings you led, coordination with patrol leaders, and follow-up on PLC decisions.",
      "Upcoming troop meetings, outings, PLC priorities, and tasks to delegate."
    ],
    "assistant-senior-patrol-leader": [
      "Leadership reports collected, tasks followed up on, and support you provided to Scout leaders.",
      "Reports to collect, assignments to follow up on, and ways to support the SPL and other leaders."
    ],
    "patrol-leader": [
      "Patrol meetings, activity planning, completed assignments, and how you supported your patrol.",
      "Upcoming patrol activities, campout preparations, duty assignments, and patrol goals."
    ],
    "assistant-patrol-leader": [
      "Tasks you helped the patrol leader complete, patrol preparations, and times you led in their place.",
      "Tasks to coordinate with the patrol leader and preparations for upcoming activities."
    ],
    "troop-guide": [
      "Skills you taught new Scouts, guidance you provided, and activities you helped them prepare for.",
      "Skills to teach, upcoming opportunities to help new Scouts, and materials to prepare."
    ],
    "quartermaster": [
      "Equipment checked, issued, returned, cleaned, or repaired, and inventory work you completed.",
      "Equipment needed for upcoming outings, inventory checks, repairs, and equipment preparation."
    ],
    "scribe": [
      "PLC minutes, attendance records, and other troop records you prepared or updated.",
      "Meetings to record, minutes to finish, and records to organize."
    ],
    "historian": [
      "Troop events documented, photos collected with permission, and history you preserved.",
      "Upcoming events to document and troop history projects to organize."
    ],
    "librarian": [
      "Books or reference materials organized, checked out, or returned.",
      "Resources to organize, missing materials to locate, and references needed for upcoming activities."
    ],
    "chaplain-aide": [
      "Reflections, services, or moments of fellowship you helped organize.",
      "Upcoming opportunities to plan inclusive reflections or services for troop activities."
    ],
    "instructor": [
      "Scout skills you taught, demonstrations you led, and practice activities you organized.",
      "Skills to teach next, materials to prepare, and practice opportunities to arrange."
    ],
    "den-chief": [
      "Cub Scout den meetings or activities you helped lead and ways you supported the den leader.",
      "Upcoming den meetings, activities to prepare, and plans to coordinate with the den leader."
    ],
    "outdoor-ethics": [
      "Outdoor ethics or Leave No Trace skills you shared and practices you helped the troop follow.",
      "Outdoor ethics activities to prepare and practices to reinforce at upcoming outings."
    ],
    "webmaster": [
      "Approved troop website updates, calendar updates, or other online information you maintained.",
      "Approved content updates, outdated information to review, and website work to coordinate."
    ],
    "bugler": [
      "Calls you practiced or performed and ceremonies or troop activities you supported.",
      "Calls to practice and upcoming ceremonies or activities where you can help."
    ],
    "oa-representative": [
      "Order of the Arrow information or service opportunities you shared with the troop.",
      "Upcoming OA events, service opportunities, and information to share with the troop."
    ],
    "junior-assistant-scoutmaster": [
      "Leadership tasks you supported, instruction you helped coordinate, and follow-up you completed.",
      "Upcoming tasks to coordinate with the Scoutmaster and opportunities to support Scout leadership."
    ]
  };
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const patrolPositions=new Set(["patrol-leader","assistant-patrol-leader"]);
  const validTarget=a=>!!a&&typeof a.owner_member_id==="string"&&uuid.test(a.owner_member_id)&&typeof a.owner_name==="string"&&positions.has(a.position_code)&&
    (patrolPositions.has(a.position_code)?typeof a.patrol_id==="string"&&uuid.test(a.patrol_id)&&typeof a.patrol_name==="string":a.patrol_id===null&&a.patrol_name===null);
  const validReport=r=>validTarget(r)&&typeof r.id==="string"&&uuid.test(r.id)&&typeof r.completed==="string"&&typeof r.planned==="string"&&typeof r.assistance==="string"&&typeof r.last_editor_name==="string"&&Number.isSafeInteger(r.version)&&r.version>0&&typeof r.week_of==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.week_of)&&typeof r.report_month==="string"&&typeof r.is_submitted==="boolean";
  const fields=["leadership-completed","leadership-planned","leadership-assistance"];
  const visible=()=>!el("leadership-reports-panel").hidden&&!el("leadership-report-content").hidden;
  const validMonth=month=>isReportMonth(month,todayKey());
  const readForm=()=>({completed:el(fields[0]).value,planned:el(fields[1]).value,assistance:el(fields[2]).value});
  let seq=0,ownId=null,supervisor=false,matrixEnforced=false,targets=[],selected=null,month="",baseline=null,ready=false,loading=false,saving=false;
  let view="archive",editorReportId=null,archivePage=0,archiveMore=false,archiveCanSubmit=false,archiveFilters={month:"",position:"",name:""};
  let autosaveTimer=null,autosaveError=false,submitting=false;
  const AUTOSAVE_DELAY=800;
  const PAGE_SIZE=50;
  const filterIds=["leadership-filter-month","leadership-filter-position","leadership-filter-name","leadership-filter-apply","leadership-filter-clear"];
  const metadata="id,owner_member_id,owner_name,position_code,patrol_id,patrol_name,week_of,report_month,updated_at,is_submitted";
  const fullColumns=metadata+",completed,planned,assistance,version,created_at,last_editor_name,last_edit_by_supervisor,last_edit_by_parent";
  const validArchiveRow=r=>validTarget(r)&&typeof r.id==="string"&&uuid.test(r.id)&&typeof r.week_of==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.week_of)&&typeof r.report_month==="string"&&/^\d{4}-(0[1-9]|1[0-2])-01$/.test(r.report_month)&&typeof r.updated_at==="string"&&!Number.isNaN(Date.parse(r.updated_at))&&typeof r.is_submitted==="boolean";
  const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const monthLabel=value=>new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(value+"T00:00:00Z"));
  const dateLabel=value=>new Date(value).toLocaleDateString("en-US");
  function validAccess(a){return !!a&&typeof a.supervisor==="boolean"&&Array.isArray(a.assignments)&&a.assignments.every(x=>validTarget(x)&&typeof x.can_submit==="boolean")&&(a.member_id===null||typeof a.member_id==="string"&&uuid.test(a.member_id));}
  // The hosted permission migration may deploy independently of Pages. An
  // Assistant Patrol Leader who is not SPL/ASPL must not use the old oversight path.
  function scopedAccess(a){
    if(a.matrix_enforced===true)return a;
    const own=a.assignments.filter(t=>t.owner_member_id===a.member_id);
    const legacyApl=a.supervisor&&own.some(t=>t.position_code==="assistant-patrol-leader")&&!own.some(t=>["senior-patrol-leader","assistant-senior-patrol-leader"].includes(t.position_code));
    return legacyApl?{...a,supervisor:false,assignments:a.assignments.filter(t=>t.can_submit),legacyApl:true}:a;
  }
  function ownRows(rows,a){return rows.filter(r=>r.is_submitted&&a.supervisor||a.assignments.some(t=>(t.can_submit||a.matrix_enforced===true&&t.can_read===true)&&reportKey(t)===reportKey(r)));}
  const current=()=>targets.find(t=>targetKey(t)===selected)||null;
  const dirty=()=>baseline!==null&&JSON.stringify(readForm())!==baseline;
  const mayEdit=t=>!!t&&ready&&(matrixEnforced?t.current&&t.can_submit===true:!!t.report?.is_submitted||t.current&&t.can_submit);
  function label(t){
    return positions.get(t.position_code)+(t.patrol_name?" — "+t.patrol_name:"")+" — "+t.owner_name+(t.legacyMultiple?" (week of "+t.report.week_of+")":"");
  }
  function controls(){
    const busy=loading||saving,editable=!loading&&!submitting&&mayEdit(current());
    el("leadership-refresh").disabled=busy||!getUnit();
    el("leadership-month").disabled=busy||!ready||!!editorReportId;
    el("leadership-new").hidden=view!=="archive"||!archiveCanSubmit;
    el("leadership-new").disabled=busy||!ready;
    if(visible())el("leadership-center-back-label").textContent=view==="editor"?"Back to Reports":"Back to PLC & Leadership";
    el("leadership-back").hidden=view!=="editor";
    el("leadership-back").disabled=saving;
    for(const id of filterIds)el(id).disabled=busy||!ready;
    el("leadership-prev").hidden=archivePage===0;el("leadership-prev").disabled=busy||!ready;
    el("leadership-next").hidden=!archiveMore;el("leadership-next").disabled=busy||!ready;
    el("leadership-position").disabled=busy||!ready||!!editorReportId;
    for(const id of fields)el(id).disabled=!editable;
    const submitted=!!current()?.report?.is_submitted;
    el("leadership-submit-actions").hidden=submitted;
    el("leadership-send").disabled=!editable||busy||submitted||!el("leadership-completed").value.trim();
    el("leadership-retry-save").hidden=!autosaveError||!dirty();
    el("leadership-retry-save").disabled=busy||!editable;
  }
  function clearEditor(){
    clearTimeout(autosaveTimer);autosaveTimer=null;autosaveError=false;submitting=false;
    el("leadership-autosave-status").textContent="";delete el("leadership-autosave-status").dataset.state;
    el("leadership-form").reset();el("leadership-form").hidden=true;
    window.BasecampSubmissionAttribution.paint(el("leadership-submission-attribution"),null);
    for(const id of ["leadership-target-title","leadership-target-position","leadership-target-patrol","leadership-legacy-week","leadership-completed-hint","leadership-planned-hint"])el(id).textContent="";
    el("leadership-target-patrol-wrap").hidden=true;el("leadership-legacy-week").hidden=true;
    el("leadership-report-state").textContent="";
    el("leadership-report-state").hidden=true;el("leadership-editor-note").textContent="";el("leadership-editor-note").hidden=true;
    baseline=null;
  }
  function clearScope(){
    ownId=null;supervisor=false;matrixEnforced=false;targets=[];selected=null;ready=false;baseline=null;
    el("leadership-workspace").hidden=true;el("leadership-current-report").hidden=true;el("leadership-position").replaceChildren();
    el("leadership-position-choice").hidden=true;
    el("leadership-summary").textContent="";
    el("leadership-access-note").textContent="";clearEditor();
  }
  function close(){
    seq++;loading=false;saving=false;month="";view="archive";editorReportId=null;archivePage=0;archiveMore=false;archiveCanSubmit=false;
    archiveFilters={month:"",position:"",name:""};clearScope();el("leadership-month").value="";
    el("leadership-editor-intro").hidden=true;el("leadership-archive").hidden=true;el("leadership-archive-rows").replaceChildren();
    el("leadership-archive-empty").hidden=true;el("leadership-page").textContent="";
    el("leadership-archive-intro").textContent="";el("leadership-filter-month").value="";el("leadership-filter-name").value="";
    el("leadership-filter-position").replaceChildren(new Option("All positions",""));
    message("leadership-status","");controls();
  }
  function setSaveStatus(text,error=false){
    const status=el("leadership-autosave-status");status.textContent=text;
    status.dataset.state=error?"error":"normal";
  }
  function scheduleAutosave(){
    clearTimeout(autosaveTimer);autosaveTimer=null;
    if(view!=="editor"||!mayEdit(current())||loading||submitting||saving||!dirty())return;
    if(autosaveError)return;
    setSaveStatus("Unsaved changes…");
    autosaveTimer=setTimeout(()=>{autosaveTimer=null;void saveReport(false);},AUTOSAVE_DELAY);
  }
  function canLeave(){
    if(!visible())return true;
    if(saving){setSaveStatus("Saving changes. You can switch pages once saved.");return false;}
    if(!dirty())return true;
    if(autosaveError)return window.confirm("Some report changes are not saved. Copy any unsaved text first. Discard those changes and leave?");
    clearTimeout(autosaveTimer);autosaveTimer=null;void saveReport(false);
    return false;
  }
  if(typeof window.addEventListener==="function")window.addEventListener("beforeunload",event=>{
    if(visible()&&(saving||dirty())){event.preventDefault();event.returnValue="";}
  });
  function showTarget(key){
    const target=targets.find(t=>targetKey(t)===key);
    if(!target)return;
    selected=key;el("leadership-position").value=key;
    clearEditor();
    const row=target.report,own=target.owner_member_id===ownId,linked=target.can_submit&&!own;
    window.BasecampSubmissionAttribution.paint(el("leadership-submission-attribution"),row?.is_submitted?row:null);
    el("leadership-target-title").textContent=target.owner_name;
    el("leadership-target-position").textContent=positions.get(target.position_code);
    el("leadership-target-patrol").textContent=target.patrol_name||"";
    el("leadership-target-patrol-wrap").hidden=!target.patrol_name;
    el("leadership-legacy-week").hidden=!target.legacyMultiple;
    el("leadership-legacy-week").textContent=target.legacyMultiple&&row?"Original report week: "+row.week_of:"";
    const [completedTip,plannedTip]=reportTips[target.position_code];
    el("leadership-completed-hint").textContent="For your position, think about: "+completedTip;
    el("leadership-planned-hint").textContent="For your position, think about: "+plannedTip;
    const state=el("leadership-report-state");
    state.hidden=false;state.textContent=row?.is_submitted?"Submitted":row?"Draft":target.current?"Not submitted":"Previous assignment";
    state.dataset.state=row?.is_submitted?"submitted":"pending";
    const note=el("leadership-editor-note");note.hidden=false;
    if(row){
      note.textContent=(mayEdit(target)?(row.is_submitted?"Changes to this submitted report save automatically. ":"This draft saves automatically and is not submitted yet. ")+(!target.current?"Previous assignment. ":"")+(own?"":linked?"Editing your Scout’s report. ":"Editing another Scout’s report. "):"Read-only report. Only the assigned Scout or authorized linked parent/guardian may edit. ")+"Last saved "+new Date(row.updated_at).toLocaleString()+" by "+row.last_editor_name+".";
      el(fields[0]).value=row.completed;el(fields[1]).value=row.planned;el(fields[2]).value=row.assistance;
      el("leadership-form").hidden=false;
    }else if(target.can_submit&&target.current){
      note.textContent=own?"Start typing below. Your draft saves automatically; submit it when ready.":"Help your Scout complete their monthly PLC report. Your account is recorded when saving or submitting." ;
      el("leadership-form").hidden=false;
    }else{
      note.textContent="Awaiting the assigned Scout or linked parent/guardian.";
    }
    if(!el("leadership-form").hidden){baseline=JSON.stringify(readForm());setSaveStatus(!mayEdit(target)?"Read only.":row?row.is_submitted?"All changes saved.":"Draft saved. Not submitted.":"Changes save automatically.");}
    controls();
  }
  function renderTargets(preferred){
    const choices=editorReportId?targets.filter(t=>t.report?.id===editorReportId):targets.filter(t=>t.current&&t.can_submit&&!t.legacyExtra).sort((a,b)=>label(a).localeCompare(label(b)));
    el("leadership-workspace").hidden=!choices.length;
    el("leadership-current-report").hidden=!choices.length;
    el("leadership-access-note").textContent=editorReportId?"":choices.some(t=>t.owner_member_id!==ownId)?"Reports for your linked Scouts.":"Your assigned reports.";
    el("leadership-summary").textContent="";
    if(!choices.length){controls();return false;}
    el("leadership-position-choice").hidden=!!editorReportId||choices.length===1;
    const shortLabel=t=>positions.get(t.position_code)+" - "+t.owner_name;
    const labelCounts=new Map();
    for(const t of choices){const name=shortLabel(t);labelCounts.set(name,(labelCounts.get(name)||0)+1);}
    el("leadership-position").replaceChildren(...choices.map(t=>{
      const name=shortLabel(t),duplicate=labelCounts.get(name)>1;
      const detail=duplicate?[t.patrol_name,t.legacyMultiple&&t.report?"week of "+t.report.week_of:null,!t.current?"previous assignment":null].filter(Boolean).join(", "):"";
      return new Option(name+(detail?" ("+detail+")":""),targetKey(t));
    }));
    const key=choices.some(t=>targetKey(t)===preferred)?preferred:targetKey(choices[0]);
    showTarget(key);return true;
  }
  function archiveEmpty(text){el("leadership-archive-empty").textContent=text;el("leadership-archive-empty").hidden=!text;}
  function renderArchive(rows){
    const body=el("leadership-archive-rows");body.replaceChildren();
    for(const r of rows){
      const tr=node("tr"),monthCell=node("td",monthLabel(r.report_month)),position=node("td",positions.get(r.position_code)),name=node("td",r.owner_name),updated=node("td",dateLabel(r.updated_at)),action=node("td");
      if(r.patrol_name){const patrol=node("small",r.patrol_name);patrol.className="leadership-archive-patrol";position.append(patrol);}
      const status=node("td"),state=node("span",r.is_submitted?"Submitted":"Draft");state.className="leadership-state";state.dataset.state=r.is_submitted?"submitted":"pending";status.append(state);
      const openButton=node("button",r.is_submitted?"Open Report":"Continue Draft");openButton.type="button";openButton.className="secondary leadership-open-report";openButton.setAttribute("aria-label","Open "+positions.get(r.position_code)+" report for "+r.owner_name+", "+monthLabel(r.report_month));
      openButton.addEventListener("click",()=>{if(view==="archive"&&ready&&!loading&&!saving)void load(r.report_month.slice(0,7),null,r.id);});
      action.append(openButton);tr.append(monthCell,position,name,updated,status,action);body.append(tr);
    }
    archiveEmpty(rows.length?"":archiveCanSubmit?"No reports match these filters. Select Submit New Report to get started.":"No reports match these filters.");
    el("leadership-summary").textContent=rows.length?(archivePage*PAGE_SIZE+1)+"–"+(archivePage*PAGE_SIZE+rows.length)+" reports":"0 reports";
    el("leadership-page").textContent=rows.length?"Page "+(archivePage+1):"";
  }
  async function loadArchive(page=0){
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    if(!unit||!visible())return false;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    view="archive";editorReportId=null;clearScope();archiveCanSubmit=false;archivePage=page;archiveMore=false;loading=true;
    el("leadership-editor-intro").hidden=true;el("leadership-archive").hidden=false;el("leadership-archive-rows").replaceChildren();
    el("leadership-page").textContent="";archiveEmpty("");el("leadership-archive-intro").textContent="";
    el("leadership-filter-month").max=nextReportMonth(todayKey());controls();message("leadership-status","Loading leadership reports…");
    try{
      const access=await client.rpc("get_toolbox_leadership_report_access",{p_unit_id:unit});
      if(!valid())return false;
      if(access.error||!validAccess(access.data))throw Error("Invalid report scope");
      const a=scopedAccess(access.data);
      if(!a.member_id){el("leadership-archive").hidden=true;message("leadership-status","No reporting access is assigned to your account.");return true;}
      ownId=a.member_id;supervisor=a.supervisor;matrixEnforced=a.matrix_enforced===true;archiveCanSubmit=a.assignments.some(t=>t.can_submit);
      const keys=supervisor?[...positions.keys()]:[...new Set(a.assignments.filter(t=>t.can_submit||matrixEnforced&&t.can_read===true).map(t=>t.position_code))];
      keys.sort((x,y)=>positions.get(x).localeCompare(positions.get(y)));
      if(archiveFilters.position&&!keys.includes(archiveFilters.position))archiveFilters.position="";
      el("leadership-filter-position").replaceChildren(new Option("All positions",""),...keys.map(k=>new Option(positions.get(k),k)));
      el("leadership-filter-position").value=archiveFilters.position;
      el("leadership-filter-month").value=archiveFilters.month;
      el("leadership-filter-name").value=archiveFilters.name;
      el("leadership-archive-intro").textContent=supervisor?"Review submitted leadership reports from all Scout positions. Your own or linked Scouts’ drafts also appear here.":a.assignments.some(t=>t.can_submit&&t.owner_member_id!==ownId)?"Reports and drafts for your linked Scouts.":"Your submitted reports and saved drafts.";
      if(!supervisor&&!keys.length){ready=true;renderArchive([]);message("leadership-status","No current Scout leadership position is available to your account or linked Scouts.");return true;}
      let query=client.from("toolbox_leadership_reports").select(metadata).eq("unit_id",unit);
      if(a.legacyApl)query=query.eq("owner_member_id",a.member_id);
      if(archiveFilters.month)query=query.eq("report_month",archiveFilters.month+"-01");
      if(archiveFilters.position)query=query.eq("position_code",archiveFilters.position);
      if(archiveFilters.name)query=query.ilike("owner_name","%"+archiveFilters.name.replace(/[\\%_*]/g,"\\$&")+"%");
      const offset=page*PAGE_SIZE;
      const records=await query.order("report_month",{ascending:false}).order("position_code").order("owner_name").order("id").range(offset,offset+PAGE_SIZE);
      if(!valid())return false;
      if(records.error||!Array.isArray(records.data)||records.data.length>PAGE_SIZE+1||!records.data.every(validArchiveRow))throw Error("Invalid report list");
      const rows=ownRows(records.data,a);archiveMore=records.data.length>PAGE_SIZE;
      if(page>0&&!rows.length){loading=false;return await loadArchive(page-1);}
      ready=true;renderArchive(rows.slice(0,PAGE_SIZE));message("leadership-status","");return true;
    }catch{
      if(valid()){archiveCanSubmit=false;ready=false;archiveEmpty("Reports could not be loaded. Select Refresh to retry.");message("leadership-status","Leadership reports are unavailable.",true);}
      return false;
    }finally{if(valid()){loading=false;controls();}}
  }
  async function load(requestedMonth,preferred=null,reportId=null){
    const unit=getUnit(),ticket=getGeneration(),call=++seq;
    if(!unit||!visible())return false;
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible();
    view="editor";editorReportId=reportId;clearScope();month=requestedMonth;loading=true;
    el("leadership-archive").hidden=true;el("leadership-editor-intro").hidden=false;
    el("leadership-month").value=month;el("leadership-month").max=nextReportMonth(todayKey());
    controls();message("leadership-status","Loading leadership reports…");
    try{
      const access=await client.rpc("get_toolbox_leadership_report_access",{p_unit_id:unit});
      if(!valid())return false;
      if(access.error||!validAccess(access.data))throw Error("Invalid report scope");
      const a=scopedAccess(access.data);
      const owners=!reportId&&a.supervisor?[...new Set(a.assignments.filter(t=>t.can_submit).map(t=>t.owner_member_id))]:null;
      if(owners&&!owners.length){message("leadership-status","No assigned position is available for you to submit a report.");return true;}
      const records=await window.BasecampSubmissionAttribution.select(columns=>{
        let query=client.from("toolbox_leadership_reports").select(columns).eq("unit_id",unit).eq("report_month",month+"-01");
        if(a.legacyApl)query=query.eq("owner_member_id",a.member_id);
        if(reportId)query=query.eq("id",reportId);
        else if(owners)query=query.in("owner_member_id",owners);
        return query.order("position_code").order("id").limit(501);
      },fullColumns);
      if(!valid())return false;
      if(records.error||!Array.isArray(records.data)||records.data.length>500||!records.data.every(r=>validReport(r)&&r.report_month===month+"-01"))throw Error("Invalid report scope");
      if(a.member_id===null){
        message("leadership-status","Reports are available to assigned Scout leaders, linked parents and guardians, and Adult Leaders. No reporting access is assigned to your account.");
        return true;
      }
      if(typeof a.member_id!=="string"||!uuid.test(a.member_id))throw Error("Invalid account scope");
      ownId=a.member_id;supervisor=a.supervisor;matrixEnforced=a.matrix_enforced===true;
      targets=mergeReportTargets(a.assignments,ownRows(records.data,a),ownId,supervisor);ready=true;
      const shown=renderTargets(preferred);
      message("leadership-status",shown?"":reportId?"This report is no longer available to your account.":"No current Scout leadership position is available for you to submit a report.");
      return true;
    }catch{
      if(valid()){clearScope();message("leadership-status","Leadership reports are unavailable. Refresh or contact an administrator if the database update has not finished.",true);}
      return false;
    }finally{if(valid()){loading=false;controls();}}
  }
  function open(){close();void loadArchive();}
  el("leadership-new").addEventListener("click",()=>{
    if(view!=="archive"||!ready||loading||saving||!archiveCanSubmit)return;
    const date=reportMonth(todayKey());if(validMonth(date))void load(date);
  });
  function handleBack(){if(!visible()||view!=="editor")return false;if(canLeave())void loadArchive(archivePage);return true;}
  el("leadership-back").addEventListener("click",handleBack);
  el("leadership-archive-filters").addEventListener("submit",event=>{
    event.preventDefault();if(view!=="archive"||!ready||loading||saving)return;
    const requested=el("leadership-filter-month").value,position=el("leadership-filter-position").value;
    if(requested&&!validMonth(requested)){message("leadership-status","Choose a valid report month.",true);return;}
    archiveFilters={month:requested,position:positions.has(position)?position:"",name:el("leadership-filter-name").value.trim().slice(0,160)};
    void loadArchive(0);
  });
  el("leadership-filter-clear").addEventListener("click",()=>{if(view==="archive"&&ready&&!loading&&!saving){archiveFilters={month:"",position:"",name:""};void loadArchive(0);}});
  el("leadership-prev").addEventListener("click",()=>{if(view==="archive"&&ready&&!loading&&archivePage>0)void loadArchive(archivePage-1);});
  el("leadership-next").addEventListener("click",()=>{if(view==="archive"&&ready&&!loading&&archiveMore)void loadArchive(archivePage+1);});
  el("leadership-position").addEventListener("change",()=>{
    const key=el("leadership-position").value;
    if(view!=="editor"||editorReportId||!ready||loading||saving)return;
    if(!canLeave()){el("leadership-position").value=selected;return;}
    showTarget(key);
  });
  el("leadership-month").addEventListener("change",()=>{
    const requested=el("leadership-month").value;
    if(view!=="editor"||editorReportId)return;
    if(!validMonth(requested)){el("leadership-month").value=month;message("leadership-status","Choose a report month from January 2020 through next month.",true);return;}
    if(!canLeave()){el("leadership-month").value=month;return;}
    void load(requested,selected);
  });
  el("leadership-refresh").addEventListener("click",()=>{
    if(loading||saving||!canLeave())return;
    const requested=validMonth(month)?month:reportMonth(todayKey());
    if(view==="archive")void loadArchive(archivePage);else if(validMonth(requested))void load(requested,selected,editorReportId);
  });
  for(const id of fields)el(id).addEventListener("input",()=>{
    if(!saving){autosaveError=false;}
    if(!dirty()&&!saving){setSaveStatus(current()?.report?.is_submitted?"All changes saved.":current()?.report?"Draft saved. Not submitted.":"Changes save automatically.");}
    controls();scheduleAutosave();
  });
  el("leadership-retry-save").addEventListener("click",()=>{if(!saving){autosaveError=false;void saveReport(false);}});
  async function saveReport(publish){
    clearTimeout(autosaveTimer);autosaveTimer=null;
    const target=current(),unit=getUnit(),ticket=getGeneration(),call=seq;
    if(view!=="editor"||!unit||!visible()||loading||saving||!mayEdit(target)||!validMonth(month))return;
    if(publish&&target.report?.is_submitted||!publish&&!dirty())return;
    const form=readForm(),snapshot=JSON.stringify(form),submitted=!!target.report?.is_submitted;
    const {completed,planned,assistance}=form;
    if((publish||submitted)&&!completed.trim()||[...completed].length>1500||[...planned].length>1500||[...assistance].length>1000){
      autosaveError=true;setSaveStatus("Enter an accomplishment before "+(publish?"submitting":"saving this submitted report")+". Other changes are not saved yet.",true);controls();return;
    }
    if(publish&&target.owner_member_id!==ownId&&!window.confirm("Submit on behalf of "+label(target)+"? The report belongs to the Scout and this action is recorded under your account.")){scheduleAutosave();return;}
    const valid=()=>unit===getUnit()&&ticket===getGeneration()&&call===seq&&visible()&&target===current();
    saving=true;submitting=publish;autosaveError=false;controls();setSaveStatus(publish?"Submitting report…":"Saving changes…");
    try{
      const {data,error}=await client.rpc("save_toolbox_monthly_leadership_report_state",{
        p_unit_id:unit,p_owner_member_id:target.owner_member_id,p_position_code:target.position_code,p_patrol_id:target.patrol_id,p_report_month:month+"-01",p_report_id:target.report?.id||null,
        p_completed:completed,p_planned:planned,p_assistance:assistance,p_expected_version:target.report?.version||0,p_submit:publish
      });
      if(!valid())return;
      if(error){
        autosaveError=true;
        setSaveStatus(error.message==="Report changed; refresh before saving"?"Report changed in another session. Copy your unsaved text before refreshing.":"Changes are not saved. Retry Save or copy your text before leaving.",true);return;
      }
      if(!validReport(data)||reportKey(data)!==reportKey(target)||data.report_month!==month+"-01"||(target.report&&data.id!==target.report.id)||data.is_submitted!==(submitted||publish))throw Error("Unconfirmed save");
      target.report=data;baseline=snapshot;
      window.BasecampSubmissionAttribution.paint(el("leadership-submission-attribution"),data.is_submitted?data:null);
      const state=el("leadership-report-state");
      state.textContent=data.is_submitted?"Submitted":"Draft";state.dataset.state=data.is_submitted?"submitted":"pending";
      setSaveStatus(data.is_submitted?"All changes saved.":"Draft saved. Not submitted.");
      if(publish){
        saving=false;submitting=false;const loaded=await loadArchive(archivePage);
        if(unit===getUnit()&&ticket===getGeneration()&&visible())message("leadership-status",loaded?"Report submitted.":"Report submitted, but the page could not refresh. Select Refresh.",!loaded);
      }
    }catch{if(valid()){autosaveError=true;setSaveStatus("Unable to confirm the save. Copy unsaved text or Retry Save.",true);}}
    finally{if(valid()){saving=false;submitting=false;controls();if(!autosaveError&&dirty())scheduleAutosave();}}
  }
  el("leadership-form").addEventListener("submit",event=>{event.preventDefault();void saveReport(true);});
  return {open,close,reset:close,canLeave,handleBack};
};
