"use strict";
// Use the same authorized, deduplicated calendar snapshots as Patrol Menu Planning.
window.BasecampTripCalendar=(()=>{
 async function load(client,unit,now=Date.now()){
  const sources=window.BasecampEventSources;
  const [band,google,scoutbook,visibility]=await Promise.all([
   Promise.resolve(client.from("toolbox_band_events").select("events").eq("unit_id",unit).maybeSingle()).catch(()=>null),
   sources.readGoogle(client,unit),
   sources.readScoutbook(client,unit),
   sources.readVisibility(client,unit)
  ]);
  return sources.merge(band?.error?null:band?.data?.events,google?.events,scoutbook?.events,visibility)
   .filter(e=>Math.max(Date.parse(e.starts_at),Date.parse(e.ends_at))>=now&&!/^troop meetings?$/i.test(e.title.trim()));
 }
 function label(e){
  return window.BasecampEventSources.label(e)||"BAND";
 }
 function reference(e){
  // A source identifier follows its event through date changes.
  if(e.source!=="band")return e.event_key;
  if(e.event_url&&e.event_url.length<=495)return "band:"+e.event_url;
  return (e.starts_at+"|"+e.title).slice(0,500);
 }
 return {load,label,reference};
})();
window.createBasecampTripPlanner=function({client,el,message,getUnit,getAdminUnit,getGeneration,todayKey}){
 const labels={draft:"Draft",planning:"In Planning",ready:"Ready",completed:"Completed",cancelled:"Cancelled"};
 const sections=[
 ["Event Information",false,[["event_type","Event Type","select",["Truck Camping","Backpacking","Day Hike","Summer Camp","Service Project","High Adventure","Overnight Trip","Other"]],["packing_list","Packing List"]]],
 ["Event Contacts",true,[["trip_leader","Trip Leader"],["trip_leader_phone","Phone"],["second_adult","Second Adult"],["second_adult_phone","Phone"],["coordinator","Trip Coordinator"],["coordinator_phone","Phone"],["emergency_contact","Emergency Contact"],["emergency_phone","Phone"]]],
 ["Travel Plan",false,[["departure_location","Departure Location"],["pickup_location","Pickup Location"],["departure_time","Departure Time","time"],["pickup_time","Pickup Time","time"],["destination","Destination Name"],["address","Destination Address"],["distance","Driving Distance (miles)","number"]]],
 ["Trip Details",false,[["details","General Details","textarea"],["scout_count","Scouts","count"],["adult_count","Adults (including drivers)","count"],["food","Food per Person ($)","number"],["scout_fee","Scout Fee per Person ($)","number"],["adult_fee","Adult Fee per Person ($)","number"],["fuel","Fuel – Total Trip Cost ($)","number"],["rental","Rental – Total Trip Cost ($)","number"],["other","Other – Total Trip Cost ($)","number"],["travel_money","Personal Travel Money ($)","number"],["purpose","Purpose","textarea"],["permits","Permits Needed / Closures","textarea"],["hazards","Conditions / Potential Hazards","textarea"]]],
 ["Transportation",true,[["equipment","Equipment Hauled By"]]],
 ["Administration",true,[]],
 ["Safety",true,[["safety_coordinator","Event Coordinator"],["safety_phone","Phone"],["medical_facility","Nearest Medical Facility"],["medical_phone","Phone"],["medical_address","Medical Facility Address"],["nearest_town","Nearest Town"],["police_phone","Police / Local Emergency Number"],["wfa","WFA-trained Leaders"],["first_aid","First-aid / CPR-trained Leaders"]]],
 ["Event Notes",false,[["notes","Event Notes","textarea"]]],
 ["Planned Itinerary",false,[["itinerary","Schedule of Activities","textarea"]]],
 ["Weather Forecast",false,[["forecast","Projected Weather (verify before departure)","textarea"]]]
 ];
 const tasks=[["consent","Consent forms / Waiver"],["deposit","Deposit / Fee Paid"],["health","Health Forms"],["local","Local Requirements"],["reservation","Reservation Made"],["permits","Licenses and Permits"],["insurance","Insurance"],["other","Other Requirement"]];
 const blankVehicle=()=>({driver:"",type:"",belts:"",passengers:"",trailer:""});
 const blank=()=>({id:null,version:0,title:"",start_date:todayKey(),end_date:todayKey(),status:"draft",general:{departure_location:"Scout Hut",pickup_location:"Scout Hut",event_type:"Truck Camping"},adult_details:{vehicles:Array.from({length:5},blankVehicle),checklist:{}}});
 const clone=x=>JSON.parse(JSON.stringify(x));
 const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const docId=/^[A-Za-z0-9_-]{10,150}$/;
 const validDate=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>="2020-01-01"&&s<="2100-12-31"&&!isNaN(Date.parse(s));
 const validSummary=p=>p&&typeof p.id==="string"&&/^[a-f0-9-]{36}$/i.test(p.id)&&typeof p.title==="string"&&validDate(p.start_date)&&validDate(p.end_date)&&labels[p.status]&&Number.isInteger(p.version)&&p.version>0;
 const numeric=x=>Number(x)||0;
 const currency=n=>n.toLocaleString("en-US",{style:"currency",currency:"USD"});
 function totals(p){
  const g=p.general||{},vehicles=p.adult_details?.vehicles||[];
  const adults=numeric(g.adult_count),scouts=numeric(g.scout_count),participants=adults+scouts;
  const shared=numeric(g.fuel)+numeric(g.rental)+numeric(g.other),food=numeric(g.food),scoutFee=numeric(g.scout_fee),adultFee=numeric(g.adult_fee);
  const per=participants?shared/participants:0;
  const named=vehicles.filter(v=>v.driver?.trim()),valid=named.filter(v=>numeric(v.belts)>=1&&numeric(v.passengers)<=numeric(v.belts)-1);
  const belts=valid.reduce((n,v)=>n+numeric(v.belts),0),passengers=valid.reduce((n,v)=>n+numeric(v.passengers),0);
  const drivers=valid.length,need=Math.max(0,participants-drivers);
  return {adults,scouts,participants,shared,scoutCost:food+scoutFee+per,adultCost:food+adultFee+per,estimated:food*participants+scoutFee*scouts+adultFee*adults+shared,belts,passengers,drivers,need,shortage:Math.max(0,need-passengers),invalid:named.length-valid.length,unnamed:vehicles.filter(v=>!v.driver?.trim()&&Object.values(v).some(Boolean)).length};
 }
 let seq=0,mode="",staff=false,plans=[],events=[],plan=null,baseline="",loading=false,saving=false,failed=false,timer=null,settings=null,adminBaseline="",calc=null,formFields=[],linked=null,readOnly=false;
 let calendarSeq=0,calendarLoading=false,calendarReady=false,mobileLinkEditing=false;
 const eventSelect=el("trip-event"),eventButton=el("trip-use-event"),eventPrompt=node("span","Start from a calendar event (optional)");
 const eventStatus=node("small","","small");eventStatus.id="trip-event-status";eventStatus.style.display="block";eventStatus.style.fontWeight="400";
 eventSelect.parentElement.replaceChildren(eventPrompt,eventSelect,eventStatus);
 // Mobile uses the same authorized picker and save path, but starts collapsed.
 const eventSource=el("trip-source"),mobileSummary=node("div",undefined,"trip-mobile-link-summary");
 const mobileTitle=node("strong","Calendar Event"),mobileText=node("small","","small");
 mobileSummary.append(mobileTitle,mobileText);mobileSummary.id="trip-mobile-event-summary";
 const mobileChange=node("button","Change Link","secondary trip-mobile-link-change");
 const mobileSave=node("button","Save","trip-mobile-link-save"),mobileCancel=node("button","Cancel","secondary trip-mobile-link-cancel");
 mobileChange.id="trip-mobile-event-change";mobileSave.id="trip-mobile-event-save";mobileCancel.id="trip-mobile-event-cancel";
 for(const button of [mobileChange,mobileSave,mobileCancel])button.type="button";
 mobileChange.setAttribute("aria-controls","trip-event");
 eventSource.append(mobileSummary,mobileChange,mobileSave,mobileCancel);
 const visible=()=>mode==="planner"?!el("trip-planner-panel").hidden:mode==="admin"?!el("trip-drive-admin-panel").hidden:false;
 const canEditPlan=()=>!!plan&&(staff||["draft","planning"].includes(plan.status));
 const editable=()=>!readOnly&&canEditPlan();
 const approvedDefault={"version":2,"sections":[{"id":"event-information","fields":[{"id":"general:$title","width":6,"row":1,"column":1},{"id":"general:$start","width":3,"row":1,"column":7},{"id":"general:$end","width":3,"row":1,"column":10},{"id":"general:$status","width":3,"row":2,"column":1},{"id":"general:event_type","width":3,"row":2,"column":4},{"id":"general:packing_list","width":6,"row":2,"column":7}]},{"id":"event-contacts","fields":[{"id":"adult:trip_leader","width":3,"row":1,"column":1},{"id":"adult:trip_leader_phone","width":3,"row":1,"column":4},{"id":"adult:second_adult","width":3,"row":1,"column":7},{"id":"adult:second_adult_phone","width":3,"row":1,"column":10},{"id":"adult:coordinator","width":3,"row":2,"column":1},{"id":"adult:coordinator_phone","width":3,"row":2,"column":4},{"id":"adult:emergency_contact","width":3,"row":2,"column":7},{"id":"adult:emergency_phone","width":3,"row":2,"column":10}]},{"id":"travel-plan","fields":[{"id":"general:departure_location","width":4,"row":1,"column":1},{"id":"general:pickup_location","width":4,"row":1,"column":5},{"id":"general:destination","width":4,"row":1,"column":9},{"id":"general:departure_time","width":4,"row":2,"column":1},{"id":"general:pickup_time","width":4,"row":2,"column":5},{"id":"general:address","width":4,"row":2,"column":9},{"id":"general:distance","width":2,"row":3,"column":1},{"id":"general:$maps","width":3,"row":3,"column":3}]},{"id":"trip-details","fields":[{"id":"general:details","width":12,"rows":2,"row":1,"column":1},{"id":"general:scout_count","width":2,"row":3,"column":1},{"id":"general:scout_fee","width":2,"row":3,"column":3},{"id":"general:food","width":2,"row":3,"column":5},{"id":"general:fuel","width":2,"row":3,"column":7},{"id":"general:rental","width":2,"row":3,"column":9},{"id":"general:other","width":2,"row":3,"column":11},{"id":"general:adult_count","width":2,"row":4,"column":1},{"id":"general:adult_fee","width":2,"row":4,"column":3},{"id":"general:travel_money","width":3,"row":4,"column":9},{"id":"general:permits","width":4,"rows":2,"row":5,"column":1},{"id":"general:hazards","width":6,"rows":2,"row":5,"column":7},{"id":"general:purpose","width":5,"rows":2,"row":7,"column":1},{"id":"general:$cost","width":12,"row":9,"column":1}]},{"id":"transportation","fields":[{"id":"adult:equipment","width":3,"row":1,"column":1},{"id":"adult:$vehicles","width":12,"row":2,"column":1}]},{"id":"administration","fields":[{"id":"adult:$task0","width":4,"row":1,"column":1},{"id":"adult:$task1","width":4,"row":1,"column":9},{"id":"adult:$task2","width":4,"row":2,"column":1},{"id":"adult:$task3","width":4,"row":2,"column":9},{"id":"adult:$task4","width":4,"row":3,"column":1},{"id":"adult:$task5","width":4,"row":3,"column":9},{"id":"adult:$task6","width":4,"row":4,"column":1},{"id":"adult:$task7","width":4,"row":4,"column":9}]},{"id":"safety","fields":[{"id":"adult:safety_coordinator","width":2,"row":1,"column":1},{"id":"adult:safety_phone","width":2,"row":1,"column":3},{"id":"adult:first_aid","width":3,"row":1,"column":5},{"id":"adult:medical_facility","width":3,"row":1,"column":8},{"id":"adult:nearest_town","width":2,"row":1,"column":11},{"id":"adult:police_phone","width":3,"row":2,"column":1},{"id":"adult:wfa","width":2,"row":2,"column":4},{"id":"adult:medical_address","width":3,"row":2,"column":8},{"id":"adult:medical_phone","width":2,"row":2,"column":11}]},{"id":"event-notes","fields":[{"id":"general:notes","width":12,"rows":3,"row":1,"column":1}]},{"id":"planned-itinerary","fields":[{"id":"general:itinerary","width":12,"rows":3,"row":1,"column":1}]},{"id":"weather-forecast","fields":[{"id":"general:forecast","width":12,"rows":3,"row":1,"column":1},{"id":"general:$weather","width":12,"row":3,"column":1}]}]};
 let publishedLayout={version:0,layout:approvedDefault},layoutReady=false;
 const canDesign=()=>mode==="admin"&&visible()&&!!getAdminUnit()&&!!settings&&layoutReady&&!loading;
 const layoutDesigner=window.createTripLayoutDesigner({el,sections,labels,canEdit:canDesign,getUnit:getAdminUnit,approvedDefault,getPublished:()=>publishedLayout,publish:publishLayout});
 function acceptLayout(r){
  if(r?.error||!r?.data||!Number.isInteger(r.data.version)||r.data.version<0)return false;
  const layout=r.data.layout===null&&r.data.version===0?approvedDefault:layoutDesigner.validate(r.data.layout);
  if(!layout)return false;publishedLayout={version:r.data.version,layout};layoutReady=true;return true;
 }
 function layoutControls(){
  const b=el("trip-layout-open");b.disabled=!canDesign()||saving;
  el("trip-layout-admin-status").textContent=layoutReady?(publishedLayout.version?"Published layout revision "+publishedLayout.version+".":"Using your approved default layout."):"Shared layout settings unavailable. Refresh after the database update.";
 }
 async function publishLayout(layout,version){
  if(!canDesign()||saving)throw Error("Publish unavailable");
  const {unit,valid}=ticket();saving=true;
  try{
   const r=await client.rpc("save_toolbox_trip_layout",{p_unit_id:unit,p_expected_version:version,p_layout:layout});
   if(!valid())throw Error("Session changed");if(r.error)throw Error(r.error.message);if(!acceptLayout(r))throw Error("Invalid response");
   message("trip-drive-admin-status","Trip Planner layout published for everyone.");return true;
  }finally{if(valid()){saving=false;layoutControls();}}
 }
 const snapshot=()=>plan?JSON.stringify({title:plan.title,start_date:plan.start_date,end_date:plan.end_date,status:plan.status,general:plan.general,adult_details:staff?plan.adult_details:null}):"";
 const dirty=()=>mode==="planner"&&!readOnly&&!!plan&&snapshot()!==baseline;
 const status=(s,error=false)=>{el("trip-save-status").textContent=s;el("trip-save-status").dataset.error=String(error);};
 const clearTimer=()=>{clearTimeout(timer);timer=null;};
 function validPlan(p){return validSummary(p)&&p.general&&typeof p.general==="object"&&(!staff||p.adult_details&&typeof p.adult_details==="object")&&(p.document_id==null||docId.test(p.document_id));}
 function reset(){
  layoutDesigner.close();publishedLayout={version:0,layout:approvedDefault};layoutReady=false;el("trip-layout-open").disabled=true;el("trip-layout-admin-status").textContent="";
  seq++;calendarSeq++;calendarLoading=false;calendarReady=false;mobileLinkEditing=false;clearTimer();mode="";staff=false;linked=null;readOnly=false;plans=[];events=[];plan=null;baseline="";loading=false;saving=false;failed=false;settings=null;adminBaseline="";calc=null;formFields=[];
  eventSelect.replaceChildren(new Option("Enter trip manually",""));eventStatus.textContent="";
  for(const id of ["trip-list","trip-form","trip-admin-plans-list"])el(id).replaceChildren();
  el("trip-admin-plans").hidden=true;el("trip-admin-plans-search").value="";message("trip-admin-plans-status","");
  el("trip-archive").hidden=true;el("trip-editor").hidden=true;el("trip-edit-linked").hidden=true;el("trip-new").hidden=true;el("trip-back").hidden=true;
  el("trip-drive-form").hidden=true;el("trip-key").value="";el("trip-key").type="password";el("trip-key-wrap").hidden=true;el("trip-doc-link").removeAttribute("href");el("trip-doc-link").hidden=true;
  el("trip-year").replaceChildren(new Option("All years",""));el("trip-filter-status").value="";el("trip-filter-name").value="";
  el("trip-template").value="";el("trip-folder").value="";el("trip-drive-enabled").checked=false;
  message("trip-status","");message("trip-drive-admin-status","");status("");
 }
 function controls(){
  el("trip-new").hidden=mode!=="planner"||!!plan||loading||!visible()||el("trip-archive").hidden;el("trip-back").hidden=mode!=="planner"||(!plan&&!linked);
  el("trip-back").textContent=linked?"← Back to Event Details":"Back to Trip Plans";
  el("trip-edit-linked").hidden=!readOnly||!canEditPlan()||loading;
  el("trip-reload").disabled=loading||saving;el("trip-back").disabled=saving;el("trip-retry").hidden=!failed;el("trip-retry").disabled=saving;
  el("trip-duplicate").hidden=readOnly||!plan?.id||!staff;el("trip-duplicate").disabled=saving;el("trip-print").hidden=!plan?.id;
  eventControls();
  el("trip-source").hidden=!plan||!editable();
  for(const input of formFields)input.disabled=!editable();
 }
 function ticket(){
  const unit=mode==="admin"?getAdminUnit():getUnit(),generation=getGeneration(),call=++seq,current=mode;
  return {unit,valid:()=>unit&&generation===getGeneration()&&call===seq&&current===mode&&visible()&&(current==="admin"?getAdminUnit():getUnit())===unit};
 }
 function syncStatus(){
  const link=el("trip-doc-link");link.hidden=true;link.removeAttribute("href");
  el("trip-drive-status").textContent=!staff?"Adult leaders manage the private Google Docs copy.":!plan?.id?"Save the plan to queue Google Docs synchronization.":plan.synced_version===plan.version&&plan.document_id?"Google Doc synchronized.":plan.sync_error?"Google Docs synchronization needs attention in Administration.":"Google Doc not yet synchronized. Check the Drive connection in Administration.";
  if(staff&&plan?.document_id&&docId.test(plan.document_id)){link.href="https://docs.google.com/document/d/"+plan.document_id+"/edit";link.hidden=false;}
 }
 function archive(){
  mobileLinkEditing=false;plan=null;baseline="";failed=false;clearTimer();formFields=[];el("trip-form").replaceChildren();el("trip-editor").hidden=true;el("trip-archive").hidden=false;el("trip-doc-link").hidden=true;el("trip-doc-link").removeAttribute("href");status("");
  const year=el("trip-year").value,years=[...new Set(plans.map(p=>p.start_date.slice(0,4)))].sort().reverse();
  el("trip-year").replaceChildren(new Option("All years",""),...years.map(y=>new Option(y,y)));el("trip-year").value=years.includes(year)?year:"";
  el("trip-upcoming-count").textContent=String(plans.filter(p=>p.end_date>=todayKey()&&!["completed","cancelled"].includes(p.status)).length);
  el("trip-planning-count").textContent=String(plans.filter(p=>["draft","planning"].includes(p.status)).length);el("trip-completed-count").textContent=String(plans.filter(p=>p.status==="completed").length);
  renderList();controls();
 }
 function renderList(){
  const year=el("trip-year").value,filter=el("trip-filter-status").value,search=el("trip-filter-name").value.trim().toLowerCase(),list=el("trip-list");
  list.replaceChildren();const rows=plans.filter(p=>(!year||p.start_date.startsWith(year))&&(!filter||p.status===filter)&&(!search||p.title.toLowerCase().includes(search)));
  if(!rows.length)list.append(node("p","No trip plans match these filters. Select New Trip Plan to get started.","trip-empty"));
  for(const p of rows){
   const row=node("div",undefined,"trip-list-row"),main=node("div"),title=node("strong",p.title),meta=node("small",p.start_date+(p.end_date!==p.start_date?" – "+p.end_date:""));main.append(title,meta);
   if(staff)main.append(node("small",p.document_id&&p.synced_version===p.version?"Google Doc synchronized":p.sync_error?"Google Docs sync needs attention":"Google Doc pending"));
   const state=node("span",labels[p.status],"trip-state");state.dataset.state=p.status;
   const b=node("button","Open Plan","secondary");b.type="button";b.addEventListener("click",()=>{if(!loading&&!saving)void openPlan(p.id);});
   row.append(main,state,b);list.append(row);
  }
 }
 function eventDate(iso,allDay,end=false){
  const time=Date.parse(iso);if(!Number.isFinite(time))return "";
  const d=new Date(end&&allDay?time-1:time);
  const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;
 }
 function eventTime(iso){return new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(iso));}
 function eventLabel(e){return e.title+" — "+eventDate(e.starts_at,e.all_day)+" · "+window.BasecampTripCalendar.label(e);}
 function linkedEventIndex(){
  const reference=plan?.general?.band_event;if(!reference)return -1;
  return events.findIndex(e=>window.BasecampTripCalendar.reference(e)===reference||e.source==="band"&&(e.event_url===reference||(e.starts_at+"|"+e.title).slice(0,500)===reference));
 }
 function selectLinkedEvent(){const i=linkedEventIndex();eventSelect.value=i<0?"":String(i);}
 function eventOptions(){
  eventSelect.replaceChildren(new Option(plan?.id?"Select a calendar event":"Enter trip manually",""),...events.map((e,i)=>new Option(eventLabel(e),String(i))));
  selectLinkedEvent();
 }
 function eventControls(){
  const saved=!!plan?.id,reference=plan?.general?.band_event,selected=eventSelect.value!==""?events[Number(eventSelect.value)]:null;
  eventPrompt.textContent=saved?"Calendar event":"Start from a calendar event (optional)";
  if(eventSelect.firstElementChild)eventSelect.firstElementChild.textContent=saved?"Select a calendar event":"Enter trip manually";
  eventButton.textContent=saved?(reference?"Change Link":"Link Event"):"Use Event";
  eventSelect.disabled=!editable()||loading||saving||calendarLoading||!calendarReady;
  eventButton.disabled=eventSelect.disabled||!selected||saved&&window.BasecampTripCalendar.reference(selected)===reference;
  eventStatus.hidden=!saved;
  const i=linkedEventIndex();
  eventStatus.textContent=calendarLoading?"Loading calendar events…":!calendarReady?"Calendar events unavailable. Refresh to try again.":reference?(i>=0?"Linked: "+eventLabel(events[i]):"Linked event is unavailable in the current calendars."):"No calendar event linked.";
  eventSource.dataset.mobileLinkState=!saved?"new":mobileLinkEditing?"edit":"summary";
  mobileText.textContent=calendarReady&&!calendarLoading&&reference&&i>=0?eventLabel(events[i]):eventStatus.textContent;
  mobileChange.textContent=reference?"Change Link":"Link Event";
  mobileChange.disabled=!saved||eventSelect.disabled;
  mobileChange.setAttribute("aria-expanded",String(mobileLinkEditing));
  mobileSave.disabled=!saved||!mobileLinkEditing||eventButton.disabled;
  mobileCancel.disabled=!saved||!mobileLinkEditing||loading||saving;
 }
 async function loadCalendarOptions(){
  if(calendarLoading||mode!=="planner"||!visible())return;
  const request=++calendarSeq,unit=getUnit(),generation=getGeneration();
  const valid=()=>request===calendarSeq&&unit&&unit===getUnit()&&generation===getGeneration()&&mode==="planner"&&visible();
  calendarLoading=true;controls();
  try{
   const rows=await window.BasecampTripCalendar.load(client,unit);
   if(!valid())return;events=rows;calendarReady=true;eventOptions();
  }catch{if(valid()){events=[];calendarReady=false;eventOptions();}}
  finally{if(valid()){calendarLoading=false;controls();}}
 }
 async function open(eventLink=null){
  reset();mode="planner";linked=eventLink;readOnly=!!linked;loading=true;const {unit,valid}=ticket();controls();message("trip-status","Loading trip plans…");
  try{
   const a=await client.rpc("get_toolbox_trip_access",{p_unit_id:unit});if(!valid())return;
   if(a.error||a.data?.allowed!==true)throw Error("Access");
   staff=a.data.staff===true;
   if(linked){await openPlan(null);return;}
   const [r,calendarEvents,l]=await Promise.all([client.rpc("list_toolbox_trip_plans",{p_unit_id:unit}),window.BasecampTripCalendar.load(client,unit),Promise.resolve(client.rpc("get_toolbox_trip_layout",{p_unit_id:unit})).catch(()=>null)]);
   if(!valid())return;
   if(r.error||!Array.isArray(r.data)||!r.data.every(validSummary))throw Error("List");
   plans=r.data;acceptLayout(l);
   events=calendarEvents;calendarReady=true;eventOptions();
   eventSelect.value="";loading=false;archive();message("trip-status","");
  }catch{if(valid()){message("trip-status","Trip Planner is unavailable. Verify access or refresh after the database update.",true);el("trip-new").hidden=true;}}
  finally{if(valid()){loading=false;controls();}}
 }
 async function openPlan(id){
  mobileLinkEditing=false;
  if(linked){plan=null;baseline="";el("trip-editor").hidden=true;el("trip-form").replaceChildren();}
  loading=true;const {unit,valid}=ticket();controls();message("trip-status","Loading trip plan…");
  try{
   const [r,l]=await Promise.all([(linked&&(readOnly||!id)?client.rpc("get_toolbox_event_trip_plan",{p_unit_id:unit,p_event_key:linked.eventKey,p_include_plan:true,p_annual_year:linked.annualYear}):client.rpc("get_toolbox_trip_plan",{p_unit_id:unit,p_id:id})),Promise.resolve(client.rpc("get_toolbox_trip_layout",{p_unit_id:unit})).catch(()=>null)]);
   if(!valid())return;if(r.error||!validPlan(r.data))throw Error("Plan");acceptLayout(l);
   plan=clone(r.data);if(staff){plan.adult_details.vehicles=Array.from({length:5},(_,i)=>({...blankVehicle(),...plan.adult_details.vehicles?.[i]}));plan.adult_details.checklist??={};}
   failed=false;loading=false;selectLinkedEvent();renderEditor();baseline=snapshot();status(readOnly?"Read-only Trip Plan":"All changes saved.");message("trip-status","");
  }catch{if(valid())message("trip-status","Unable to open this trip plan.",true);}
  finally{if(valid()){loading=false;controls();}}
 }
 function newPlan(copy=null){
  mobileLinkEditing=false;plan=copy?clone(copy):blank();plan.id=null;plan.version=0;plan.document_id=null;plan.synced_version=0;plan.sync_error=false;plan.status="draft";
  if(copy){plan.title=(copy.title+" (Copy)").slice(0,160);delete plan.general.band_event;for(const key of ["sunrise","sunset","water"])delete plan.general[key];plan.start_date=todayKey();plan.end_date=todayKey();if(staff){plan.adult_details.checklist={};plan.adult_details.vehicles=Array.from({length:5},blankVehicle);for(const key of ["trip_leader","trip_leader_phone","second_adult","second_adult_phone","coordinator","coordinator_phone","emergency_contact","emergency_phone","equipment","safety_coordinator","safety_phone","wfa","first_aid"])delete plan.adult_details[key];}}
  if(!staff)plan.adult_details=null;
  failed=false;el("trip-event").value="";renderEditor();baseline=snapshot();status("Enter a trip title and dates to begin autosaving.");
  if(copy){baseline="";changed();}
 }
 function changed(){failed=false;clearTimer();updateTotals();controls();if(dirty()){status("Unsaved changes…");if(!saving)timer=setTimeout(()=>{timer=null;void save();},800);}else status("All changes saved.");}
 function field(parent,label,value,onChange,type="text",choices=null,limit=500){
  const wrap=node("label",label,"trip-field"),input=node(type==="textarea"?"textarea":type==="select"?"select":"input");
  if(type==="select")input.replaceChildren(new Option("Select…",""),...(choices||[]).map(v=>Array.isArray(v)?new Option(v[1],v[0]):new Option(v,v)));
  else if(type==="textarea"){input.rows=2;input.maxLength=limit;}
  else {input.type=type==="count"?"number":type;input.maxLength=limit;if(type==="count"||type==="number"){input.min="0";input.max=type==="count"?"2000":"9999999";input.step=type==="count"?"1":"0.01";}if(type==="date"){input.min="2020-01-01";input.max="2100-12-31";}}
  input.value=value??"";if(type==="textarea")wrap.classList.add("trip-wide");
  input.addEventListener(type==="select"?"change":"input",()=>{onChange(input.value);changed();});wrap.append(input);parent.append(wrap);formFields.push(input);return input;
 }
 function box(title,adult=false){
  const section=node("section",undefined,"trip-section");const h=node("h3",title);if(adult)h.append(node("small","Adult leaders only","trip-adult-label"));
  const grid=node("div",undefined,"trip-fields");section.dataset.section=title.toLowerCase().replace(/[^a-z]+/g,"-");section.append(h,grid);el("trip-form").append(section);return grid;
 }
 function applyPublishedLayout(){
  const form=el("trip-form"),bySection=new Map(Array.from(form.children).map(s=>[s.dataset.section,s])),allFields=new Map(Array.from(form.querySelectorAll("[data-layout-id]")).map(n=>[n.dataset.layoutId,n]));
  const chosen=publishedLayout.layout||approvedDefault;
  // Adult-only sections and field contents are never constructed for youth leaders.
  const visibleSections=chosen.sections.filter(s=>bySection.has(s.id));
  const visibleIds=new Set(visibleSections.flatMap(s=>s.fields.map(f=>f.id)));
  for(const id of visibleIds)if(!allFields.has(id))throw Error("Missing Trip Planner layout field "+id);
  // Remove layout-only omissions from the DOM, not the trip data used for saving or calculations.
  for(const [id,element] of allFields)if(!visibleIds.has(id))element.remove();
  for(const s of visibleSections){
   const host=bySection.get(s.id),grid=host.querySelector(".trip-fields");
   for(const item of s.fields){
    const element=allFields.get(item.id);
    element.classList.remove("trip-wide","trip-span-two");element.classList.add("trip-positioned");
    element.style.setProperty("--trip-col",String(item.column));element.style.setProperty("--trip-span",String(item.width));element.style.setProperty("--trip-row",String(item.row));
    const area=element.querySelector("textarea"),rowSpan=item.rows?Math.max(1,Math.ceil((30+18*item.rows)/60)):item.id==="adult:$vehicles"?5:1;
    element.style.setProperty("--trip-row-span",String(rowSpan));if(area&&item.rows)area.rows=item.rows;
    element.dataset.mobileWide=String(item.width>=6||element.classList.contains("trip-task")||!!area||item.id==="general:$maps"||item.id==="general:$weather");
    grid.append(element);
   }
   grid.classList.add("trip-approved-grid");
   if(s.fields.length)form.append(host);else host.remove();
  }
  for(const group of form.querySelectorAll(".trip-travel-pair"))if(!group.childElementCount)group.remove();
  formFields=formFields.filter(input=>form.contains(input));
 }
 function renderEditor(){
  el("trip-archive").hidden=true;el("trip-editor").hidden=false;el("trip-form").replaceChildren();formFields=[];calc=null;
  const basics=box("Event Information");
  field(basics,"Event Title",plan.title,v=>plan.title=v,"text",null,160).parentElement.dataset.layoutId="general:$title";
  field(basics,"Departure Date",plan.start_date,v=>plan.start_date=v,"date").parentElement.dataset.layoutId="general:$start";
  field(basics,"Return Date",plan.end_date,v=>plan.end_date=v,"date").parentElement.dataset.layoutId="general:$end";
  field(basics,"Planning Status",plan.status,v=>plan.status=v,"select",Object.entries(labels).filter(([v])=>staff||["draft","planning",plan.status].includes(v))).parentElement.dataset.layoutId="general:$status";
  for(const [title,adult,fields] of sections){
   if(adult&&!staff)continue;
   const g=adult?plan.adult_details:plan.general,grid=title==="Event Information"?basics:box(title,adult);
   const travelGroups={};
   if(title==="Travel Plan"){
    for(const prefix of ["departure","pickup"]){
     const group=node("div",undefined,"trip-travel-pair");grid.append(group);
     travelGroups[prefix+"_location"]=group;travelGroups[prefix+"_time"]=group;
    }
    const destinationGroup=node("div",undefined,"trip-travel-pair trip-destination-pair");grid.append(destinationGroup);
    travelGroups.destination=destinationGroup;travelGroups.address=destinationGroup;
   }
   for(const [key,label,type,choices] of fields){
    const input=field(travelGroups[key]||grid,label,g[key],v=>g[key]=v,type||"text",choices,type==="textarea"?6000:500),wrap=input.parentElement;
    wrap.dataset.field=key;wrap.dataset.layoutId=(adult?"adult:":"general:")+key;
    if(["packing_list","destination","address"].includes(key))wrap.classList.add("trip-span-two");
    if(["purpose","permits","hazards"].includes(key)){wrap.classList.remove("trip-wide");wrap.classList.add("trip-span-two");}
    if(["notes","itinerary","forecast"].includes(key))input.rows=3;
   }
   if(title==="Travel Plan"){const a=node("a","Open destination in Google Maps ↗");a.dataset.layoutId="general:$maps";a.target="_blank";a.rel="noopener noreferrer";a.href="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(plan.general.address||plan.general.destination||"");a.addEventListener("click",()=>a.href="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(plan.general.address||plan.general.destination||""));grid.append(a);}
   if(title==="Trip Details"){const d=node("div",undefined,"trip-calculation trip-wide");d.dataset.layoutId="general:$cost";calc={cost:d};grid.append(d);}
   if(title==="Transportation"){
    const detail=node("div",undefined,"trip-wide");detail.dataset.layoutId="adult:$vehicles";grid.append(detail);
    plan.adult_details.vehicles??=Array.from({length:5},blankVehicle);
    for(let i=0;i<5;i++){
     const v=plan.adult_details.vehicles[i]??(plan.adult_details.vehicles[i]=blankVehicle()),row=node("div",undefined,"trip-vehicle");const heading=node("h4","Vehicle "+(i+1));row.append(heading);if(i===0)row.classList.add("trip-vehicle-first");
     const fields=node("div",undefined,"trip-vehicle-fields");for(const [k,l,t,o] of [["driver","Driver"],["type","Vehicle Type"],["belts","Seat Belts","count"],["passengers","Passenger Seats","count"],["trailer","Pull Trailer","select",["Yes","No"]]]){
      const input=field(fields,l,v[k],x=>v[k]=x,t||"text",o,160),label=input.parentElement;
      // Keep accessible labels on every row even when desktop renders only the first row's headings.
      const caption=node("span",l,"trip-vehicle-caption");label.firstChild.remove();label.prepend(caption);
      input.setAttribute("aria-label","Vehicle "+(i+1)+" "+l);
      if(t==="count")input.max="99";
     }
     row.append(fields);detail.append(row);
    }
    calc??={};calc.transport=node("div",undefined,"trip-calculation");detail.append(calc.transport);
   }
   if(title==="Administration"){
    plan.adult_details.checklist??={};let taskIndex=0;
    for(const [key,label] of tasks){
     const task=plan.adult_details.checklist[key]??(plan.adult_details.checklist[key]={done:false,by:""}),row=node("div",undefined,"trip-task"+(key==="other"?" trip-task-other":""));row.dataset.layoutId="adult:$task"+taskIndex++;
     const check=node("label",label,"trip-check"),input=node("input");input.type="checkbox";input.checked=task.done===true;input.addEventListener("change",()=>{task.done=input.checked;changed();});check.prepend(input);row.append(check);formFields.push(input);
     const assignee=field(row,"By",task.by,v=>task.by=v,"text",null,160);assignee.setAttribute("aria-label",label+" assigned to");assignee.placeholder="Assigned to";assignee.parentElement.classList.add("trip-assignee");const byCaption=node("span","By","trip-by-caption");assignee.parentElement.firstChild.remove();assignee.parentElement.prepend(byCaption);if(key==="other")field(row,"Requirement",task.label,v=>task.label=v,"text",null,160).parentElement.classList.add("trip-other-requirement");grid.append(row);
    }
   }
   if(title==="Weather Forecast"){const wrap=node("div",undefined,"trip-wide");wrap.dataset.layoutId="general:$weather";for(const [label,url] of [["Weather.com","https://weather.com/"],["Weather Underground","https://www.wunderground.com/"]]){const a=node("a",label+" ↗");a.href=url;a.target="_blank";a.rel="noopener noreferrer";wrap.append(a,document.createTextNode("  "));}grid.append(wrap);}
  }
  applyPublishedLayout();
  if(!editable())status("Adult review completed. This plan is read only for Scout leadership.");
  updateTotals();syncStatus();controls();
 }
 function updateTotals(){
  if(!plan||!calc)return;const t=totals(plan);
  if(calc.cost){calc.cost.replaceChildren(node("strong",t.participants+" participants · "+currency(t.estimated)+" estimated trip total"),node("p","Scout: "+currency(t.scoutCost)+" per person · Adult: "+currency(t.adultCost)+" per person"),node("small",t.participants?"Food and fees are per person. Fuel, rental and other costs are split equally across all participants. Personal travel money is excluded.":"Enter participant counts to allocate shared costs."));}
  if(calc.transport){const warn=t.shortage>0||t.invalid>0||t.unnamed>0||t.drivers>t.adults;calc.transport.dataset.warning=String(warn);calc.transport.replaceChildren(node("strong",t.belts+" seat belts · "+t.passengers+" passenger seats · "+t.drivers+" drivers"),node("p",t.participants? t.shortage?"Additional passenger seats needed: "+t.shortage:"Passenger capacity covers the entered headcount. Verify actual drivers and seat belts.":"Enter participant counts to check capacity."),node("small","Only named drivers with valid capacity count. Drivers are included in the adult headcount."+(t.invalid||t.unnamed?" Complete or correct vehicle entries.":"")+(t.drivers>t.adults?" Driver count exceeds adult count.":"")));}
 }
 function canLeave(next){
  if(!visible())return true;
  if(mode==="planner"&&next==="trip-planner-panel"||mode==="admin"&&next==="trip-drive-admin-panel")return !saving&&!dirty()&&(mode!=="admin"||!adminDirty());
  if(saving){if(mode==="admin")message("trip-drive-admin-status","An administrator action is in progress.");else status("Saving changes. Try again once saved.");return false;}
  if(mode==="admin")return !adminDirty()||window.confirm("Discard unsaved Drive settings?");
  if(!dirty())return true;
  if(failed||!canSave())return window.confirm("Some trip changes are not saved. Copy unsaved text before leaving. Discard changes?");
  clearTimer();void save();return false;
 }
 function canSave(){return editable()&&plan.title.trim().length>0&&plan.title.trim().length<=160&&validDate(plan.start_date)&&validDate(plan.end_date)&&plan.end_date>=plan.start_date&&formFields.every(x=>x.validity.valid);}
 async function save(){
  clearTimer();if(mode!=="planner"||!visible()||loading||saving||!dirty())return;
  if(!canSave()){status("Enter a valid trip title, dates and numeric values to save.",true);return;}
  const payload=clone(plan),snap=snapshot(),unit=getUnit(),generation=getGeneration(),call=seq;const valid=()=>unit===getUnit()&&generation===getGeneration()&&call===seq&&visible()&&mode==="planner"&&!!plan;
  saving=true;failed=false;status("Saving changes…");controls();
  try{
   const r=await client.rpc("save_toolbox_trip_plan",{p_unit_id:unit,p_id:payload.id,p_expected_version:payload.version,p_title:payload.title,p_start:payload.start_date,p_end:payload.end_date,p_status:payload.status,p_general:payload.general,p_adult:staff?payload.adult_details:null});
   if(!valid())return;
   if(r.error||!validPlan(r.data)||(payload.id&&r.data.id!==payload.id)){failed=true;status(r.error?.message==="Trip plan changed; reload before saving"?"Another user changed this plan. Copy unsaved text before refreshing.":"Changes were not saved. Retry Save or copy your text.",true);return;}
   plan.id=r.data.id;plan.version=r.data.version;plan.document_id=r.data.document_id;plan.synced_version=r.data.synced_version;plan.sync_error=r.data.sync_error;plan.updated_at=r.data.updated_at;baseline=snap;
   const idx=plans.findIndex(p=>p.id===plan.id);if(idx<0)plans.push(r.data);else plans[idx]=r.data;
   status("All changes saved.");syncStatus();
  }catch{if(valid()){failed=true;status("Unable to confirm save. Retry Save or copy your text.",true);}}
  finally{if(valid()){saving=false;controls();if(!failed&&dirty())timer=setTimeout(()=>{timer=null;void save();},800);}}
 }
 function parseId(value){const v=value.trim();if(!v)return null;if(docId.test(v))return v;const m=v.match(/^https:\/\/(?:docs|drive)\.google\.com\/(?:document\/d\/|drive\/(?:u\/\d+\/)?folders\/)([A-Za-z0-9_-]{10,150})(?:[/?#]|$)/);return m?.[1]||null;}
 function adminSnapshot(){return JSON.stringify([el("trip-template").value,el("trip-folder").value,el("trip-drive-enabled").checked]);}
 const adminDirty=()=>!!settings&&adminSnapshot()!==adminBaseline;
 function renderSettings(s){
  settings=s;el("trip-template").value=s.template_id;el("trip-folder").value=s.folder_id||"";el("trip-drive-enabled").checked=s.enabled===true;
  const heartbeat=s.heartbeat?new Date(s.heartbeat):null,connected=heartbeat&&Date.now()-heartbeat.getTime()<20*60*1000;
  el("trip-connection-state").textContent=!s.enabled?"Synchronization disabled.":connected?"Connected · last check "+heartbeat.toLocaleString():"Enabled, awaiting Apps Script connection.";
  adminBaseline=adminSnapshot();el("trip-drive-form").hidden=false;
 }
 function renderAdminPlans(){
  const list=el("trip-admin-plans-list"),search=el("trip-admin-plans-search").value.trim().toLowerCase();
  list.replaceChildren();
  const rows=plans.filter(p=>!search||p.title.toLowerCase().includes(search));
  if(!rows.length)list.append(node("p",plans.length?"No matching trip plans.":"No saved trip plans.","trip-empty"));
  for(const p of rows){
   const row=node("div",undefined,"trip-list-row"),main=node("div");
   main.append(node("strong",p.title),node("small",p.start_date+(p.end_date!==p.start_date?" – "+p.end_date:"")));
   const state=node("span",labels[p.status],"trip-state");state.dataset.state=p.status;
   const actions=node("div",undefined,"trip-admin-row-actions");
   if(p.document_id&&docId.test(p.document_id)){const a=node("a","Google Doc");a.href="https://docs.google.com/document/d/"+p.document_id+"/edit";a.target="_blank";a.rel="noopener noreferrer";actions.append(a);}
   const del=node("button","Delete","danger");del.type="button";del.setAttribute("aria-label","Delete trip plan "+p.title);del.disabled=loading||saving;
   del.addEventListener("click",()=>void deleteAdminPlan(p));actions.append(del);
   row.append(main,state,actions);list.append(row);
  }
  el("trip-admin-plans-refresh").disabled=loading||saving;
 }
 async function deleteAdminPlan(p){
  if(mode!=="admin"||!visible()||!getAdminUnit()||loading||saving||!plans.includes(p))return;
  if(!window.confirm('Permanently delete "'+p.title+'" ('+p.start_date+') from Basecamp? This cannot be undone. Any existing Google Doc will remain in Drive.'))return;
  const {unit,valid}=ticket();saving=true;renderAdminPlans();layoutControls();message("trip-admin-plans-status","Deleting trip plan…");
  try{
   const r=await client.rpc("delete_toolbox_trip_plan",{p_unit_id:unit,p_id:p.id,p_expected_version:p.version});
   if(!valid())return;
   if(r.error||r.data!==true){
    const reason=r.error?.message;
    message("trip-admin-plans-status",reason==="Trip plan changed; refresh before deleting"?"This plan has changed or was already deleted. Refresh Plans before trying again.":reason==="Trip plan is synchronizing; retry later"?"Google Docs synchronization is in progress. Refresh Plans and retry once it finishes.":"Delete could not be confirmed. Refresh Plans to check the record and verify administrator access.",true);return;
   }
   plans=plans.filter(x=>x.id!==p.id);
   message("trip-admin-plans-status","Trip plan deleted from Basecamp. Any Google Doc remains in Drive.");
  }catch{if(valid())message("trip-admin-plans-status","Delete could not be confirmed. Refresh Plans to check the record.",true);}
  finally{if(valid()){saving=false;renderAdminPlans();layoutControls();}}
 }
 async function refreshAdminPlans(){
  if(mode!=="admin"||!visible()||!getAdminUnit()||loading||saving)return;
  const {unit,valid}=ticket();loading=true;renderAdminPlans();layoutControls();message("trip-admin-plans-status","Loading trip plans…");
  try{
   const r=await client.rpc("list_toolbox_trip_plans",{p_unit_id:unit});
   if(!valid())return;
   if(r.error||!Array.isArray(r.data)||!r.data.every(validSummary))throw Error("List");
   plans=r.data;message("trip-admin-plans-status","");
  }catch{if(valid()){plans=[];message("trip-admin-plans-status","Trip plans unavailable. Verify administrator access and refresh.",true);}}
  finally{if(valid()){loading=false;renderAdminPlans();layoutControls();}}
 }
 async function openAdmin(){
  reset();mode="admin";loading=true;const {unit,valid}=ticket();message("trip-drive-admin-status","Loading Drive settings…");
  try{const [r,l]=await Promise.all([client.rpc("get_toolbox_trip_drive_settings",{p_unit_id:unit}),Promise.resolve(client.rpc("get_toolbox_trip_layout",{p_unit_id:unit})).catch(()=>null)]);if(!valid())return;if(r.error||!r.data||typeof r.data.template_id!=="string")throw Error("Settings");renderSettings(r.data);acceptLayout(l);message("trip-drive-admin-status","");}
  catch{if(valid())message("trip-drive-admin-status","Drive settings unavailable. Verify administrator access.",true);}
  finally{if(valid()){loading=false;layoutControls();if(settings){el("trip-admin-plans").hidden=false;void refreshAdminPlans();}}}
 }
 async function saveSettings(rotate){
  if(mode!=="admin"||!settings||loading||saving||!visible())return;
  const template=parseId(el("trip-template").value),folder=parseId(el("trip-folder").value),enabled=el("trip-drive-enabled").checked;
  if(!template||el("trip-folder").value.trim()&&!folder||enabled&&!folder){message("trip-drive-admin-status","Enter valid template and private folder links or IDs.",true);return;}
  if(rotate&&settings.paired&&!window.confirm("Replace the connection key? The old Apps Script connection stops working."))return;
  saving=true;const {unit,valid}=ticket();el("trip-settings-save").disabled=true;el("trip-pair").disabled=true;el("trip-key").value="";el("trip-key-wrap").hidden=true;
  try{const r=await client.rpc("save_toolbox_trip_drive_settings",{p_unit_id:unit,p_expected_version:settings.version,p_template_id:template,p_folder_id:folder,p_enabled:enabled,p_rotate:rotate});if(!valid())return;if(r.error||!r.data){message("trip-drive-admin-status","Unable to save Drive settings. Generate a key before enabling, and verify folder settings.",true);return;}renderSettings(r.data);if(r.data.connection_key){el("trip-key").value=r.data.connection_key;el("trip-key-wrap").hidden=false;delete settings.connection_key;}message("trip-drive-admin-status","Settings saved.");}
  catch{if(valid())message("trip-drive-admin-status","Unable to save settings.",true);}
  finally{if(valid()){saving=false;el("trip-settings-save").disabled=false;el("trip-pair").disabled=false;layoutControls();}}
 }
 el("trip-layout-open").addEventListener("click",()=>{if(canDesign()&&!saving)layoutDesigner.open();});
 el("trip-new").addEventListener("click",()=>{if(!loading&&!saving&&mode==="planner")newPlan();});
 el("trip-back").addEventListener("click",()=>{if(linked){linked.back();return;}if(canLeave())archive();});
 el("trip-edit-linked").addEventListener("click",()=>{if(!loading&&!saving&&readOnly&&canEditPlan()){readOnly=false;renderEditor();baseline=snapshot();status("All changes saved.");if(!calendarReady)void loadCalendarOptions();}});
 el("trip-reload").addEventListener("click",()=>{if(!canLeave())return;const id=plan?.id;if(id||linked){if(!readOnly&&!calendarReady)void loadCalendarOptions();void openPlan(id);}else void open();});
 el("trip-retry").addEventListener("click",()=>{failed=false;void save();});
 el("trip-duplicate").addEventListener("click",()=>{if(staff&&plan?.id&&canLeave())newPlan(plan);});
 el("trip-print").addEventListener("click",()=>{if(plan?.id&&!dirty()&&!saving){document.body.classList.add("trip-printing");try{window.print();}finally{document.body.classList.remove("trip-printing");}}else if(plan)void save();});
 for(const id of ["trip-year","trip-filter-status","trip-filter-name"])el(id).addEventListener(id==="trip-filter-name"?"input":"change",renderList);
 eventSelect.addEventListener("change",controls);
 function applyEventSelection(){
  const e=eventSelect.value!==""?events[Number(eventSelect.value)]:null;
  if(mode!=="planner"||!visible()||!editable()||loading||saving||calendarLoading||!calendarReady||!e)return;
  const reference=window.BasecampTripCalendar.reference(e);
  if(plan.id){
   if(plan.general.band_event===reference)return;
   // Linking a saved plan must never overwrite its content or other unsaved edits.
   plan.general.band_event=reference;mobileLinkEditing=false;changed();return;
  }
  plan.title=e.title.slice(0,160);plan.start_date=eventDate(e.starts_at,e.all_day);plan.end_date=eventDate(e.ends_at,e.all_day,true);plan.general.destination=String(e.location||"").slice(0,500);plan.general.address=String(e.location||"").slice(0,500);plan.general.departure_time=e.all_day?"":eventTime(e.starts_at);plan.general.pickup_time=e.all_day?"":eventTime(e.ends_at);plan.general.band_event=reference;renderEditor();changed();
 }
 eventButton.addEventListener("click",applyEventSelection);
 mobileChange.addEventListener("click",()=>{
  if(!plan?.id||mobileChange.disabled||mobileLinkEditing||!editable())return;
  selectLinkedEvent();mobileLinkEditing=true;controls();eventSelect.focus?.();
 });
 mobileCancel.addEventListener("click",()=>{
  if(mobileCancel.disabled)return;
  mobileLinkEditing=false;selectLinkedEvent();controls();mobileChange.focus?.();
 });
 mobileSave.addEventListener("click",()=>{
  if(mobileSave.disabled)return;
  applyEventSelection();mobileChange.focus?.();void save();
 });
 el("trip-form").addEventListener("submit",e=>{e.preventDefault();void save();});
 el("trip-drive-form").addEventListener("submit",e=>{e.preventDefault();void saveSettings(false);});
 el("trip-pair").addEventListener("click",()=>void saveSettings(true));
 el("trip-drive-reload").addEventListener("click",()=>{if(!saving&&(!adminDirty()||window.confirm("Discard unsaved Drive settings?")))void openAdmin();});
 el("trip-admin-plans-refresh").addEventListener("click",()=>void refreshAdminPlans());
 el("trip-admin-plans-search").addEventListener("input",renderAdminPlans);
 el("trip-key-copy").addEventListener("click",async()=>{if(!el("trip-key").value)return;try{await navigator.clipboard.writeText(el("trip-key").value);message("trip-drive-admin-status","Connection key copied.");}catch{el("trip-key").type="text";el("trip-key").select();message("trip-drive-admin-status","Copy the selected connection key privately.");}});
 window.addEventListener("beforeunload",e=>{if(visible()&&(dirty()||saving||mode==="admin"&&adminDirty())){e.preventDefault();e.returnValue="";}});
 return {open,openAdmin,close:reset,reset,canLeave};
};
