(function(root){
 "use strict";
 const legacyFactory=root.createBasecampPlcMinutes;
 root.createBasecampPlcMinutes=function(options){
  const {client,el,getUnit,getGeneration,todayKey,returnToReports=()=>{}}=options,legacy=legacyFactory(options);
  const host=document.createElement("div");host.className="plc-workspace";host.hidden=true;
  const panel=el("leadership-minutes-content"),heading=panel.querySelector(".minutes-main-heading");panel.insertBefore(host,heading);
  let active=false,showLegacy=false,reportOnly=false,role=null,rows=[],record=null,model=null,writer=null,seq=0,statusNode=null,editorNode=null,refreshTimer=null,reportTimer=null,reportRequest=0,attendanceRequest=0,meetingDate=null;
  let backStep=null,navigationBusy=false;
  const n=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
  const button=(text,fn)=>{const b=n("button",text);b.type="button";if(text==="Back")b.className="basecamp-back-button";b.addEventListener("click",fn);return b;};
  function pickerField(label,input){
   const field=n("label");field.className="plc-picker-field";
   field.append(n("span",label),input);return field;
  }
  function renderPicker({heading,subheading,description,fields,actions,reminders,dateLayout=false}){
   const card=n("section");card.className="plc-picker";
   const grid=n("div");grid.className="plc-picker-fields"+(dateLayout?" plc-picker-date-layout":"");grid.append(...fields);
   const buttons=n("div");buttons.className="plc-picker-actions";buttons.append(...actions);
   if(subheading)card.append(n("h3",subheading));
   if(description)card.append(n("p",description));
   if(reminders&&reminders.childNodes.length)card.append(reminders);
   card.append(grid,buttons);host.replaceChildren(n("h2",heading),card);
  }
  function pickerBack(){const back=button("Back",handleBack);back.className="secondary basecamp-back-button";return back;}
  const valid=(ticket,unit,generation)=>active&&ticket===seq&&unit===getUnit()&&generation===getGeneration();
  const hideLegacy=()=>{heading.hidden=true;el("minutes-archive").hidden=true;el("minutes-document").hidden=true;};
  const mayEdit=()=>!!record&&((['draft','returned'].includes(record.status)&&((record.creator_member_id===role.member_id&&role.can_create)||role.can_edit_shared))||(record.status==='submitted'&&role.can_review));
  function stopRefresh(){clearInterval(refreshTimer);refreshTimer=null;clearInterval(reportTimer);reportTimer=null;reportRequest++;attendanceRequest++;}
  function syncBack(){
   if(!active||panel.hidden)return;
   const label=el("leadership-center-back-label");
   if(label)label.textContent="Back to "+((showLegacy&&legacy.getBackTarget())||backStep?.label||"PLC & Leadership");
  }
  function setBack(label=null,run=null){backStep=label?{label,run}:null;syncBack();}
  function handleBack(){
   if(!active)return false;
   if(navigationBusy)return true;
   if(showLegacy&&legacy.handleBack())return true;
   if(!backStep)return false;
   if(canLeave())backStep.run();
   return true;
  }
  // The legacy document and archive have their own parent destinations.
  new MutationObserver(syncBack).observe(el("minutes-document"),{attributes:true,attributeFilter:["hidden"]});
  function reset(){seq++;active=false;showLegacy=false;reportOnly=false;backStep=null;navigationBusy=false;stopRefresh();if(writer)writer.close();writer=null;record=null;model=null;host.replaceChildren();host.hidden=true;legacy.close();}
  function canLeave(){return !navigationBusy&&(showLegacy?legacy.canLeave():!writer||!writer.isDirty()||window.confirm("Some minutes changes are not saved. Copy them before leaving. Discard unsaved changes?"));}
  function legacyView(fromMinutes=false){if(!canLeave())return;seq++;stopRefresh();if(writer)writer.close();writer=null;record=null;host.hidden=true;heading.hidden=false;showLegacy=true;setBack(fromMinutes?"PLC Minutes":null,()=>void open());legacy.open();}
  async function rpc(name,args){const result=await client.rpc(name,args);if(result.error)throw result.error;return result.data;}
  function title(){return ((el("banner-unit-type")?.textContent||"Troop")+" "+(el("banner-unit-number")?.textContent||"120")+" PLC Minutes").trim();}
  async function open(){
   reset();active=true;hideLegacy();host.hidden=false;setBack();const unit=getUnit(),generation=getGeneration(),ticket=++seq;
   host.textContent="Loading PLC minutes…";
   try{
    role=await rpc("get_toolbox_plc_role_access",{p_unit_id:unit});
    if(!valid(ticket,unit,generation))return;
    if(!role?.can_view){legacyView();return;}
    rows=await rpc("get_structured_plc_minutes",{p_unit_id:unit,p_id:null});
    if(!valid(ticket,unit,generation))return;
    if(!Array.isArray(rows))throw Error("Invalid minutes list");archive();
   }catch{if(valid(ticket,unit,generation)){host.replaceChildren(n("p","Minutes could not be loaded. Check your connection and try again."),button("Retry",open),button("Open previous minutes",()=>legacyView(true)));}}
  }
  async function openReports(){
   reset();active=true;reportOnly=true;hideLegacy();host.hidden=false;setBack("Leadership Reports",returnToReports);const unit=getUnit(),generation=getGeneration(),ticket=++seq;host.textContent="Loading leadership reports…";
   try{
    role=await rpc("get_toolbox_plc_role_access",{p_unit_id:unit});
    rows=await rpc("list_plc_report_meetings",{p_unit_id:unit});
    if(!valid(ticket,unit,generation))return;
    if(!Array.isArray(rows)||!rows.length){host.replaceChildren(n("p","No PLC meetings are available for reports."),button("Back",handleBack));return;}
    await chooseReport();
   }catch{if(valid(ticket,unit,generation))host.replaceChildren(n("p","No current leadership report assignment is available."),button("Back",handleBack));}
  }
  function archive(){
   seq++;stopRefresh();record=null;model=null;if(writer)writer.close();writer=null;setBack();
   const h=n("h2",title()),bar=n("div");bar.className="plc-workspace-actions";
   if(role.can_create)bar.append(button("Create Minutes",()=>void chooseAgenda()));
   if(rows.length)bar.append(button("My Leadership Reports",()=>void chooseReport()));
   bar.append(button("Previous Minutes Archive",()=>legacyView(true)));
   const list=n("div");
   for(const row of rows){const line=n("div");line.className="plc-workspace-list-row";line.append(n("span",`${row.meeting_date} · ${row.status}`),button("Open",()=>show(row)));list.append(line);}
   if(!rows.length)list.append(n("p","No structured minutes yet."));
   host.replaceChildren(h,bar,list);
  }
  async function chooseReport(selection={}){
   if(writer)writer.close();writer=null;setBack(reportOnly?"Leadership Reports":"PLC Minutes",()=>reportOnly?returnToReports():archive());
   const unit=getUnit(),generation=getGeneration(),ticket=++seq;host.textContent="Loading report assignments…";
   try{
    const [access,meetings]=await Promise.all([rpc("get_toolbox_leadership_report_access",{p_unit_id:unit}),rpc("list_plc_report_meetings",{p_unit_id:unit})]);
    if(!valid(ticket,unit,generation))return;
    const assignments=(access.assignments||[]).filter(a=>a.can_submit&&a.owner_member_id===role.member_id);
    const meeting=n("select");meeting.setAttribute("aria-label","PLC meeting");
    for(const row of meetings){const option=n("option",`${row.meeting_date} · ${row.status}${row.due_on?" · due "+row.due_on:""}`);option.value=row.id;meeting.append(option);}
    const position=n("select");position.setAttribute("aria-label","Leadership position");
    for(const [index,a] of assignments.entries()){const option=n("option",a.position_code.replaceAll("-"," ")+(a.patrol_name?` — ${a.patrol_name}`:""));option.value=String(index);position.append(option);}
    if(meetings.some(m=>m.id===selection.meetingId))meeting.value=selection.meetingId;
    const selected=assignments.findIndex(a=>a.position_code===selection.positionCode&&(a.patrol_id||null)===(selection.patrolId||null));if(selected>=0)position.value=String(selected);
    if(!assignments.length){host.replaceChildren(n("p","No current leadership report is assigned to your account."),button("Back",handleBack));return;}
    const reminders=n("div");reminders.setAttribute("role","status");
    for(const row of meetings){if(row.status==='approved'||!row.due_on||!row.missing_expected?.length)continue;
     const days=(Date.parse(row.due_on)-Date.parse(todayKey()))/86400000;
     if(days<=Number(row.reminder_days??2))reminders.append(n("p",(days<0?"Overdue report":days===0?"Report due today":"Report due soon")+": "+row.meeting_date+" · "+row.missing_expected.map(p=>p.replaceAll("-"," ")).join(", ")+" · deadline "+row.due_on));
    }
    renderPicker({heading:"Leadership Report",description:"Choose your PLC meeting and leadership position.",reminders,
     fields:[pickerField("PLC meeting",meeting),pickerField("Leadership position",position)],
     actions:[pickerBack(),button("Continue",()=>void openReport(meetings.find(r=>r.id===meeting.value),assignments[Number(position.value)]))]});
   }catch{if(valid(ticket,unit,generation))host.replaceChildren(n("p","Report assignments could not be loaded."),button("Retry",()=>void chooseReport()),button("Back",handleBack));}
  }
  async function openReport(meeting,assignment){
   if(!meeting||!assignment)return;setReportBack(meeting,assignment);const unit=getUnit(),generation=getGeneration(),ticket=++seq;host.textContent="Loading report…";
   try{
    let reports=await rpc("get_structured_plc_reports",{p_unit_id:unit,p_minutes_id:meeting.id});
    if(meeting.status==='approved'){
     const snapshots=await rpc("get_structured_plc_report_snapshots",{p_unit_id:unit,p_minutes_id:meeting.id,p_minutes_version:meeting.version});
     reports=[...snapshots,...reports.filter(r=>r.late||(!r.submitted&&r.owner_member_id===role.member_id))];
    }
    if(!valid(ticket,unit,generation))return;
    const report=reports.find(r=>r.owner_member_id===role.member_id&&r.position_code===assignment.position_code&&r.patrol_id===(assignment.patrol_id||null));
    reportEditor(meeting,assignment,report||null);
   }catch{if(valid(ticket,unit,generation))host.replaceChildren(n("p","Report could not be loaded."),button("Back",handleBack));}
  }
  function setReportBack(meeting,assignment){setBack("Report Selection",()=>void chooseReport({meetingId:meeting.id,positionCode:assignment.position_code,patrolId:assignment.patrol_id}));}
  function reportEditor(meeting,assignment,initial){
   if(writer)writer.close();writer=null;setReportBack(meeting,assignment);let report=initial;
   const answers=structuredClone(report?.answers||Array.from({length:3},()=>({text:"",nothingToReport:false})));
   const editable=!(meeting.status==='approved'&&report?.submitted);
   const heading=n("h2",`${title().replace(/ PLC Minutes$/,"")} ${assignment.position_code.replaceAll("-"," ")} Report`);
   const state=n("span",report?.submitted?(report.late?"Late report · Submitted":"Submitted"):"Draft"),status=n("span");status.setAttribute("role","status");
   const form=n("div"),fields=report?.questions||root.BasecampPlcReportModel.templateFor(assignment.position_code,meeting.templates).questions;
   if(assignment.position_code==='quartermaster'){
    const inventory=n("div");form.append(inventory);
    if(report?.equipment_data)paintEquipment(inventory,report.equipment_data);
    else if(meeting.status!=='approved')void rpc("get_plc_equipment_data",{p_unit_id:getUnit(),p_minutes_id:meeting.id}).then(data=>paintEquipment(inventory,data)).catch(()=>{inventory.textContent="Equipment data could not be refreshed.";});
    else inventory.textContent="Equipment data was not captured for this report.";
   }
   if(['senior-patrol-leader','assistant-senior-patrol-leader','patrol-leader'].includes(assignment.position_code)){
    const participation=n("div");form.append(participation);
    if(report?.participation_data)paintParticipation(participation,report.participation_data);
    else if(meeting.status!=='approved')void rpc("get_plc_participation_data",{p_unit_id:getUnit(),p_minutes_id:meeting.id,p_patrol_id:assignment.patrol_id||null}).then(data=>paintParticipation(participation,data)).catch(()=>{participation.textContent="Participation data could not be refreshed.";});
    else participation.textContent="Participation data was not captured for this report.";
   }
   if(editable){writer=root.BasecampPlcAutosave.create({onStatus:text=>{status.textContent=text;},save:async(value,version)=>{
     report=await rpc("save_structured_plc_report",{p_unit_id:getUnit(),p_minutes_id:meeting.id,p_position_code:assignment.position_code,p_patrol_id:assignment.patrol_id||null,p_answers:value,p_expected_version:version,p_submit:false});return report;
    }});writer.initialize(answers,report?.version||0);}
   fields.forEach((label,i)=>{
    const section=n("section"),heading=n("h3",label),text=n("textarea"),nothing=n("input"),labelEl=n("label","Nothing to Report");
    text.value=answers[i].text||"";text.disabled=!editable;text.setAttribute("aria-label",label);text.rows=3;
    nothing.type="checkbox";nothing.checked=answers[i].nothingToReport===true;nothing.disabled=!editable;
    text.addEventListener("input",()=>{answers[i].text=text.value;writer?.edit(answers);});
    nothing.addEventListener("change",()=>{answers[i].nothingToReport=nothing.checked;writer?.edit(answers);});
    labelEl.prepend(nothing);section.append(heading,text,labelEl);form.append(section);
   });
   const back=button("Back",handleBack),actions=n("div");actions.className="plc-workspace-submit";
   if(editable&&!report?.submitted)actions.append(button("Submit Report",async()=>{
    if(!root.BasecampPlcReportModel.canSubmit(answers)){status.textContent="Enter a response or select Nothing to Report.";return;}
    if(navigationBusy)return;navigationBusy=true;
    try{if(writer&&!await writer.flush())return;report=await rpc("save_structured_plc_report",{p_unit_id:getUnit(),p_minutes_id:meeting.id,p_position_code:assignment.position_code,p_patrol_id:assignment.patrol_id||null,p_answers:answers,p_expected_version:report?.version||0,p_submit:true});reportEditor(meeting,assignment,report);}
    catch{status.textContent="Report could not be submitted. Your answers remain here.";}
    finally{navigationBusy=false;}
   }));
   if(editable)actions.append(button("Retry Save",()=>void writer.retry()));
   host.replaceChildren(heading,n("p",meeting.meeting_date+(meeting.due_on?" · Report due "+meeting.due_on:"")),state,status,back,form,actions);
   if(report?.submitted_after_deadline)state.append(document.createTextNode(" · Submitted after deadline"));
  }
  function paintEquipment(container,data){
   container.replaceChildren(n("h3","Equipment status"));
   if(data?.as_of)container.append(n("p",`Current status captured ${new Date(data.as_of).toLocaleString()}`));
   const items=data?.current_exceptions||[];
   if(!items.length)container.append(n("p","No recorded equipment exceptions."));
   for(const item of items)container.append(n("p",[item.name,item.asset_tag,item.condition,item.status,item.assigned_to].filter(Boolean).join(" · ")));
   container.append(n("h3","Inventory changes since previous PLC"));
   if(!data?.changes_available)container.append(n("p","No previous PLC date is available."));
   else if(!data.changes?.length)container.append(n("p","No recorded inventory changes."));
   for(const change of data?.changes||[])container.append(n("p",[String(change.date||"").slice(0,10),change.action,change.name,change.reason].filter(Boolean).join(" · ")));
  }
  function paintParticipation(container,data){
   container.replaceChildren(n("h3","Participation"));
   if(data?.unverified_sheet_count)container.append(n("p",`${data.unverified_sheet_count} attendance sheet(s) excluded because they are incomplete or eligibility is not confirmed.`));
   if(!data?.prior_meeting_date)container.append(n("p","Since last PLC is unavailable: no prior PLC date is recorded."));
   if(!data?.individuals?.length)container.append(n("p","No eligible attendance records are available."));
   const percent=(present,eligible)=>eligible?`${present}/${eligible} (${Math.round(1000*present/eligible)/10}%)`:"No eligible records";
   const summary=root.BasecampPlcReportModel.summarize(data?.individuals||[],data?.year_start);
   const line=(name,x)=>`${name}: Meetings since PLC ${percent(x.meeting_since_present,x.meeting_since_eligible)}; events since PLC ${percent(x.event_since_present,x.event_since_eligible)}; meetings YTD ${percent(x.meeting_ytd_present,x.meeting_ytd_eligible)}; events YTD ${percent(x.event_ytd_present,x.event_ytd_eligible)}`;
   if(data?.individuals?.length){container.append(n("p",line("Total",summary.total)));for(const group of summary.patrols)container.append(n("p",line(group.name,group)));}
   if(summary.months.length){const trends=n("details");trends.append(n("summary","Monthly participation trends"));for(const month of summary.months)trends.append(n("p",`${month.month} · ${month.kind}: ${percent(month.present,month.eligible)}`));container.append(trends);}
   let patrol=null;
   for(const person of data?.individuals||[]){
    if(person.patrol_name!==patrol){patrol=person.patrol_name;container.append(n("h4",patrol||"Unassigned"));}
    const details=n("details"),summary=n("summary",person.display_name||"Scout");details.append(summary);
    details.append(n("p",`Meetings since PLC: ${percent(person.meeting_since_present,person.meeting_since_eligible)} · Events since PLC: ${percent(person.event_since_present,person.event_since_eligible)}`));
    details.append(n("p",`Meetings year to date: ${percent(person.meeting_ytd_present,person.meeting_ytd_eligible)} · Events year to date: ${percent(person.event_ytd_present,person.event_ytd_eligible)}`));
    const activity=n("details");activity.append(n("summary","Activity details"));for(const item of person.activities||[])activity.append(n("p",`${item.date} · ${item.title} · ${item.status}`));details.append(activity);container.append(details);
   }
   const adv=data?.advancement;
   container.append(n("h3","Earned advancement"));
   if(adv){
    const count=v=>v===null||v===undefined?"Not available":String(v);
    container.append(n("p",`${adv.covered_count}/${adv.roster_count} active Scouts have published BIAR records · ${adv.current_count} from the current report.`),
     n("p",`Ranks since PLC: ${count(adv.ranks_since)} · Merit badges since PLC: ${count(adv.badges_since)}`),
     n("p",`Ranks YTD: ${count(adv.ranks_ytd)} · Merit badges YTD: ${count(adv.badges_ytd)}`));
    const details=n("details");details.append(n("summary","Earned advancement by Scout"));
    for(const person of adv.individuals||[]){
     const item=n("details");item.append(n("summary",`${person.display_name||"Scout"} · ${person.patrol_name||"Unassigned"}`));
     if(!person.has_export)item.append(n("p","No published advancement record."));
     else{
      item.append(n("p",`${person.source_generated||"Scoutbook BIAR"}${person.source_current?"":" · Previous published report"}`),
       n("p",`Ranks / merit badges since PLC: ${count(person.ranks_since)} / ${count(person.badges_since)} · YTD: ${count(person.ranks_ytd)} / ${count(person.badges_ytd)}`));
      for(const award of person.awards||[])item.append(n("p",`${award.date} · ${award.kind}: ${award.title}`));
     }
     details.append(item);
    }
    container.append(details);
   }
   container.append(n("p",data?.advancement_note||"Earned advancement dates are unavailable."));
  }
  async function chooseAgenda(selection={}){
   setBack("PLC Minutes",archive);
   const unit=getUnit(),generation=getGeneration(),ticket=++seq;host.textContent="Loading agendas…";
   try{
    const first=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"years"}});if(first.error||!first.data?.configured)throw Error();
    const lists=await Promise.all((first.data.years||[]).map(async year=>{
     const r=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"list",year}});if(r.error)throw r.error;return (r.data.documents||[]).map(d=>({...d,year}));
    }));
    if(!valid(ticket,unit,generation))return;
    const available=lists.flat(),select=n("select"),special=n("option","Special meeting — no agenda");special.value="";select.append(special);
    for(const agenda of available){const existing=rows.find(r=>r.agenda_id===agenda.id);const option=n("option",agenda.title+(existing?" · "+existing.status:""));option.value=agenda.id;option.disabled=existing?.status==='approved';select.append(option);}
    const unused=available.find(a=>!rows.some(r=>r.agenda_id===a.id));select.value=selection.agendaId===""||available.some(a=>a.id===selection.agendaId)?selection.agendaId:unused?.id||"";
    const date=n("input");date.type="date";date.value=selection.date||"";date.required=true;date.min="2000-01-01";date.max="2100-12-31";date.setAttribute("aria-label","Meeting date");
    const start=button("Continue",()=>{const agenda=available.find(a=>a.id===select.value),existing=rows.find(r=>r.agenda_id===agenda?.id);if(existing){show(existing);return;}void create(agenda,date.value);});
    renderPicker({heading:title(),subheading:"Create Minutes",description:"Choose an agenda or a special meeting, then enter the actual PLC meeting date (not the day you are creating the minutes).",dateLayout:true,
     fields:[pickerField("PLC agenda",select),pickerField("Meeting date",date)],
     actions:[pickerBack(),start]});
   }catch{if(valid(ticket,unit,generation)){
    const date=n("input");date.type="date";date.value=selection.date||"";date.required=true;date.min="2000-01-01";date.max="2100-12-31";date.setAttribute("aria-label","Meeting date");
    const retry=button("Retry",()=>void chooseAgenda(selection));retry.className="secondary";
    renderPicker({heading:title(),subheading:"Create Minutes",description:"Agendas could not be loaded. You can retry or create a special meeting without an agenda.",dateLayout:true,
     fields:[pickerField("Meeting date",date)],actions:[pickerBack(),retry,button("Create Special Meeting",()=>void create(null,date.value))]});
   }}
  }
  async function agendaFailure(result){
   const messages={AGENDA_DOCUMENT_ACCESS:"The configured Google account cannot read this agenda document.",AGENDA_TOO_LARGE:"The selected agenda is too large to import safely.",AGENDA_EMPTY:"The selected agenda contains no importable text.",AGENDA_FORMAT_INVALID:"The selected agenda has an unsupported document format.",AGENDA_EXPORT_UNAVAILABLE:"Google Drive could not export the selected agenda.",AGENDA_DOCUMENT_UNAVAILABLE:"Google Docs could not read the selected agenda."};
   let code=result.data?.code;try{if(!code&&result.error?.context?.json)code=(await result.error.context.json()).code;}catch{}
   return Object.hasOwn(messages,code)?messages[code]:"The selected agenda could not be read from Google Drive. No minutes were created.";
  }
  function createFailure(message,retry){
   const actions=n("div");actions.className="plc-picker-actions";
   actions.append(pickerBack(),button("Retry",retry));
   const card=n("section");card.className="plc-picker";const note=n("p",message);note.setAttribute("role","alert");card.append(note,actions);host.replaceChildren(n("h2",title()),card);
  }
  async function create(agenda,date){
   if(!date||date<"2000-01-01"||date>"2100-12-31"){window.alert("Choose the actual PLC meeting date (2000–2100).");return;}
   if(navigationBusy)return;navigationBusy=true;setBack("Agenda Selection",()=>void chooseAgenda({agendaId:agenda?.id||"",date}));
   const unit=getUnit(),generation=getGeneration(),ticket=++seq;host.textContent="Preparing minutes…";
   let stage="agenda";
   try{
    let content={sections:{},warnings:[],agendaYear:agenda?.year||null};
    if(agenda){
     const result=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"document",year:agenda.year,document_id:agenda.id}});
     if(result.error||!result.data?.grouped){const message=await agendaFailure(result);if(valid(ticket,unit,generation))createFailure(message,()=>void create(agenda,date));return;}
     const grouped=result.data.grouped;content.warnings=[...(result.data.document?.warnings||[]),...(grouped.warnings||[])];content.unclassified=[];
     for(const section of grouped.sections){
      if(section.key==="unclassified"){content.unclassified.push(...section.blocks);continue;}
      const target=content.sections[section.key]||(content.sections[section.key]={items:[]});
      for(const block of section.blocks)target.items.push({id:crypto.randomUUID(),text:block.text,note:"",source:"agenda",nestingLevel:block.nestingLevel});
     }
    }
    stage="save";
    const saved=await rpc("save_structured_plc_minutes",{p_unit_id:unit,p_id:null,p_agenda_id:agenda?.id||null,p_meeting_date:date,p_content:content,p_expected_version:0});
    if(!valid(ticket,unit,generation))return;rows.unshift(saved);show(saved);
   }catch(error){if(valid(ticket,unit,generation)){
    if(stage==="agenda")createFailure("The selected agenda could not be imported. No minutes were created.",()=>void create(agenda,date));
    else if(error?.code==="23505")createFailure("A minutes record already exists for this agenda or meeting. Refresh the minutes list.",open);
    else createFailure("Minutes could not be saved. Refresh the minutes list to check whether the record was created.",open);
   }}finally{if(valid(ticket,unit,generation))navigationBusy=false;}
  }
  function agendaReview(row){
   const issues=model.warnings||[],other=model.unclassified||[];
   const review=n("details");review.className="plc-import-review";review.hidden=!issues.length&&!other.length;
   const summary=n("summary",`Review imported agenda${issues.length?" · "+issues.length+" notice"+(issues.length===1?"":"s"):""}`);review.append(summary);
   const intro=n("p","Check the imported agenda against the original before approving these minutes.");intro.className="small";review.append(intro);
   if(/^[A-Za-z0-9_-]{10,200}$/.test(row.agenda_id||"")){const link=n("a","Open original agenda");link.href="https://docs.google.com/document/d/"+row.agenda_id+"/edit";link.target="_blank";link.rel="noopener noreferrer";review.append(link);}
   if(issues.length){const list=n("ul");for(const warning of issues){const message=String(warning).replace(/Unrecognized top-level item at .*/,"An agenda item did not match a known section heading.").replace(/Repeated section heading at .*/,"A section heading appeared more than once.");list.append(n("li",message));}review.append(list);
    const technical=n("details");technical.className="plc-import-technical";technical.append(n("summary","Technical details"));for(const warning of issues)technical.append(n("p",warning));review.append(technical);
   }
   if(other.length){review.append(n("h3","Other agenda content"));for(const block of other){const item=n("div",root.BasecampPlcMinutesEditor.displayText(block.text)||"Unsupported content");item.className="plc-structured-source";review.append(item);}}
   return review;
  }
  function queueMinutesEdit(){writer?.edit({content:model,meetingDate});}
  function show(row){
   stopRefresh();if(writer)writer.close();writer=null;record=row;meetingDate=row.meeting_date;model=structuredClone(row.content);setBack("PLC Minutes",()=>void open());const editable=mayEdit();
   const head=n("header"),h=n("h2",title()),meta=n("span",row.meeting_date),state=n("span",row.status.charAt(0).toUpperCase()+row.status.slice(1));head.className="plc-minutes-head";state.className="plc-minutes-state";state.dataset.state=row.status;meta.className="plc-minutes-date";
   const identity=n("div");identity.className="plc-minutes-identity";const metadata=n("div");metadata.className="plc-minutes-metadata";metadata.append(state,meta);identity.append(h,metadata);head.append(identity);
   statusNode=n("span");statusNode.className="plc-save-status";statusNode.setAttribute("role","status");
   const actions=n("div");actions.className="plc-workspace-actions plc-minutes-actions";
   const back=button("Minutes List",handleBack);back.className="secondary";actions.append(back,statusNode);
   let retry=null,dateInput=null,applyDate=null,datePanel=null,dateToggle=null;
   if(editable){
    const unit=getUnit(),generation=getGeneration(),viewStatus=statusNode;
    retry=button("Retry Save",()=>void writer.retry());retry.className="secondary";retry.hidden=true;actions.append(retry);
    if(['draft','returned'].includes(row.status)){
     datePanel=n("div");datePanel.className="plc-minutes-date-panel";datePanel.id="plc-minutes-date-panel";datePanel.hidden=true;
     dateToggle=button("Change date",()=>{datePanel.hidden=!datePanel.hidden;dateToggle.setAttribute("aria-expanded",String(!datePanel.hidden));if(!datePanel.hidden)dateInput.focus();});dateToggle.className="secondary plc-date-toggle";dateToggle.setAttribute("aria-expanded","false");dateToggle.setAttribute("aria-controls",datePanel.id);
     const dateField=n("label");dateField.className="plc-picker-field";dateField.append(n("span","Correct meeting date"));
     dateInput=n("input");dateInput.type="date";dateInput.min="2000-01-01";dateInput.max="2100-12-31";dateInput.value=meetingDate;dateInput.required=true;dateInput.setAttribute("aria-label","Correct meeting date");dateField.append(dateInput);
     applyDate=button("Update date",()=>{
      if(!dateInput.checkValidity()||dateInput.value===meetingDate)return;
      meetingDate=dateInput.value;dateInput.disabled=true;applyDate.disabled=true;queueMinutesEdit();
      void loadAttendance(row.id,record.status,record.version);
      void writer.flush();
     });applyDate.className="secondary";applyDate.disabled=true;
     dateInput.addEventListener("input",()=>{applyDate.disabled=!dateInput.checkValidity()||dateInput.value===meetingDate;});
     metadata.append(dateToggle);datePanel.append(dateField,applyDate);
    }
    const ownWriter=root.BasecampPlcAutosave.create({onStatus:(text,state)=>{viewStatus.textContent=text;viewStatus.dataset.state=state;retry.hidden=state!=="error";},save:async(payload,version)=>{
     const previousDate=record?.meeting_date;
     const data=await rpc("save_structured_plc_minutes",{p_unit_id:unit,p_id:row.id,p_agenda_id:row.agenda_id,p_meeting_date:payload.meetingDate,p_content:payload.content,p_expected_version:version});
     if(active&&writer===ownWriter&&record?.id===row.id&&getUnit()===unit&&getGeneration()===generation){
      record=data;meta.textContent=data.meeting_date;
      if(dateInput&&meetingDate===data.meeting_date){dateInput.disabled=false;applyDate.disabled=!dateInput.checkValidity()||dateInput.value===meetingDate;}
      if(previousDate!==data.meeting_date){if(datePanel&&meetingDate===data.meeting_date){const returnFocus=datePanel.contains(document.activeElement);datePanel.hidden=true;dateToggle.setAttribute("aria-expanded","false");if(returnFocus)dateToggle.focus();}void loadAttendance(data.id,data.status,data.version);void loadReports(data.id,data.status,data.version);void loadChecklist(data.id);}
     }
     return data;
    }});writer=ownWriter;writer.initialize({content:model,meetingDate},row.version);
   }
   head.append(actions);if(datePanel)head.append(datePanel);const warnings=agendaReview(row);
   editorNode=n("div");editorNode.className="plc-minutes-editor";root.BasecampPlcMinutesEditor.render(editorNode,model,{editable,onChange:queueMinutesEdit,onViewReport:(id,target)=>void viewReport(id,target)});
   const bottom=n("div");bottom.className="plc-workspace-submit";
   if(editable&&['draft','returned'].includes(row.status))bottom.append(button("Submit for SPL Approval",()=>void transition("submit")));
   if(role.can_review&&row.status==='submitted'){bottom.append(button("Approve",()=>void transition("approve")),button("Return",()=>void transition("return")));}
   if(role.can_reopen&&row.status==='approved')bottom.append(button("Reopen",()=>void transition("reopen")));
   const documentView=n("div");documentView.className="plc-minutes-view";documentView.append(head,warnings,editorNode,bottom);host.replaceChildren(documentView);
   void loadAttendance(row.id,row.status,row.version);
   void loadReports(row.id,row.status,row.version);
   void loadChecklist(row.id);
   if(row.status==='approved')void loadArchiveStatus(row.id,bottom);
   else reportTimer=setInterval(()=>{
    if(active&&record?.id===row.id&&record.status!=='approved'&&!document.hidden){if(['draft','returned'].includes(record.status))void loadAttendance(record.id,record.status,record.version);void loadReports(record.id,record.status,record.version);void loadChecklist(record.id);}
   },60000);
   if(editable&&record.agenda_id&&['draft','returned'].includes(record.status)){
    void refreshAgenda();refreshTimer=setInterval(()=>void refreshAgenda(),300000);
   }
  }
  async function loadAttendance(id,state,version){
   const request=++attendanceRequest,unit=getUnit(),generation=getGeneration(),editor=editorNode,date=record?.meeting_date;
   const current=()=>request===attendanceRequest&&active&&record?.id===id&&record.status===state&&record.meeting_date===date&&editorNode===editor&&unit===getUnit()&&generation===getGeneration();
   const live=['draft','returned'].includes(state);
   function paint(data){
    if(!current())return;
    const target=editor.querySelector('.plc-structured-section[data-section="attendance"]');if(!target)return;
    const previous=target.querySelector(".plc-attendance-summary"),open=previous?.querySelector("details")?.open;
    const display=n("div");display.className="plc-attendance-summary";
    if(!data?.available){
     display.append(n("p",data?.reason||"Attendance snapshot is unavailable."));
     if(live&&data?.reason==="No PLC attendance sheet is recorded.")display.append(n("p","Check that the actual meeting date is "+date+" and that a saved Attendance sheet uses the PLC activity type."));
    }else{
     const cards=n("div");cards.className="plc-attendance-cards";
     for(const [label,value] of [["Present",data.present],["Absent",data.absent],["Attendance",data.percentage===null?"—":`${data.percentage}%`]]){const card=n("div");card.append(n("strong",String(value)),n("span",label));cards.append(card);}display.append(cards);
     const detail=n("details");detail.open=!!open;detail.append(n("summary",`View attendance${data.unmarked?` · ${data.unmarked} unmarked`:""}`));
     for(const person of data.roster||[])detail.append(n("p",`${person.display_name||"Scout"} · ${person.patrol_name||"Unassigned"} · ${person.status||"unmarked"}`));display.append(detail);
    }
    if(live&&meetingDate===date){const refresh=button("Refresh attendance",()=>void loadAttendance(record.id,record.status,record.version));refresh.className="secondary";display.append(refresh);}
    if(previous)previous.replaceWith(display);else target.insertBefore(display,target.children[1]||null);
   }
   if(live&&meetingDate!==date){paint({available:false,reason:"Saving the corrected meeting date before loading attendance…"});return;}
   try{
    let data;
    if(['submitted','approved'].includes(state)){
     const history=await rpc("get_structured_plc_minutes_history",{p_unit_id:unit,p_id:id});
     data=history.find(r=>r.version===version)?.snapshot?.attendance_data;
    }else data=await rpc("get_plc_meeting_attendance_data",{p_unit_id:unit,p_minutes_id:id});
    if(live&&meetingDate!==date)return;
    paint(data);
   }catch{
    if(live&&meetingDate!==date)return;
    paint({available:false,reason:"Attendance could not be loaded. Refresh attendance or reopen these minutes to try again."});
   }
  }
  async function loadChecklist(id){
   const editor=editorNode,unit=getUnit(),generation=getGeneration();
   try{
    const data=await rpc("get_plc_report_checklist",{p_unit_id:unit,p_minutes_id:id});
    if(!data||!active||record?.id!==id||editorNode!==editor||unit!==getUnit()||generation!==getGeneration())return;
    const target=editor.querySelectorAll(".plc-structured-section")[2];if(!target)return;
    const existing=target.querySelector(".plc-report-checklist");
    const detail=existing||n("details");detail.className="plc-report-checklist";
    const positions=data.positions||[],submitted=positions.filter(p=>p.submitted).length;
    detail.replaceChildren(n("summary",data.archived?"Report deadline: "+data.due_on:submitted+"/"+positions.length+" expected reports submitted · due "+data.due_on));
    for(const p of positions)detail.append(n("p",[p.owner_name,p.patrol_name,p.position_code.replaceAll("-"," "),p.submitted?(p.after_deadline?"Submitted after deadline":"Submitted"):"Not submitted"].filter(Boolean).join(" · ")));
    if(!existing)target.insertBefore(detail,target.children[1]||null);
   }catch{/* Reports remain readable if checklist is unavailable. */}
  }
  async function loadArchiveStatus(id,target){
   try{
    const jobs=await rpc("get_plc_archive_status",{p_unit_id:getUnit(),p_minutes_id:id});
    if(!active||record?.id!==id)return;
    const section=n("div");section.append(n("p","PDF archive"));
    for(const job of jobs){
     const line=n("p",`${job.kind} · revision ${job.revision} · ${job.state} `);
     if(job.state==='complete'&&/^[A-Za-z0-9_-]{10,150}$/.test(job.file_id||"")){const link=n("a","Open PDF");link.href=`https://drive.google.com/file/d/${job.file_id}/view`;link.target="_blank";link.rel="noopener noreferrer";line.append(link);}
     section.append(line);
    }
    if(!jobs.length)section.append(n("p","No archive job found."));target.append(section);
   }catch{if(active&&record?.id===id)target.append(n("p","Archive status unavailable."));}
  }
  async function loadReports(id,state,version){
   const request=++reportRequest,unit=getUnit(),generation=getGeneration(),editor=editorNode;
   const current=()=>request===reportRequest&&active&&record?.id===id&&record.status===state&&editorNode===editor&&unit===getUnit()&&generation===getGeneration();
   try{
    const [reports,checklist,patrolAccess,troopData,equipmentData,history]=await Promise.all([
     rpc(state==='approved'?"get_structured_plc_report_snapshots":"get_structured_plc_reports",state==='approved'?{p_unit_id:unit,p_minutes_id:id,p_minutes_version:version}:{p_unit_id:unit,p_minutes_id:id}),
     state==='approved'?Promise.resolve(null):rpc("get_plc_report_checklist",{p_unit_id:unit,p_minutes_id:id}).catch(()=>null),
     state==='approved'?Promise.resolve(null):rpc("get_toolbox_meal_access",{p_unit_id:unit}).catch(()=>null),
     state==='approved'?Promise.resolve(null):rpc("get_plc_participation_data",{p_unit_id:unit,p_minutes_id:id,p_patrol_id:null}).catch(()=>null),
     state==='approved'?Promise.resolve(null):rpc("get_plc_equipment_data",{p_unit_id:unit,p_minutes_id:id}).catch(()=>null),
     state==='approved'?rpc("get_structured_plc_minutes_history",{p_unit_id:unit,p_id:id}).catch(()=>null):Promise.resolve(null)
    ]);
    if(!current()||!Array.isArray(reports))return;
    const targets=editor.querySelectorAll(".plc-structured-section"),main=targets[2],spl=targets[7];if(!main||!spl)return;
    const grouped=root.BasecampPlcReportModel.groupSubmittedReports(reports);
    const expected=Array.isArray(checklist?.positions)?checklist.positions:null;
    const patrolItems=(model.sections?.reports?.items||[]).filter(x=>x.kind==="patrol-discussion"&&typeof x.patrolId==="string");
    const captured=Array.isArray(history)?history.find(r=>r.version===version&&r.action==="approve")?.snapshot?.leadership_data:null;
    const patrols=new Map();
    for(const p of captured?.patrols||[])if(typeof p.id==="string"&&typeof p.name==="string")patrols.set(p.id,p.name);
    for(const p of patrolAccess?.patrols||[])if(p?.active===true&&typeof p.id==="string"&&typeof p.name==="string")patrols.set(p.id,p.name);
    // Scribes can read PLC participation without necessarily having access to
    // every patrol's menu planner. Resolve only expected, unambiguous patrol
    // names from the already-authorized PLC roster; never invent an ID.
    const missingNames=new Set((expected||[]).filter(p=>p.position_code==="patrol-leader"&&p.patrol_name&&!Array.from(patrols.values()).includes(p.patrol_name)&&!grouped.patrol.some(r=>r.patrol_name===p.patrol_name)).map(p=>p.patrol_name));
    if(state!=="approved"&&missingNames.size){
     const participation=troopData;
     for(const name of missingNames){
      const ids=new Set((participation?.individuals||[]).filter(p=>p.patrol_name===name&&typeof p.patrol_id==="string"&&/^[0-9a-f-]{36}$/i.test(p.patrol_id)).map(p=>p.patrol_id));
      if(ids.size===1){const patrolId=[...ids][0];if(!patrols.has(patrolId))patrols.set(patrolId,name);}
     }
    }
    // Retain captured discussion notes if a patrol has since been renamed or retired.
    for(const item of patrolItems)if(!patrols.has(item.patrolId))patrols.set(item.patrolId,item.patrolName||"Recorded patrol");
    for(const [patrolId,name] of patrols){
     if(grouped.patrol.some(r=>r.patrol_id===patrolId))continue;
     const match=expected?.filter(p=>p.position_code==="patrol-leader"&&p.patrol_name===name)||[];
     const pendingStatus=state==="approved"?"No report captured":!expected?"Report status unavailable":match.some(p=>p.submitted)?"Report not available":match.length?"Not Submitted":"No report expected";
     grouped.patrol.push({id:"pending-"+patrolId,patrol_id:patrolId,patrol_name:name,position_code:"patrol-leader",pending:true,pendingStatus});
    }
    // The checklist is already authorized for minutes viewers. If patrol roster
    // access is restricted, still show the expected report names without
    // manufacturing identifiers or attaching notes to a display name.
    for(const p of expected||[]){
     if(p.position_code!=="patrol-leader"||!p.patrol_name)continue;
     if(grouped.patrol.some(r=>r.patrol_name===p.patrol_name))continue;
     grouped.patrol.push({id:"checklist-"+grouped.patrol.length,patrol_name:p.patrol_name,position_code:"patrol-leader",pending:true,pendingStatus:p.submitted?"Report not available":"Not Submitted"});
    }
    // Automatic data is independent of submitted answers. These UI-only rows
    // never create report records or change checklist/submission status.
    for(const [key,position,name] of [["aspl","assistant-senior-patrol-leader","ASPL"],["spl","senior-patrol-leader","SPL"],["quartermaster","quartermaster","Quartermaster"]]){
     if(grouped[key].length)continue;
     const match=expected?.filter(p=>p.position_code===position)||[];
     grouped[key].push({id:"pending-"+key,position_code:position,owner_name:name,pending:true,pendingStatus:state==="approved"?"No report captured":!expected?"Report status unavailable":match.some(p=>p.submitted)?"Report not available":match.length?"Not Submitted":"No report expected"});
    }
    grouped.patrol.sort((a,b)=>String(a.patrol_name||a.owner_name||"").localeCompare(String(b.patrol_name||b.owner_name||"")));
    const patrolIds=[...new Set(grouped.patrol.map(r=>r.patrol_id).filter(p=>typeof p==="string"&&/^[0-9a-f-]{36}$/i.test(p)))];
    const patrolData=new Map(state==="approved"?(captured?.patrols||[]).map(p=>[p.id,p.data]):await Promise.all(patrolIds.map(async patrolId=>[patrolId,await rpc("get_plc_participation_data",{p_unit_id:unit,p_minutes_id:id,p_patrol_id:patrolId}).catch(()=>null)])));
    if(!current())return;
    function automaticKey(report){
     if(report.position_code==="patrol-leader")return report.patrol_id?"patrol:"+report.patrol_id:"";
     if(["senior-patrol-leader","assistant-senior-patrol-leader"].includes(report.position_code))return report.position_code;
     if(report.position_code==="quartermaster")return "quartermaster";
     return "";
    }
    function automaticData(report){
     const key=automaticKey(report);
     if(!key)return null;
     if(key==="quartermaster")return state==="approved"?(captured?.equipment||report.equipment_data||null):equipmentData;
     if(key.startsWith("patrol:"))return patrolData.get(report.patrol_id)||(state==="approved"?report.participation_data||null:null);
     return state==="approved"?(captured?.troop||report.participation_data||null):troopData;
    }
    function paintAutomatic(group,entries){
     for(const report of entries){
      const line=Array.from(group.querySelectorAll("[data-report-id]")).find(e=>e.dataset.reportId===report.id),panel=line?.querySelector(".plc-auto-data");
      if(!panel)continue;
      const key=automaticKey(report),data=automaticData(report);
      // A changed capture timestamp alone should not rebuild the expanded
      // inventory detail or steal keyboard focus from a reader.
      const signature=JSON.stringify(key==="quartermaster"&&data?{...data,as_of:null}:data);
      if(panel.dataset.signature===signature)continue;
      if(panel.contains(document.activeElement))continue;
      const openDetails=new Set(Array.from(panel.querySelectorAll("details[open]>summary"),e=>e.textContent));
      if(data){if(key==="quartermaster")paintEquipment(panel,data);else paintParticipation(panel,data);}
      else panel.replaceChildren(n("p",state==="approved"?"Automatic data was not captured when these minutes were approved.":"Automatic data unavailable for this role or patrol."));
      for(const summary of panel.querySelectorAll("details>summary"))if(openDetails.has(summary.textContent))summary.parentElement.open=true;
      panel.dataset.signature=signature;
     }
    }
    const specs=[["aspl","ASPL Report",main],["general","Other Leadership Reports",main],["patrol","Patrol Reports",main],["quartermaster","Quartermaster Report",main],["spl","SPL Report",spl]];
    for(const [key,title,target] of specs){
     const entries=grouped[key],signature=JSON.stringify(entries);
     let group=target.querySelector('[data-report-group="'+key+'"]');
     if(group?.dataset.signature===signature){paintAutomatic(group,entries);continue;}
     // Do not remove the input that the scribe is currently typing into.
     if(group?.contains(document.activeElement)&&document.activeElement.tagName==="TEXTAREA")continue;
     const open=new Set(Array.from(group?.querySelectorAll('.plc-report-toggle[aria-expanded="true"]')||[],b=>{const line=b.closest("[data-report-id]");return line?.dataset.autoKey||line?.dataset.reportId;}));
     if(!group){group=n("div");group.dataset.reportGroup=key;group.className="plc-report-group";
      const before=key==="aspl"?target.querySelector(".plc-section-label"):target.querySelector(".plc-agenda-context");
      target.insertBefore(group,before||null);
     }
     group.dataset.signature=signature;const groupHeading=n("h3",title);group.replaceChildren(groupHeading);
     if(!entries.length){group.classList.add("plc-report-empty");const empty=n("span","No submitted reports yet.");empty.className="plc-report-empty-note";group.append(empty);}else group.classList.remove("plc-report-empty");
     const patrolNoteShown=new Set();let qmNotesShown=false;
     for(const report of entries){
      const line=n("div"),label=n("span",report.position_code==="patrol-leader"?(report.patrol_name||report.participation_data?.individuals?.find(p=>p.patrol_name)?.patrol_name||report.owner_name||"Patrol Leader"):`${report.owner_name||"Scout"} — ${report.position_code.replaceAll("-"," ")}`),detail=n("div");
      const key=automaticKey(report);
      if(report.pending&&report.position_code!=="patrol-leader")label.textContent=report.owner_name;
      line.dataset.reportId=report.id;line.dataset.autoKey=key;line.className="plc-report-inline";detail.className="plc-report-detail";detail.hidden=!open.has(key||report.id);
      if(report.patrol_id)line.dataset.patrolId=report.patrol_id;
      function appendPatrolNotes(){
       const patrolId=report.patrol_id,name=report.patrol_name||label.textContent;
       if(!patrolId||patrolNoteShown.has(patrolId))return false;
       patrolNoteShown.add(patrolId);
       const items=model.sections.reports.items;
       const existing=items.find(x=>x.kind==="patrol-discussion"&&x.patrolId===patrolId);
       const legacyNotes=!report.pending&&Object.hasOwn(model.reportNotes||{},report.id);
       if(legacyNotes&&!existing)return false;
       const field=n("textarea");field.rows=2;field.value=existing?.note||"";field.disabled=!mayEdit();field.placeholder=mayEdit()?"Additional notes…":"";
       field.setAttribute("aria-label",name+" patrol discussion notes");
       field.addEventListener("input",()=>{
        let item=items.find(x=>x.kind==="patrol-discussion"&&x.patrolId===patrolId);
        if(!item){if(!field.value.trim())return;item={id:crypto.randomUUID(),text:"Patrol discussion — "+name,note:"",source:"manual",kind:"patrol-discussion",patrolId,patrolName:name};items.push(item);}
        item.note=field.value;queueMinutesEdit();
       });
       line.append(field);return true;
      }
      if(key){
       const panel=n("div");panel.className="plc-auto-data";panel.append(n("p","Loading automatic data…"));detail.append(panel);
      }
      const questions=report.questions||root.BasecampPlcReportModel.templateFor(report.position_code).questions;
      if(report.pending){
       detail.append(n("h4","Leader's report"),n("p",state==="approved"?"No report was captured when these minutes were approved.":report.pendingStatus+". Responses appear here after submission."));
      }else{
       if(key)detail.append(n("h4","Leader's submitted report"));
       (report.answers||[]).forEach((answer,i)=>{detail.append(n("strong",questions[i]||"Response"),n("p",answer.nothingToReport?"Nothing to Report":answer.text||""));});
      }
      const control=n("div");control.className="plc-report-controls";
      if(report.pending){const status=n("span",report.pendingStatus);status.className="plc-report-pending";control.append(status);}
      const closedLabel=report.pending?"View Data":"View Report",openLabel=report.pending?"Hide Data":"Hide Report";
      const toggle=button(detail.hidden?closedLabel:openLabel,()=>{
       detail.hidden=!detail.hidden;toggle.textContent=detail.hidden?closedLabel:openLabel;toggle.setAttribute("aria-expanded",String(!detail.hidden));
      });
      toggle.className="plc-report-toggle";toggle.setAttribute("aria-expanded",String(!detail.hidden));
      line.append(label);
      if(!report.pending||key){control.append(toggle);}
      line.append(control);
      const hasPatrolNotes=report.position_code==="patrol-leader"&&appendPatrolNotes();
      function appendReportNotes(noteKey,aria,legacy=false){
       model.reportNotes??={};const notes=n("textarea");notes.value=model.reportNotes[noteKey]||"";notes.rows=2;notes.disabled=!mayEdit();notes.placeholder=mayEdit()?"Additional notes…":"";notes.setAttribute("aria-label",aria);
       notes.addEventListener("input",()=>{model.reportNotes[noteKey]=notes.value;queueMinutesEdit();});
       if(legacy)notes.className="plc-legacy-report-note";line.append(notes);
      }
      if(report.position_code==="quartermaster"){
       const shared="quartermaster-discussion",notes=model.reportNotes||{},legacy=!report.pending&&Object.hasOwn(notes,report.id);
       const noteKey=!qmNotesShown&&(!legacy||Object.hasOwn(notes,shared))?shared:report.id;
       appendReportNotes(noteKey,"quartermaster additional notes");qmNotesShown=true;
       if(legacy&&noteKey!==report.id)appendReportNotes(report.id,"quartermaster previously recorded notes",true);
      }else if(!report.pending&&report.position_code==="patrol-leader"&&(!hasPatrolNotes||Object.hasOwn(model.reportNotes||{},report.id))){
       appendReportNotes(report.id,"patrol leader additional notes",hasPatrolNotes);
      }else if(!hasPatrolNotes){
       const placeholder=n("span","");placeholder.className="plc-report-note-placeholder";line.append(placeholder);
      }
      line.append(detail);group.append(line);
     }
     paintAutomatic(group,entries);
    }
    main.querySelector(".plc-report-refresh-error")?.remove();
   }catch{
    if(current()){
     const target=editor.querySelectorAll(".plc-structured-section")[2];
     if(target&&!target.querySelector(".plc-report-refresh-error")){const message=n("p","Reports could not be refreshed. Existing notes are unchanged.");message.className="plc-report-refresh-error";target.append(message);}
    }
   }
  }
  let refreshing=false;
  async function refreshAgenda(){
   if(refreshing||!record?.agenda_id||!writer||meetingDate!==record.meeting_date||!model?.agendaYear||todayKey()>record.meeting_date||!['draft','returned'].includes(record.status))return false;
   if(editorNode?.contains(document.activeElement)&&['TEXTAREA','INPUT'].includes(document.activeElement.tagName))return false;
   const id=record.id,unit=getUnit();refreshing=true;
   try{
    const result=await client.functions.invoke("plc-agendas",{body:{unit_id:unit,action:"document",year:model.agendaYear,document_id:record.agenda_id}});
    if(result.error||!result.data?.grouped||!active||record?.id!==id||getUnit()!==unit||meetingDate!==record.meeting_date||todayKey()>record.meeting_date||!['draft','returned'].includes(record.status))return false;
    if(editorNode?.contains(document.activeElement)&&['TEXTAREA','INPUT'].includes(document.activeElement.tagName))return false;
    const incoming=[];
    for(const section of result.data.grouped.sections)if(section.key!=="unclassified")for(const block of section.blocks)incoming.push({key:section.key,block});
    const old=[];for(const [key,section] of Object.entries(model.sections||{}))for(const item of section.items||[])if(item.source==="agenda")old.push({key,item});
    const identity=(key,text)=>JSON.stringify([key,text]);
    const count=(items,get)=>{const m=new Map();for(const x of items){const k=get(x);m.set(k,(m.get(k)||0)+1);}return m;};
    const previous=count(old,x=>identity(x.key,x.item.text)),next=count(incoming,x=>identity(x.key,x.block.text));
    if([...next].some(([k,v])=>v>1||(previous.get(k)||0)>1)){statusNode.textContent="Agenda has repeated items; review the original before updating.";return false;}
    const removed=old.filter(x=>!next.has(identity(x.key,x.item.text)));
    const newItems=incoming.filter(x=>!previous.has(identity(x.key,x.block.text)));
    const reordered=JSON.stringify(old.map(x=>identity(x.key,x.item.text)))!==JSON.stringify(incoming.map(x=>identity(x.key,x.block.text)));
    const unclassified=result.data.grouped.sections.filter(s=>s.key==="unclassified").flatMap(s=>s.blocks);
    const warnings=[...(result.data.document?.warnings||[]),...(result.data.grouped.warnings||[])];
    if(!removed.length&&!newItems.length&&!reordered&&JSON.stringify(unclassified)===JSON.stringify(model.unclassified||[])&&JSON.stringify(warnings)===JSON.stringify(model.warnings||[]))return true;
    for(const entry of removed)if(String(entry.item.note||"").trim()){entry.item.source="retained-agenda";entry.item.text="[Original agenda item — removed or changed] "+entry.item.text;}
    const grouped={};for(const entry of incoming){
     const existing=old.find(x=>identity(x.key,x.item.text)===identity(entry.key,entry.block.text));
     (grouped[entry.key]??=[]).push(existing?existing.item:{id:crypto.randomUUID(),text:entry.block.text,note:"",source:"agenda",nestingLevel:entry.block.nestingLevel});
    }
    for(const [key,section] of Object.entries(model.sections||{}))section.items=[...(grouped[key]||[]),...(section.items||[]).filter(i=>i.source!=="agenda")];
    for(const [key,items] of Object.entries(grouped))if(!model.sections[key])model.sections[key]={items};
    model.warnings=warnings;
    model.unclassified=unclassified;
    const review=host.querySelector(".plc-import-review");if(review){const nextReview=agendaReview(record);nextReview.open=review.open;review.replaceWith(nextReview);}
    const expanded=new Map(Array.from(editorNode.querySelectorAll(".plc-structured-section"),section=>[section.dataset.section,section.open]));const contextOpen=editorNode.querySelector(".plc-agenda-context")?.open;
    queueMinutesEdit();root.BasecampPlcMinutesEditor.render(editorNode,model,{editable:true,onChange:queueMinutesEdit,onViewReport:(reportId,target)=>void viewReport(reportId,target)});
    for(const section of editorNode.querySelectorAll(".plc-structured-section"))if(expanded.has(section.dataset.section))section.open=expanded.get(section.dataset.section);const context=editorNode.querySelector(".plc-agenda-context");if(context&&contextOpen!==undefined)context.open=contextOpen;
    void loadAttendance(record.id,record.status,record.version);
    void loadReports(record.id,record.status,record.version);void loadChecklist(record.id);
    return true;
   }catch{if(active&&record?.id===id)statusNode.textContent="Agenda refresh failed; existing notes are unchanged.";return false;}
   finally{refreshing=false;}
  }
  async function transition(action){
   if(navigationBusy)return;navigationBusy=true;
   try{
   if(action==='submit'&&record.agenda_id&&model.agendaYear)await refreshAgenda();
   if(writer&&!await writer.flush())return;
   const comment=['return','reopen'].includes(action)?window.prompt("Comments (optional):",""):null;if(comment===null&&['return','reopen'].includes(action))return;
   const updated=await rpc("transition_structured_plc_minutes",{p_unit_id:getUnit(),p_id:record.id,p_expected_version:record.version,p_action:action,p_comment:comment});show(updated);}
   catch{window.alert("The action could not be completed. Refresh and try again.");}
   finally{navigationBusy=false;}
  }
  async function viewReport(id,target){
   try{const reports=await rpc("get_structured_plc_reports",{p_unit_id:getUnit(),p_minutes_id:record.id});const report=reports.find(r=>r.id===id);if(!report)throw Error();const text=n("pre",report.answers.map(a=>a.nothingToReport?"Nothing to Report":a.text).join("\n\n"));target.append(text);}
   catch{target.append(n("span","Report unavailable."));}
  }
  window.addEventListener("beforeunload",event=>{if(active&&!showLegacy&&writer?.isDirty()){event.preventDefault();event.returnValue="";}});
  return {open,openReports,close:reset,reset,canLeave,handleBack};
 };
})(window);
