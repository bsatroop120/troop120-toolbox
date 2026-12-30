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
 counts(rows){
  const count={present:0,absent:0,excused:0,unmarked:0};for(const r of rows)count[r.status]++;return count;
 },
 statuses(rows){return Object.fromEntries(rows.map(r=>[r.member_id,r.status==="unmarked"?"absent":r.status]));},
 saveState({busy,editing,recorded,dirty}){
  if(busy&&editing)return {label:"Saving Attendance…",disabled:true,recorded:false};
  if(editing&&recorded&&!dirty)return {label:"Attendance Recorded",disabled:true,recorded:true};
  return {label:"Save Attendance",disabled:busy||!editing,recorded:false};
 }
};
window.createBasecampAttendance=function({client,el,message,getUnit,getGeneration,todayKey,onSaved=()=>{},pageState}){
 let types=[];
 const typeName=code=>types.find(t=>t.code===code)?.name||"Unknown activity type";
 const labels={unmarked:"Not marked",present:"Present",absent:"Absent",excused:"Excused"};
 const table="toolbox_attendance",pageSize=50;
 const form=el("attendance-form"),list=el("attendance-list"),roster=el("attendance-roster");
 let seq=0,active=false,ready=false,busy=false,record=null,rows=[],baseline=null,offset=0,hasMore=false,matrix=false,canWrite=false,unitEdit=false,canManage=false;
 let adults=null,adultEnabled=false,adultRecorded=false,adultEdit=false;const adultSection=el("attendance-adult-section"),guestSection=el("attendance-guests");let guests=[],guestView=false,expanded=false;
 const rowWritable=r=>!matrix||r.can_edit===true;
 const canSave=()=>canWrite&&rows.some(rowWritable);
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const status=(text,error=false)=>message("attendance-status",text,error);
 const filters=window.createBasecampAttendanceHistoryFilters({el,prefix:"attendance-history",pageState,onApply:()=>void loadPage(),onError:s=>status(s,true)});
 const valid=(call,unit,ticket)=>active&&call===seq&&unit===getUnit()&&ticket===getGeneration();
 const fields=()=>[el("attendance-date").value,el("attendance-type").value,el("attendance-title").value];
 const snapshot=()=>JSON.stringify([fields(),rows.map(r=>[r.member_id,r.status]),adultEnabled?adults?.map(r=>[r.member_id,r.status]):null,guests.map(x=>x.trim()).filter(Boolean)]);
 const dirty=()=>baseline!==null&&snapshot()!==baseline;
 function canLeave(){return !busy&&(!dirty()||window.confirm("Discard unsaved attendance changes?"));}
 function syncSaveButton(){
  const button=el("attendance-save"),prior=button.dataset.recorded==="true";
  const next=window.BasecampAttendanceRules.saveState({busy,editing:!form.hidden&&canSave(),recorded:!!record?.id,dirty:dirty()||expanded});
  for(const b of [button,el("attendance-save-top")]){b.hidden=matrix&&!canSave();b.textContent=next.label;b.disabled=next.disabled;b.dataset.recorded=String(next.recorded);}
  if(prior&&!busy&&!next.recorded&&!form.hidden)status("");
 }
 function controls(){
  const editing=!form.hidden;
  if(active&&!el("leadership-attendance-content").hidden&&!el("leadership-reports-panel").hidden)el("leadership-center-back-label").textContent=editing?"Back to Attendance History":"Back to PLC & Leadership";
  el("attendance-new").hidden=!ready||!canWrite||editing||!types.some(t=>t.active);
  el("attendance-new").disabled=busy;
  el("attendance-refresh").hidden=editing;
  el("attendance-refresh").disabled=busy;
  el("attendance-more").hidden=!hasMore||editing;
  el("attendance-more").disabled=busy;
  filters.controls(busy||!ready||editing);
  for(const c of form.querySelectorAll("button,select,input"))c.disabled=busy;
  for(const c of adultSection.querySelectorAll("input,select,button"))c.disabled=busy||!adultEdit||(c.type==="checkbox"?adultRecorded:!adultEnabled);
  for(const c of guestSection.querySelectorAll("input,button"))c.disabled=busy||!adultEdit||(c.getAttribute("aria-label")==="Add guest"&&guests.length>=100);
  if(matrix){
   for(const id of ["attendance-date","attendance-type","attendance-title"])el(id).disabled=busy||!canWrite||!!record&&!unitEdit;
   for(const c of roster.querySelectorAll("[data-lp-locked]"))c.disabled=busy||c.dataset.lpLocked==="true";
  }
  el("attendance-delete").hidden=!matrix||!canManage||!record?.id||!editing;
  el("attendance-print").hidden=!editing;
  for(const c of list.querySelectorAll("button"))c.disabled=busy;
  syncSaveButton();
 }
 function clearEditor(){
  record=null;rows=[];baseline=null;adults=null;adultEnabled=false;adultRecorded=false;adultEdit=false;guests=[];guestView=false;expanded=false;guestSection.hidden=true;guestSection.replaceChildren();adultSection.hidden=true;adultSection.replaceChildren();form.reset();roster.replaceChildren();form.hidden=true;
  el("attendance-totals").textContent="";
  window.BasecampSubmissionAttribution.paint(el("attendance-submission-attribution"),null);
 }
 function reset(){
  seq++;active=false;ready=false;busy=false;offset=0;hasMore=false;matrix=false;canWrite=false;unitEdit=false;canManage=false;types=[];filters.reset();el("attendance-type").replaceChildren();clearEditor();list.replaceChildren();
  el("attendance-archive").hidden=true;status("");controls();
 }
 const countText=c=>c.present+" present · "+c.absent+" absent · "+c.excused+" excused"+(c.unmarked?" · "+c.unmarked+" not marked":"");
 function tally(){
  const scouts=window.BasecampAttendanceRules.counts(rows),adult=adultEnabled&&adults?window.BasecampAttendanceRules.counts(adults):null;
  el("attendance-totals").textContent=rows.length+" Scouts · "+countText(scouts);
  const guestCount=guests.filter(x=>x.trim()).length;
  el("attendance-combined").textContent="Scouts present: "+scouts.present+" · Adults present: "+(adult?adult.present:adults?"Not recorded":"Not available")+(guestView?" · Guests present: "+guestCount:"")+" · Total present: "+(scouts.present+(adult?.present||0)+guestCount)+(adult?"":" (adult attendance "+(adults?"not recorded":"not available")+")");
  const adultTotals=el("attendance-adult-totals");if(adultTotals)adultTotals.textContent=adult?adults.length+" adults · "+countText(adult):"Adult attendance not recorded";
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
   all.dataset.lpLocked=String(!group.rows.some(rowWritable));all.hidden=matrix&&!group.rows.some(rowWritable);
   all.addEventListener("click",()=>{if(busy)return;for(const r of group.rows)if(rowWritable(r)&&r.status==="unmarked")r.status="present";renderRoster();});
   head.append(all);section.append(head);
   for(const r of group.rows){
    const line=node("div","attendance-scout-row"),name=node("label","",r.display_name),select=node("select");
    select.id="attendance-status-"+r.member_id;name.htmlFor=select.id;
    for(const [key,label] of Object.entries(labels))select.append(new Option(label,key));
    select.value=r.status;select.dataset.status=r.status;select.dataset.lpLocked=String(!rowWritable(r));
    select.addEventListener("change",()=>{if(busy||!rowWritable(r))return;r.status=select.value;select.dataset.status=r.status;tally();syncSaveButton();});
    line.append(name,select);section.append(line);
   }
   roster.append(section);
  }
  tally();controls();
 }
 function renderAdults(){
  adultSection.replaceChildren();adultSection.hidden=!adults;if(!adults){tally();return;}
  adultSection.append(node("h3","attendance-section-heading","Adult Attendance"));
  if(adultEdit){
   const toggle=node("input");toggle.type="checkbox";toggle.checked=adultEnabled;toggle.disabled=busy||adultRecorded;
   const choice=node("label","attendance-adult-toggle");choice.append(toggle,node("span","","Record adult attendance"));adultSection.append(choice);
   toggle.addEventListener("change",()=>{if(busy||adultRecorded||!adultEdit)return;adultEnabled=toggle.checked;renderAdults();controls();});
  }
  const summary=node("div","attendance-adult-summary"),totals=node("p");totals.id="attendance-adult-totals";totals.setAttribute("aria-live","polite");summary.append(totals);
  if(adultEnabled&&adultEdit){const all=node("button","secondary attendance-small-button","Mark unmarked present");all.type="button";all.addEventListener("click",()=>{if(busy||!adultEdit)return;for(const r of adults)if(r.status==="unmarked")r.status="present";renderAdults();controls();});summary.append(all);}
  adultSection.append(summary);
  if(adultEnabled){
   const grid=node("div","attendance-adult-grid"),columns=Math.min(3,Math.max(1,adults.length));grid.style.setProperty("--adult-columns",columns);
   for(let i=0;i<columns;i++){
    const card=node("div","attendance-patrol"),first=Math.floor(i*adults.length/columns),last=Math.floor((i+1)*adults.length/columns);
    for(const r of adults.slice(first,last)){
     const line=node("div","attendance-scout-row"),label=node("label","",r.display_name),select=node("select");select.id="attendance-adult-"+r.member_id;label.htmlFor=select.id;
     for(const [k,t] of Object.entries(labels))select.append(new Option(t,k));select.value=r.status;select.dataset.status=r.status;select.disabled=busy||!adultEdit;
     select.addEventListener("change",()=>{if(busy||!adultEdit)return;r.status=select.value;select.dataset.status=r.status;tally();syncSaveButton();});line.append(label,select);card.append(line);
    }grid.append(card);
   }adultSection.append(grid);
  }tally();
 }
 function renderGuests(){
  guestSection.replaceChildren();guestSection.hidden=!guestView;if(!guestView)return;
  const head=node("div","attendance-guest-heading"),title=node("h3","attendance-section-heading","Guests");head.append(title);
  if(adultEdit){const add=node("button","secondary attendance-small-button","+");add.type="button";add.setAttribute("aria-label","Add guest");add.disabled=busy||guests.length>=100;add.addEventListener("click",()=>{if(busy||!adultEdit||guests.length>=100)return;guests.push("");renderGuests();guestSection.querySelectorAll("input")[guests.length-1]?.focus();});head.append(add);}
  guestSection.append(head);
  if(!guests.length)guestSection.append(node("p","small","No guests"));
  guests.forEach((name,i)=>{
   const row=node("div","attendance-guest-row"),input=node("input");input.type="text";input.maxLength=160;input.value=name;input.placeholder="Guest name";input.setAttribute("aria-label","Guest "+(i+1));input.disabled=busy||!adultEdit;
   input.addEventListener("input",()=>{if(busy||!adultEdit)return;guests[i]=input.value;tally();syncSaveButton();});row.append(input);
   if(adultEdit){const del=node("button","secondary attendance-small-button","×");del.type="button";del.setAttribute("aria-label","Remove guest "+(i+1));del.disabled=busy;del.addEventListener("click",()=>{if(busy||!adultEdit)return;guests.splice(i,1);renderGuests();tally();syncSaveButton();});row.append(del);}
   guestSection.append(row);
  });tally();
 }
 async function loadAdults(call,unit,ticket,data=null){
  if(!matrix){adults=null;renderAdults();return;}
  try{
   const a=data||await client.rpc("get_toolbox_attendance_adults",{p_unit_id:unit,p_id:record?.id||null}).then(r=>r.error?null:r.data);
   if(!valid(call,unit,ticket))return;
   if(!a||typeof a.recorded!=="boolean"||!Array.isArray(a.roster)||a.roster.some(r=>typeof r.member_id!=="string"||typeof r.display_name!=="string"||!Object.hasOwn(labels,r.status)))return;
   adults=a.roster.map(r=>({...r}));adultRecorded=a.recorded;adultEnabled=a.recorded;adultEdit=unitEdit&&a.can_edit===true;guestView=Array.isArray(a.guests)&&a.guests.every(x=>typeof x==="string");guests=guestView?[...a.guests]:[];expanded=expanded||(adultEnabled&&adultEdit&&a.roster_expanded===true);renderAdults();renderGuests();baseline=snapshot();
  }catch{}
 }
 function showEditor(saved,initialRows,events=[]){
  const checked=checkedRoster(initialRows);if(!checked.length){status("There are no active Scouts to record.",true);return;}
  record=saved;rows=checked;adults=null;adultEnabled=false;adultRecorded=false;adultEdit=false;guests=[];guestView=false;expanded=false;guestSection.hidden=true;guestSection.replaceChildren();adultSection.hidden=true;adultSection.replaceChildren();form.hidden=false;expanded=saved?.roster_expanded===true;el("attendance-archive").hidden=true;
  el("attendance-date").value=saved?.event_date||todayKey();
  const choices=types.filter(t=>t.active||t.code===saved?.event_type);
  const selected=saved?.event_type||choices.find(t=>t.code==="troop-meeting")?.code||choices[0]?.code;
  if(!choices.some(t=>t.code===selected))throw Error("Activity type no longer available");
  el("attendance-type").replaceChildren(...choices.map(t=>new Option(t.name+(t.active?"":" (retired)"),t.code)));
  el("attendance-type").value=selected;
  el("attendance-title").value=saved?.title||window.BasecampAttendanceRules.defaultTitle(events,Date.now(),typeName(selected));
  el("attendance-editor-heading").textContent=saved?(canSave()?"Edit Attendance":"View Attendance"):"New Attendance";
  window.BasecampSubmissionAttribution.paint(el("attendance-submission-attribution"),saved);
  baseline=snapshot();renderRoster();status("");
 }
 function archiveRow(r){
  const row=node("div","attendance-archive-row"),info=node("div","attendance-archive-info");
  const attribution=node("small");window.BasecampSubmissionAttribution.paint(attribution,r);
  info.append(node("strong","",r.title),node("small","",r.event_date+" · "+typeName(r.event_type)),attribution);
  const scout=r.scout_counts||(Array.isArray(r.roster)?window.BasecampAttendanceRules.counts(r.roster):null);if(scout){const adult=r.adult_counts,guest=r.guest_count;info.append(node("small","","Scouts: "+countText(scout)+(adult?" | Adults: "+countText(adult):" | Adult attendance "+(r.adult_recorded===false?"not recorded":"not available"))+(Number.isInteger(guest)?" | Guests: "+guest:"")+" | Total present: "+(scout.present+(adult?.present||0)+(guest||0))));}
  const b=node("button","secondary attendance-small-button","Open");b.type="button";b.disabled=busy;
  b.addEventListener("click",()=>void openRecord(r.id));row.append(info,b);return row;
 }
 async function loadPage(append=false){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Loading attendance...");
  try{
   const start=append?offset:0;
   if(!append){list.replaceChildren();offset=0;hasMore=false;filters.clearCount();controls();}
   let response;
   if(matrix){const c=filters.criteria();const out=await client.rpc("list_toolbox_attendance_records",{p_unit_id:unit,p_offset:start,p_name:c.name,p_type:c.type,p_from:c.from||null,p_to:c.to||null,p_sort:c.sort});response={data:out.data?.records,count:out.data?.count,error:out.error};if(!response.error&&!Array.isArray(response.data))throw Error("Invalid scoped history");}
   else response=await window.BasecampSubmissionAttribution.select(columns=>filters.query(client.from(table).select(columns,{count:"exact"}).eq("unit_id",unit)).range(start,start+pageSize),"id,title,event_date,event_type,roster");
   const {data,error,count}=response;
   if(!valid(call,unit,ticket))return;if(error)throw error;
   const result=data||[],shown=result.slice(0,pageSize);
   if(!append)list.replaceChildren();
   for(const row of shown)list.append(archiveRow(row));
   if(!append&&!shown.length)list.append(node("p","small",filters.filtered()?"No attendance records match these filters.":"No attendance sheets yet. Select Take Attendance to begin."));
   offset=start+shown.length;hasMore=result.length>pageSize;filters.setCount(offset,count);status("");
  }catch{if(valid(call,unit,ticket))status("Unable to load attendance. Refresh to try again.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function open(historyEvent=null){
  reset();active=true;const unit=getUnit(),ticket=getGeneration(),call=++seq;if(!unit)return;
  busy=true;controls();status("Checking attendance access...");
  try{
   let resultAccess=await client.rpc("get_toolbox_attendance_access",{p_unit_id:unit});
   const missing=x=>["PGRST202","42883"].includes(x?.error?.code);
   if(missing(resultAccess)){
    resultAccess=await client.rpc("can_edit_toolbox_attendance",{p_unit_id:unit});
    if(missing(resultAccess))resultAccess=await client.rpc("can_edit_toolbox_plc_minutes",{p_unit_id:unit});
    if(!resultAccess.error){const allowed=resultAccess.data===true;resultAccess.data={matrix_enforced:false,can_view:allowed,can_edit:allowed,unit_edit:allowed,can_manage:false};}
   }
   const {data,error}=resultAccess;
   if(!valid(call,unit,ticket))return;if(error)throw error;
   if(!data||!["matrix_enforced","can_view","can_edit","unit_edit","can_manage"].every(k=>typeof data[k]==="boolean"))throw Error("Invalid access");
   if(!data.can_view){status("Attendance is not available to this account.");return;}
   matrix=data.matrix_enforced;canWrite=data.can_edit;unitEdit=data.unit_edit;canManage=data.can_manage;
   const result=await client.rpc("get_toolbox_attendance_types",{p_unit_id:unit});
   if(!valid(call,unit,ticket))return;if(result.error||!Array.isArray(result.data))throw result.error||Error("Invalid activity types");
   types=result.data;filters.setTypes(types);
   ready=true;el("attendance-archive").hidden=false;busy=false;controls();if(historyEvent&&canWrite){await startNew(historyEvent);}else await loadPage();
  }catch{if(valid(call,unit,ticket))status("Attendance is not available yet. Refresh after the database update.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function startNew(historyEvent=null){
  if(!active||!ready||busy||!canWrite)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Loading active Scout roster...");
  try{
   const [{data,error},events]=await Promise.all([
    client.rpc("get_toolbox_attendance_roster",{p_unit_id:unit}),
    window.BasecampAttendanceRules.readCalendarEvents(client,unit,window.BasecampEventSources)
   ]);
   if(!valid(call,unit,ticket))return;if(error)throw error;showEditor(null,data,events);await loadAdults(call,unit,ticket);if(!valid(call,unit,ticket))return;if(historyEvent&&!form.hidden&&unitEdit){if(historyEvent.date)el("attendance-date").value=historyEvent.date;if(historyEvent.title)el("attendance-title").value=historyEvent.title.slice(0,160);syncSaveButton();}
  }catch{if(valid(call,unit,ticket))status("Unable to load the Scout roster. Refresh or contact an administrator.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function openRecord(id){
  if(!active||!ready||busy)return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Opening attendance...");
  try{
   const {data,error}=matrix?await client.rpc("get_toolbox_attendance_record",{p_unit_id:unit,p_id:id}):await window.BasecampSubmissionAttribution.select(columns=>client.from(table).select(columns).eq("unit_id",unit).eq("id",id).single(),"id,title,event_date,event_type,roster,version");
   if(!valid(call,unit,ticket))return;if(error||!data)throw error||Error("Missing record");showEditor(data,data.roster);await loadAdults(call,unit,ticket);
  }catch{if(valid(call,unit,ticket))status("Unable to open the saved attendance.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 async function save(event){
  event.preventDefault();if(!active||!ready||busy||form.hidden||!canSave()||(record?.id&&!dirty()&&!expanded))return;
  const [date,type,rawTitle]=fields(),title=rawTitle.trim();
  if(!date||!el("attendance-date").checkValidity()||!types.some(t=>t.code===type&&(t.active||record?.event_type===type))||!title||title.length>160){status("Enter a valid date, activity type and title.",true);return;}
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();status("Saving attendance...");
  try{
   const params={p_unit_id:unit,p_id:record?.id||null,p_event_date:date,p_event_type:type,p_title:title,p_statuses:window.BasecampAttendanceRules.statuses(rows.filter(rowWritable)),p_expected_version:record?.version||0};
   if(adultEnabled&&adultEdit)params.p_adult_statuses=window.BasecampAttendanceRules.statuses(adults);
   if(guestView&&adultEdit){params.p_adult_statuses=params.p_adult_statuses||null;params.p_guests=guests.map(x=>x.trim()).filter(Boolean);}
   const {data,error}=await client.rpc(guestView&&adultEdit?"save_toolbox_attendance_with_guests":adultEnabled&&adultEdit?"save_toolbox_attendance_with_adults":"save_toolbox_attendance",params);
   if(!valid(call,unit,ticket))return;
   if(error){
    const safe=["Attendance management access required","Attendance changed; reopen before saving","Roster changed or invalid statuses; reopen before saving","Attendance archive capacity reached","No active Scouts to record","Select an active activity type"];
    status(error.code==="23505"?"An attendance sheet already exists for that date, type and title. Open it from history or choose a different title.":safe.includes(error.message)?error.message+".":"Unable to save attendance. Refresh and check access before retrying.",true);return;
   }
   if(!data?.id)throw Error("Missing saved record");showEditor(data,data.roster);await loadAdults(call,unit,ticket,data.adult_attendance||null);if(!valid(call,unit,ticket))return;status("Attendance recorded successfully.");queueMicrotask(()=>{if(valid(call,unit,ticket))onSaved(data);});
  }catch{if(valid(call,unit,ticket))status("Save status uncertain. Return to history and verify before retrying.",true);}
  finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 }
 el("attendance-delete").addEventListener("click",async()=>{
  if(!matrix||!active||!canManage||busy||!record?.id||!canLeave()||!window.confirm("Permanently delete this attendance sheet?"))return;
  const unit=getUnit(),ticket=getGeneration(),call=++seq;busy=true;controls();
  try{const {data,error}=await client.rpc("delete_toolbox_attendance",{p_unit_id:unit,p_id:record.id,p_expected_version:record.version});if(!valid(call,unit,ticket))return;if(error||data!==true)throw Error("Deletion unconfirmed");clearEditor();el("attendance-archive").hidden=false;busy=false;controls();await loadPage();}
  catch{if(valid(call,unit,ticket))status("Attendance could not be deleted. Refresh to verify.",true);}finally{if(valid(call,unit,ticket)){busy=false;controls();}}
 });
 el("attendance-new").addEventListener("click",()=>void startNew());
 el("attendance-refresh").addEventListener("click",()=>{if(!busy)void (ready?loadPage():open());});
 el("attendance-more").addEventListener("click",()=>void loadPage(true));
 el("attendance-type").addEventListener("change",()=>{if(!record&&types.some(t=>t.name===el("attendance-title").value))el("attendance-title").value=typeName(el("attendance-type").value);});
 function handleBack(){if(!active||form.hidden)return false;if(canLeave()){clearEditor();el("attendance-archive").hidden=false;controls();void loadPage();}return true;}
 el("attendance-print").addEventListener("click",()=>{
  if(busy||form.hidden)return;
  const output=node("section","attendance-print-sheet");output.append(node("h1","",fields()[2]),node("p","",fields()[0]+" · "+typeName(fields()[1])),node("p","",el("attendance-combined").textContent));
  function printRows(title,items){output.append(node("h2","",title));for(const r of items)output.append(node("p","",r.display_name+" — "+labels[r.status]));}
  printRows("Scout Attendance",rows);if(adultEnabled&&adults)printRows("Adult Attendance",adults);else output.append(node("p","","Adult attendance "+(adults?"not recorded":"not available")));
  if(guestView)printRows("Guests",guests.filter(x=>x.trim()).map(x=>({display_name:x.trim(),status:"present"})));
  document.body.append(output);document.body.classList.add("attendance-printing");
  try{window.print();}finally{document.body.classList.remove("attendance-printing");output.remove();}
 });

 form.addEventListener("input",syncSaveButton);
 form.addEventListener("change",syncSaveButton);
 form.addEventListener("submit",save);
 return {open,close:reset,reset,canLeave,handleBack};
};
