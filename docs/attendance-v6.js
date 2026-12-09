"use strict";
window.BasecampAttendanceRules={
 defaultTitle(events,now=Date.now(),fallback="Troop Meeting"){
  if(!Array.isArray(events)||!Number.isFinite(now))return fallback;
  const candidates=events.flatMap(event=>{
   if(!event||typeof event.title!=="string")return [];
   const title=event.title.trim(),start=Date.parse(event.starts_at),end=Date.parse(event.ends_at);
   if(!title||/[\u0000-\u001f\u007f]/.test(title)||!Number.isFinite(start)||!Number.isFinite(end)||end<start)return [];
   const ahead=start-now,active=start<=now&&end>now;
   // All-day activities have no scheduled clock time: use only while active.
   if(event.all_day)return active?[{title,start,priority:2}]:[];
   if(ahead>=0&&ahead<=30*60*1000)return [{title,start,priority:0}];
   return active?[{title,start,priority:1}]:[];
  });
  candidates.sort((a,b)=>a.priority-b.priority||(a.priority===0?a.start-b.start:b.start-a.start)||a.title.localeCompare(b.title));
  return candidates.length?candidates[0].title.slice(0,160).trim():fallback;
 },
 async readCalendarEvents(client,unit,sources){
  try{
   if(!unit||!sources)return [];
   const visibility=await sources.readVisibility(client,unit);
   if(!visibility)return [];
   const readBand=async()=>{try{const {data,error}=await client.from("toolbox_band_events").select("events,refreshed_at").eq("unit_id",unit).maybeSingle();return error?null:data;}catch{return null;}};
   const [band,google,scoutbook]=await Promise.all([
    visibility.band?readBand():null,
    visibility.google?sources.readGoogle(client,unit):null,
    visibility.scoutbook?sources.readScoutbook(client,unit):null
   ]);
   return sources.merge(band?.events,google?.events,scoutbook?.events,visibility);
  }catch{return [];}
 },
 saveState({busy,editing,recorded,dirty}){
  if(busy&&editing)return {label:"Saving Attendance…",disabled:true,recorded:false};
  if(editing&&recorded&&!dirty)return {label:"Attendance Recorded",disabled:true,recorded:true};
  return {label:"Save Attendance",disabled:busy||!editing,recorded:false};
 }
};
window.createBasecampAttendance=function({client,el,message,getUnit,getGeneration,todayKey}){
 let types=[];
 const typeName=code=>types.find(t=>t.code===code)?.name||"Unknown activity type";
 const labels={unmarked:"Not marked",present:"Present",absent:"Absent",excused:"Excused"};
 const table="toolbox_attendance",pageSize=50;
 const form=el("attendance-form"),list=el("attendance-list"),roster=el("attendance-roster");
 let seq=0,active=false,ready=false,busy=false,record=null,rows=[],baseline=null,offset=0,hasMore=false;
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const status=(text,error=false)=>message("attendance-status",text,error);
 const filters=window.createBasecampAttendanceHistoryFilters({el,prefix:"attendance-history",onApply:()=>void loadPage(),onError:s=>status(s,true)});
 const valid=(call,unit,ticket)=>active&&call===seq&&unit===getUnit()&&ticket===getGeneration();
 const fields=()=>[el("attendance-date").value,el("attendance-type").value,el("attendance-title").value];
 const snapshot=()=>JSON.stringify([fields(),rows.map(r=>[r.member_id,r.status])]);
 const dirty=()=>baseline!==null&&snapshot()!==baseline;
 function canLeave(){return !busy&&(!dirty()||window.confirm("Discard unsaved attendance changes?"));}
 function syncSaveButton(){
  const button=el("attendance-save"),prior=button.dataset.recorded==="true";
  const next=window.BasecampAttendanceRules.saveState({busy,editing:!form.hidden,recorded:!!record?.id,dirty:dirty()});
  button.textContent=next.label;button.disabled=next.disabled;button.dataset.recorded=String(next.recorded);
  if(prior&&!busy&&!next.recorded&&!form.hidden)status("");
 }
 function controls(){
  const editing=!form.hidden;
  el("attendance-new").hidden=!ready||editing||!types.some(t=>t.active);
  el("attendance-new").disabled=busy;
  el("attendance-refresh").hidden=editing;
  el("attendance-refresh").disabled=busy;
  el("attendance-more").hidden=!hasMore||editing;
  el("attendance-more").disabled=busy;
  filters.controls(busy||!ready||editing);
  for(const c of form.querySelectorAll("button,select,input"))c.disabled=busy;
  for(const c of list.querySelectorAll("button"))c.disabled=busy;
  syncSaveButton();
 }
 function clearEditor(){
  record=null;rows=[];baseline=null;form.reset();roster.replaceChildren();form.hidden=true;
  el("attendance-totals").textContent="";
  window.BasecampSubmissionAttribution.paint(el("attendance-submission-attribution"),null);
 }
 function reset(){
  seq++;active=false;ready=false;busy=false;offset=0;hasMore=false;types=[];filters.reset();el("attendance-type").replaceChildren();clearEditor();list.replaceChildren();
  el("attendance-archive").hidden=true;status("");controls();
 }
 function tally(){
  const count={present:0,absent:0,excused:0,unmarked:0};
  for(const r of rows)count[r.status]++;
  el("attendance-totals").textContent=rows.length+" Scouts · "+count.present+" present · "+count.absent+" absent · "+count.excused+" excused · "+count.unmarked+" not marked";
 }
 function checkedRoster(value){
  if(!Array.isArray(value)||value.length>500)throw Error("Invalid roster");
  const seen=new Set();
  return value.map(r=>{
   if(!r||typeof r.member_id!=="string"||seen.has(r.member_id)||typeof r.display_name!=="string"||typeof r.patrol_name!=="string"||!Object.hasOwn(labels,r.status))throw Error("Invalid roster");
   seen.add(r.member_id);return {...r};
  });
 }
 function renderRoster(){
  roster.replaceChildren();
  const groups=new Map();
  for(const r of rows){
   const k=r.patrol_id||"unassigned";if(!groups.has(k))groups.set(k,{name:r.patrol_name,rows:[]});groups.get(k).rows.push(r);
  }
  const sections=[...groups.values()].sort((a,b)=>Number(a.name==="Unassigned")-Number(b.name==="Unassigned")||a.name.localeCompare(b.name));
  for(const group of sections){
   const section=node("section","attendance-patrol"),head=node("div","attendance-patrol-head");
   head.append(node("h3","",group.name+" ("+group.rows.length+")"));
   const all=node("button","secondary attendance-small-button","Mark unmarked present");all.type="button";
   all.addEventListener("click",()=>{if(busy)return;for(const r of group.rows)if(r.status==="unmarked")r.status="present";renderRoster();});
   head.append(all);section.append(head);
   for(const r of group.rows){
    const line=node("div","attendance-scout-row"),name=node("label","",r.display_name),select=node("select");
    select.id="attendance-status-"+r.member_id;name.htmlFor=select.id;
    for(const [key,label] of Object.entries(labels))select.append(new Option(label,key));
    select.value=r.status;select.dataset.status=r.status;
    select.addEventListener("change",()=>{if(busy)return;r.status=select.value;select.dataset.status=r.status;tally();syncSaveButton();});
    line.append(name,select);section.append(line);
   }
   roster.append(section);
  }
  tally();controls();
 }
 function showEditor(saved,initialRows,events=[]){
  const checked=checkedRoster(initialRows);if(!checked.length){status("There are no active Scouts to record.",true);return;}
  record=saved;rows=checked;form.hidden=false;el("attendance-archive").hidden=true;
  el("attendance-date").value=saved?.event_date||todayKey();
  const choices=types.filter(t=>t.active||t.code===saved?.event_type);
  const selected=saved?.event_type||choices.find(t=>t.code==="troop-meeting")?.code||choices[0]?.code;
  if(!choices.some(t=>t.code===selected))throw Error("Activity type no longer available");
  el("attendance-type").replaceChildren(...choices.map(t=>new Option(t.name+(t.active?"":" (retired)"),t.code)));
  el("attendance-type").value=selected;
  el("attendance-title").value=saved?.title||window.BasecampAttendanceRules.defaultTitle(events,Date.now(),typeName(selected));
  el("attendance-editor-heading").textContent=saved?"Edit Attendance":"New Attendance";
  window.BasecampSubmissionAttribution.paint(el("attendance-submission-attribution"),saved);
  baseline=snapshot();renderRoster();status("");
 }
 function archiveRow(r){
  const row=node("div","attendance-archive-row"),info=node("div","attendance-archive-info");
  const attribution=node("small");window.BasecampSubmissionAttribution.paint(attribution,r);
  info.append(node("strong","",r.title),node("small","",r.event_date+" · "+typeName(r.event_type)),attribution);
  const b=node("button","secondary attendance-small-button","Open");b.type="button";b.disabled=busy;
  b.addEventListener("click",()=>void openRecord(r.id));row.append(info,b);return row;
 }
 async function loadPage(append=false){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Loading attendance...");
  try{
   const start=append?offset:0;
   if(!append){list.replaceChildren();offset=0;hasMore=false;filters.clearCount();controls();}
   const {data,error,count}=await window.BasecampSubmissionAttribution.select(columns=>
    filters.query(client.from(table).select(columns,{count:"exact"}).eq("unit_id",unit)).range(start,start+pageSize),
    "id,title,event_date,event_type");
   if(!valid(call,unit,ticket))return;if(error)throw error;
   const result=data||[],shown=result.slice(0,pageSize);
   if(!append)list.replaceChildren();
   for(const row of shown)list.append(archiveRow(row));
   if(!append&&!shown.length)list.append(node("p","small",filters.filtered()?"No attendance records match these filters.":"No attendance sheets yet. Select Take Attendance to begin."));
   offset=start+shown.length;hasMore=result.length>pageSize;filters.setCount(offset,count);status("");
  }catch{if(valid(call,unit,ticket))status("Unable to load attendance. Refresh to try again.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function open(){
  reset();active=true;const unit=getUnit(),ticket=getGeneration(),call=++seq;if(!unit)return;
  busy=true;controls();status("Checking attendance access...");
  try{
   let resultAccess=await client.rpc("can_edit_toolbox_attendance",{p_unit_id:unit});
   // Pages may precede the additive migration. Only a missing RPC permits the legacy fallback.
   if(resultAccess.error?.code==="PGRST202"||resultAccess.error?.code==="42883")resultAccess=await client.rpc("can_edit_toolbox_plc_minutes",{p_unit_id:unit});
   const {data,error}=resultAccess;
   if(!valid(call,unit,ticket))return;if(error)throw error;
   if(data!==true){status("Attendance is available to adult leaders, administrators, the assigned SPL, ASPL and Scribe.");return;}
   const result=await client.rpc("get_toolbox_attendance_types",{p_unit_id:unit});
   if(!valid(call,unit,ticket))return;if(result.error||!Array.isArray(result.data))throw result.error||Error("Invalid activity types");
   types=result.data;filters.setTypes(types);
   ready=true;el("attendance-archive").hidden=false;busy=false;controls();await loadPage();
  }catch{if(valid(call,unit,ticket))status("Attendance is not available yet. Refresh after the database update.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function startNew(){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Loading active Scout roster...");
  try{
   const [{data,error},events]=await Promise.all([
    client.rpc("get_toolbox_attendance_roster",{p_unit_id:unit}),
    window.BasecampAttendanceRules.readCalendarEvents(client,unit,window.BasecampEventSources)
   ]);
   if(!valid(call,unit,ticket))return;if(error)throw error;showEditor(null,data,events);
  }catch{if(valid(call,unit,ticket))status("Unable to load the Scout roster. Refresh or contact an administrator.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function openRecord(id){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Opening attendance...");
  try{
   const {data,error}=await window.BasecampSubmissionAttribution.select(columns=>
    client.from(table).select(columns).eq("unit_id",unit).eq("id",id).single(),
    "id,title,event_date,event_type,roster,version");
   if(!valid(call,unit,ticket))return;if(error||!data)throw error||Error("Missing record");showEditor(data,data.roster);
  }catch{if(valid(call,unit,ticket))status("Unable to open the saved attendance.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function save(event){
  event.preventDefault();if(!active||!ready||busy||form.hidden||!rows.length||(record?.id&&!dirty()))return;
  const [date,type,rawTitle]=fields(),title=rawTitle.trim();
  if(!date||!el("attendance-date").checkValidity()||!types.some(t=>t.code===type&&(t.active||record?.event_type===type))||!title||title.length>160){status("Enter a valid date, activity type and title.",true);return;}
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Saving attendance...");
  try{
   const {data,error}=await client.rpc("save_toolbox_attendance",{p_unit_id:unit,p_id:record?.id||null,p_event_date:date,p_event_type:type,p_title:title,p_statuses:Object.fromEntries(rows.map(r=>[r.member_id,r.status])),p_expected_version:record?.version||0});
   if(!valid(call,unit,ticket))return;
   if(error){
    const safe=["Attendance management access required","Attendance changed; reopen before saving","Roster changed or invalid statuses; reopen before saving","Attendance archive capacity reached","No active Scouts to record","Select an active activity type"];
    status(error.code==="23505"?"An attendance sheet already exists for that date, type and title. Open it from history or choose a different title.":safe.includes(error.message)?error.message+".":"Unable to save attendance. Refresh and check access before retrying.",true);return;
   }
   if(!data?.id)throw Error("Missing saved record");showEditor(data,data.roster);status("Attendance recorded successfully.");
  }catch{if(valid(call,unit,ticket))status("Save status uncertain. Return to history and verify before retrying.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 el("attendance-new").addEventListener("click",()=>void startNew());
 el("attendance-refresh").addEventListener("click",()=>{if(!busy)void (ready?loadPage():open());});
 el("attendance-more").addEventListener("click",()=>void loadPage(true));
 el("attendance-type").addEventListener("change",()=>{if(!record&&types.some(t=>t.name===el("attendance-title").value))el("attendance-title").value=typeName(el("attendance-type").value);});
 el("attendance-back").addEventListener("click",()=>{if(!canLeave())return;clearEditor();el("attendance-archive").hidden=false;controls();void loadPage();});
 form.addEventListener("input",syncSaveButton);
 form.addEventListener("change",syncSaveButton);
 form.addEventListener("submit",save);
 return {open,close:reset,reset,canLeave};
};
