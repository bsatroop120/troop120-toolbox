"use strict";
// All rich text is treated as untrusted. Reconstruct an allowlisted DOM, never mount stored HTML.
window.BasecampEventInformationRules=(()=>{
 const allowed=new Set(["P","DIV","BR","B","STRONG","I","EM","U","S","STRIKE","H2","H3","H4","UL","OL","LI","BLOCKQUOTE","HR","A"]);
 const discard=new Set(["SCRIPT","STYLE","IFRAME","OBJECT","EMBED","SVG","MATH","TEMPLATE","NOSCRIPT","IMG","VIDEO","AUDIO","LINK","META","BASE","FORM","INPUT","BUTTON","SELECT","TEXTAREA","OPTION","CANVAS"]);
 function safeLink(value){
  const text=String(value||"").trim();
  if(!/^https?:\/\//i.test(text)||text.length>2048||/[\u0000-\u001f\u007f]/.test(text))return null;
  try{const u=new URL(text);return (u.protocol==="https:"||u.protocol==="http:")&&u.hostname&&!u.username&&!u.password?u.href:null;}catch{return null;}
 }
 function clean(html,doc=document){
  const inert=doc.createElement("template");inert.innerHTML=String(html||"");
  const out=doc.createElement("div");
  function copy(node,parent,depth){
   if(depth>80)return;
   if(node.nodeType===3){parent.append(doc.createTextNode(node.nodeValue||""));return;}
   if(node.nodeType!==1||discard.has(node.tagName))return;
   const tag=node.tagName,href=tag==="A"?safeLink(node.getAttribute("href")):null;
   const target=allowed.has(tag)&&(tag!=="A"||href)?doc.createElement(tag.toLowerCase()):parent;
   if(target!==parent){if(href){target.setAttribute("href",href);target.setAttribute("target","_blank");target.setAttribute("rel","noopener noreferrer");}parent.append(target);}
   for(const child of node.childNodes)copy(child,target,depth+1);
  }
  for(const node of inert.content.childNodes)copy(node,out,0);
  return out;
 }
 function locationMapURL(value){
  if(typeof value!=="string")return null;
  const href=safeLink(value);if(!href)return null;
  let decoded=href;try{decoded=decodeURIComponent(href);}catch{}
  const privateFeed=/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i;
  return [href,decoded].some(v=>privateFeed.test(v))?null:href;
 }
 // Prefer the organizer's link. Otherwise construct an on-click map search from
 // the already-visible physical location, not an event title or a private feed.
 function resolveLocationMap(value,location){
  const supplied=locationMapURL(value);
  if(supplied)return supplied;
  if(typeof location!=="string")return null;
  const address=location.trim().replace(/\s+/g," ");
  if(!address||address.length>300||/^(?:tbd|tba|n\/?a|none|unknown|virtual|online|zoom|teams|remote|location not specified|to be (?:determined|announced|confirmed))[\s.!]*$/i.test(address))return null;
  let decoded=address;try{decoded=decodeURIComponent(address);}catch{}
  if([address,decoded].some(v=>/https?:|www\.|@|calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i.test(v)))return null;
  if(!/[\p{L}\p{N}]/u.test(address))return null;
  const map=new URL("https://www.google.com/maps/search/");
  map.searchParams.set("api","1");map.searchParams.set("query",address);
  return map.href;
 }
 function descriptionContent(value,doc=document){
  const out=doc.createElement("div");
  if(typeof value!=="string"||!value.trim())return out;
  // Use the same inert, allowlisted HTML reconstruction as the native editor.
  // Plain calendar text is inserted as text, never interpreted as markup.
  const html=/<\/?(?:p|div|br|strong|b|em|i|u|ul|ol|li|a|h[1-6]|span|blockquote|table|script|style|img)(?:\s|\/?>)/i.test(value);
  const content=html?clean(value,doc):out;
  if(!html)content.append(doc.createTextNode(value));
  const privateFeed=/calendar\.google\.com\/calendar\/ical\/|\/private-[A-Za-z0-9_-]+\/basic\.ics|api\.scouting\.org\/advancements\/events\/calendar\//i;
  const containsFeed=s=>{let decoded=String(s||"");try{decoded=decodeURIComponent(decoded);}catch{}return privateFeed.test(String(s||""))||privateFeed.test(decoded);};
  if(containsFeed(content.textContent)||Array.from(content.querySelectorAll("a")).some(a=>containsFeed(a.getAttribute("href"))))return doc.createElement("div");
  return content;
 }
 function renderLocation(target,value){
  const location=typeof value==="string"?value.trim():"";
  if(!location){target.textContent="Location not specified";return;}
  const doc=target.ownerDocument,label=doc.createElement("strong");
  label.textContent="Location:";
  target.replaceChildren(label,doc.createTextNode(" "+location));
 }
 return {safeLink,clean,descriptionContent,locationMapURL,resolveLocationMap,renderLocation};
})();

// Only readable rows for navigable patrols may become event destinations.
window.BasecampEventMealPlanRules={visibleRows:(rows,allowed)=>Array.isArray(rows)?rows.filter(p=>typeof p?.id==="string"&&typeof p.patrol_id==="string"&&typeof p.patrol_name==="string"&&allowed(p.patrol_id)):[]};

window.createBasecampEventDetails=function({client,el,getUnit,getGeneration,eventWhen,eventLink,rsvp,goBack,openPacking,openPackingDocument,openTripPlan,openMealPlan=()=>{},canOpenMeal=()=>false,eventChat=()=>{},personalDashboardLabel=()=>"My Scouts"}){
 const rules=window.BasecampEventInformationRules,body=el("event-detail-document"),toolbar=el("event-info-toolbar");
 const nextEventField=el("next-event-field"),nextEventInput=el("event-show-next-event");
 let seq=0,tripSeq=0,current=null,record=null,baseline="",baselineNextEvent=true,editing=false,busy=false,selection=null;
 function defaultNextEvent(event){return window.basecampNextOutingRules?.defaultVisible(event)!==false;}
 const tripLink=el("event-detail-trip-plan");
 const tripDetails=window.createBasecampTripDetails?.({
  client,el,getReferences:tripReferences,isCurrent:context=>current===context&&valid(seq,context.unit,context.generation)
 });
 const mealLink=el("event-detail-meal-plan"),mealChoices=el("event-meal-choices");
 let mealRows=[],mealSeq=0;
 const mealDescription="Meal Plan, Duty Roster, and Shopping List";
 // Touch users retain the same button; only fine-pointer devices receive a hover tip.
 const mealHover=window.matchMedia?.("(hover: hover) and (pointer: fine)");
 function syncMealHint(){if(mealHover?.matches)mealLink.title=mealDescription;else mealLink.removeAttribute("title");}
 syncMealHint();mealHover?.addEventListener?.("change",syncMealHint);
 function closeMealChoices(){mealChoices.hidden=true;if(mealRows.length>1)mealLink.setAttribute("aria-expanded","false");else mealLink.removeAttribute("aria-expanded");}
 function resetMealLink(){
  mealSeq++;mealRows=[];mealLink.hidden=true;closeMealChoices();mealChoices.replaceChildren();
 }
 async function loadMealLink(){
  resetMealLink();
  const context=current,ticket=mealSeq,key=window.BasecampMealPlanEventKey?.(context?.event);
  if(!context||!key||context.summaryOnly)return;
  const live=()=>ticket===mealSeq&&current===context&&getUnit()===context.unit&&getGeneration()===context.generation&&!el("event-details-panel").hidden;
  try{
   // Existing row-level security limits metadata to readable patrols in the active unit.
   const {data,error}=await client.from("toolbox_meal_plans").select("id,patrol_id,patrol_name").eq("unit_id",context.unit).eq("event_key",key).order("patrol_name").limit(500);
   if(!live()||error)return;
   mealRows=window.BasecampEventMealPlanRules.visibleRows(data,id=>canOpenMeal(context,id));
   mealLink.hidden=!mealRows.length;
   if(mealRows.length>1){
    mealLink.setAttribute("aria-expanded","false");
    for(const p of mealRows){
     const b=document.createElement("button");b.type="button";b.className="secondary";b.textContent=p.patrol_name;
     b.addEventListener("click",()=>{if(live()&&!mealLink.disabled&&canOpenMeal(context,p.patrol_id))openMealPlan(context,p);});
     mealChoices.append(b);
    }
   }
  }catch{/* Keep event details usable; Refresh retries the authorized lookup. */}
 }
 mealLink.addEventListener("click",()=>{
  if(!current||mealLink.hidden||mealLink.disabled||!valid(seq,current.unit,current.generation))return;
  if(mealRows.length===1){const p=mealRows[0];if(canOpenMeal(current,p.patrol_id))openMealPlan(current,p);}
  else if(mealRows.length>1){mealChoices.hidden=!mealChoices.hidden;mealLink.setAttribute("aria-expanded",String(!mealChoices.hidden));}
 });
 const packingField=el("event-packing-field"),packingSelect=el("event-packing-select"),packingLink=el("event-packing-link");
 let draftPackingId=null,catalogSeq=0,catalogReady=false,packingChoices=new Map();
 const nativePacking=window.createBasecampEventResourcePacking?.({client,el,getUnit,getGeneration,onAttached:()=>{if(record?.version===0&&!busy&&!editing)void load();}})||null;
 function tripReferences(context){
  if (current!==context||!valid(seq,context.unit,context.generation)) return {};
  const packing=nativePacking?.references(context)||[];
  const published=savedPacking();
  if(published)packing.unshift({title:published.title,open:()=>packingLink.click()});
  return {
   packing_list:packing,
   meal_plan:mealRows.filter(row=>canOpenMeal(context,row.patrol_id)).map(row=>({
    title:row.patrol_name,open:()=>{if(current===context&&canOpenMeal(context,row.patrol_id))openMealPlan(context,row);}
   }))
  };
 }
 function savedPacking(){const doc=record?.packing_document;return doc?{...doc,id:"doc:"+doc.id,title:doc.label,category:"google-document"}:record?.packing_list||null;}
 function supportsPacking(){return !!record&&Object.hasOwn(record,"packing_list");}
 // Use only the member-visible Packing Lists layout to label choices from the
 // existing event-authorized catalog. The catalog still determines what can be saved.
 function packingOptions(rows=[],masters=[],copies=[],documents=[],layout=[]){
  const sections=new Map(),masterSections=new Map();
  for(const page of layout){
   if(page.anchor!=="packing"||page.hidden)continue;
   for(const section of page.sections||[]){
    if(section.hidden||!section.label)continue;
    for(const button of section.buttons||[]){
     if(button.hidden)continue;
     if(button.kind==="google-document")sections.set(button.id,section.label);
     if(button.kind==="checklist"&&!masterSections.has(button.target))masterSections.set(button.target,section.label);
    }
   }
  }
  packingChoices=new Map(rows.map(row=>[row.id,{title:row.display_title||row.title,section:"Packing Lists"}]));
  for(const d of documents)packingChoices.set("doc:"+d.id,{title:d.label,section:sections.get(d.id)||"Packing Lists",document:d});
  const saved=savedPacking();
  if(saved&&!packingChoices.has(saved.id))packingChoices.set(saved.id,{title:saved.title,section:sections.get(saved.id.replace(/^doc:/,""))||"Saved Selection"});
  for(const m of masters)packingChoices.set("native:"+m.id,{title:m.title+" (attach interactive copy)",section:masterSections.get(m.id)||"Packing Lists",master:m});
  for(const c of copies)packingChoices.set("copy:"+c.id,{title:c.title+" (already attached)",section:"Attached Copies",disabled:true});
  const empty=document.createElement("option");empty.value="";empty.textContent="None";
  packingSelect.replaceChildren(empty);
  let previousSection=null;
  for(const [id,entry] of [...packingChoices].sort((a,b)=>a[1].section.localeCompare(b[1].section)||a[1].title.localeCompare(b[1].title)||a[0].localeCompare(b[0]))){
   if(entry.section!==previousSection){packingSelect.append(document.createElement("hr"));previousSection=entry.section;}
   const option=document.createElement("option");option.value=id;option.textContent=entry.section+" – "+entry.title;option.disabled=!!entry.disabled;packingSelect.append(option);
  }
  packingSelect.value=draftPackingId||"";
 }
 async function interactivePackingOptions(unit,key){
  if(!nativePacking)return {masters:[],copies:[]};
  const {data,error}=await client.rpc("get_toolbox_event_resource_packing",{p_unit_id:unit,p_event_key:key});
  if(error){
   if(["PGRST202","42883"].includes(error.code)||error.message==="Event packing has ended")return {masters:[],copies:[]};
   throw error;
  }
  if(!data||typeof data.can_manage!=="boolean"||!Array.isArray(data.masters)||!Array.isArray(data.lists))throw Error("Interactive packing lists unavailable");
  const validMaster=m=>typeof m.id==="string"&&typeof m.title==="string"&&Number.isInteger(m.version)&&m.version>0;
  const validCopy=c=>typeof c.id==="string"&&typeof c.title==="string";
  if(!data.masters.every(validMaster)||!data.lists.every(validCopy))throw Error("Invalid packing list catalog");
  return {masters:data.can_manage&&data.lists.length<12?data.masters:[],copies:data.lists};
 }
 async function loadPackingOptions(){
  const ticket=++catalogSeq,{unit,key,generation}=current,request=seq;
  catalogReady=false;packingOptions();controls();
  const [interactive,docs,navigation]=await Promise.allSettled([interactivePackingOptions(unit,key),Object.hasOwn(record,"packing_document")?client.rpc("get_toolbox_event_packing_documents",{p_unit_id:unit,p_event_key:key}).then(({data,error})=>{if(error||!Array.isArray(data))throw Error();return data;}):Promise.resolve([]),Object.hasOwn(record,"packing_document")?client.rpc("get_toolbox_admin_navigation_layout",{p_unit_id:unit,p_edit:false}).then(({data,error})=>{if(error||!Array.isArray(data?.items))throw Error();return data.items;}):Promise.resolve([])]);
  if(ticket!==catalogSeq||!editing||!valid(request,unit,generation))return;
  const rows=[];
  const {masters,copies}=interactive.status==="fulfilled"?interactive.value:{masters:[],copies:[]};
  packingOptions(rows,masters,copies,docs.status==="fulfilled"?docs.value:[],navigation.status==="fulfilled"?navigation.value:[]);
  catalogReady=interactive.status==="fulfilled"&&docs.status==="fulfilled";
  controls();
  if(interactive.status==="rejected"||docs.status==="rejected")status("Some packing lists could not be loaded. Existing selections are retained; reopen Edit to retry.",true);
  else if(navigation.status==="rejected")status("Packing list section names are unavailable. Reopen Edit to retry.",true);
 }
 function status(text,error=false){const n=el("event-detail-status");n.textContent=text;n.dataset.error=String(error);}
 function snapshot(){const sanitized=rules.clean(body.innerHTML);return sanitized.textContent.trim()||sanitized.querySelector("hr")?sanitized.innerHTML:"";}
 function dirty(){return editing&&(snapshot()!==baseline||draftPackingId!==(savedPacking()?.id||null)||nextEventInput.checked!==baselineNextEvent);}
 function canLeave(){return !busy&&(!dirty()||window.confirm("Discard unsaved event information?"))&&(!nativePacking||nativePacking.canLeave());}
 function controls(){
  const ready=!!record,canEdit=ready&&record.can_edit===true;
  nextEventField.hidden=!editing||!canEdit;nextEventInput.disabled=busy||!editing||!canEdit;
  el("event-info-edit").hidden=!canEdit||editing;
  el("event-info-save").hidden=el("event-info-cancel").hidden=!editing;
  el("event-info-print").hidden=!ready;
  el("event-info-print").disabled=!ready||busy;
  toolbar.hidden=!editing;
  tripLink.disabled=busy||editing;
  tripDetails?.setEditing(editing);
  mealLink.disabled=busy||editing;if(mealLink.disabled)closeMealChoices();
  for(const b of toolbar.querySelectorAll("button"))b.disabled=busy||!editing;
  for(const id of ["event-info-edit","event-info-save","event-info-cancel","event-detail-refresh","event-detail-back"])el(id).disabled=busy;
  el("event-detail-refresh").hidden=current?.summaryOnly===true;
  body.contentEditable=String(editing&&!busy);
  body.setAttribute("aria-readonly",String(!editing||busy));
  body.setAttribute("role",editing?"textbox":"region");
  if(editing)body.setAttribute("aria-multiline","true");else body.removeAttribute("aria-multiline");
  body.dataset.placeholder=editing?"Enter event details, instructions, costs, links and other information…":"No event information has been added yet.";
  el("event-info-hint").hidden=!editing;
  packingField.hidden=!editing||!canEdit||!supportsPacking();
  packingSelect.disabled=busy||!catalogReady||packingField.hidden;
  const linked=savedPacking();packingLink.hidden=editing||!ready||!linked;
  packingLink.disabled=busy;packingLink.textContent=linked?linked.title:"";packingLink.title=linked?"Open packing list: "+linked.title:"";
  body.hidden=!ready;
  nativePacking?.setSuspended(!ready||editing||busy||current?.summaryOnly===true);
 }
 function showDescription(value,mapURL,location){
  const section=el("event-detail-description"),target=el("event-detail-description-text");
  const safe=rules.descriptionContent(value);
  target.replaceChildren(...safe.childNodes);
  const hasDescription=!!target.textContent.trim();
  const map=el("event-detail-location-map"),href=rules.resolveLocationMap(mapURL,location);
  el("event-detail-description-heading").hidden=target.hidden=!hasDescription;
  map.hidden=!href;
  if(href)map.href=href;else map.removeAttribute("href");
  section.hidden=!hasDescription&&!href;
 }
 function clearPrintSheet(){
  document.body.classList.remove("event-information-print-mode");
  document.getElementById("event-information-print-sheet")?.remove();
 }
 function printInformation(){
  if(!current||!record||busy||body.hidden||!valid(seq,current.unit,current.generation))return;
  // Print exactly the current document, not the header, RSVP list, editor
  // controls or other account data. Re-sanitize unsaved edits as well.
  const content=rules.clean(body.innerHTML);
  if(!content.textContent.trim()&&!content.querySelector("hr")){status("There is no event information to print.");return;}
  clearPrintSheet();
  const sheet=document.createElement("div");sheet.id="event-information-print-sheet";sheet.setAttribute("aria-hidden","true");
  sheet.append(...content.childNodes);document.body.append(sheet);
  document.body.classList.add("event-information-print-mode");
  try{window.print();}catch{clearPrintSheet();status("Unable to open the print dialog.",true);}
 }
 function reset(){
  eventChat(null);clearPrintSheet();nativePacking?.reset();void tripDetails?.load(null);
  tripLink.hidden=true;resetMealLink();
  showDescription(null);
  seq++;tripSeq++;catalogSeq++;current=null;record=null;baseline="";baselineNextEvent=true;nextEventInput.checked=true;nextEventField.hidden=true;editing=false;busy=false;selection=null;draftPackingId=null;catalogReady=false;packingOptions();
  el("event-detail-title").textContent="";el("event-detail-when").textContent="";el("event-detail-location").textContent="";el("event-detail-source").textContent="";
  el("event-detail-rsvp").replaceChildren();body.replaceChildren();el("event-detail-synced").textContent="";
  el("event-detail-source-link").hidden=true;el("event-detail-source-link").removeAttribute("href");status("");controls();el("event-detail-refresh").disabled=true;
 }
 function valid(ticket,unit,generation){return ticket===seq&&current&&getUnit()===unit&&getGeneration()===generation&&!el("event-details-panel").hidden;}
 function show(data){
  if(!data||typeof data.body_html!=="string"||!Number.isInteger(data.version)||data.version<0||typeof data.can_edit!=="boolean")throw Error("Invalid event information");
  if(data.packing_list!=null&&(typeof data.packing_list.id!=="string"||typeof data.packing_list.title!=="string"||typeof data.packing_list.category!=="string"))throw Error("Invalid event packing list");
  if(data.show_in_next_event!=null&&typeof data.show_in_next_event!=="boolean")throw Error("Invalid event information");
   record=data;editing=false;selection=null;catalogSeq++;catalogReady=false;draftPackingId=savedPacking()?.id||null;
   baselineNextEvent=typeof data.show_in_next_event==="boolean"?data.show_in_next_event:defaultNextEvent(current?.event);nextEventInput.checked=baselineNextEvent;packingOptions();
  const sanitized=rules.clean(data.body_html);
  if(sanitized.textContent.trim()||sanitized.querySelector("hr"))body.replaceChildren(...sanitized.childNodes);else body.replaceChildren();
  baseline=snapshot();
  el("event-detail-synced").textContent=Number.isFinite(Date.parse(data.updated_at))?"Last updated: "+new Date(data.updated_at).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET":"";
  controls();
 }
 const knownErrors=new Set(["Calendar is hidden","Calendar event unavailable","Conflicting event information records","Event information changed; refresh before saving","Adult leadership access required","Event information capacity reached","Invalid event information","Packing list unavailable"]);
 async function loadTripLink(){
  const ticket=++tripSeq,context=current,{key,annualYear,unit,generation}=context;
  try{
   const {data,error}=await client.rpc("get_toolbox_event_trip_plan",{p_unit_id:unit,p_event_key:key,p_annual_year:annualYear});
   // Saving the document does not invalidate a lookup for the same event.
   if(ticket===tripSeq&&current===context&&getUnit()===unit&&getGeneration()===generation&&!el("event-details-panel").hidden)tripLink.hidden=!!error||data?.linked!==true;
  }catch{/* Event information remains usable while Trip Planner is unavailable. */}
 }
 async function load(){
  if(!current||busy||current.summaryOnly)return;
  const {key,unit,generation}=current,ticket=++seq;
  tripLink.hidden=true;
  busy=true;editing=false;selection=null;record=null;baseline="";catalogSeq++;catalogReady=false;draftPackingId=null;packingOptions();body.replaceChildren();el("event-detail-synced").textContent="";controls();status("Loading event information…");
  // A linked plan remains available when the separate event document cannot load.
  void loadTripLink();void loadMealLink();void tripDetails?.load(current);nativePacking?.reset();
  try{
   const {data,error}=await client.rpc("get_toolbox_event_information",{p_unit_id:unit,p_event_key:key});
   if(!valid(ticket,unit,generation))return;if(error)throw error;show(data);status("");void nativePacking?.open(current);
  }catch(error){if(valid(ticket,unit,generation)){
   const unavailable=error?.message==="Calendar is hidden"||error?.message==="Calendar event unavailable";
   status(unavailable?"This event is no longer available in the visible calendars.":knownErrors.has(error?.message)?error.message:"Unable to load event information. Try Refresh.",true);
   if(unavailable){resetMealLink();el("event-detail-rsvp").replaceChildren();showDescription(null);}
  }}finally{if(valid(ticket,unit,generation)){busy=false;controls();}}
 }
 function open(e,back,options={}){
  reset();
  const annual=back==="annual-calendar-panel",summaryOnly=annual&&options.summaryOnly===true;
  const key=summaryOnly?e.event_key:window.BasecampRSVPRules.key(e),unit=getUnit(),generation=getGeneration();if(!key||!unit)return;
  current={key,unit,generation,back:["dashboard-panel","my-scouts-panel","annual-calendar-panel"].includes(back)?back:"overview-panel",annualYear:annual&&Number.isInteger(options.annualYear)?options.annualYear:null,summaryOnly,event:e,options};
  el("event-detail-back").textContent=current.back==="annual-calendar-panel"?"← Back to Annual Calendar":current.back==="dashboard-panel"?"← Back to Dashboard":current.back==="my-scouts-panel"?"← Back to "+personalDashboardLabel():"← Back to Upcoming Events";
  eventChat(e,current.annualYear);
  el("event-detail-title").textContent=e.title;
  el("event-detail-when").textContent=eventWhen(e,true);
  rules.renderLocation(el("event-detail-location"),e.location);
  showDescription(e.source==="scoutbook"?e.description:e.scoutbook_description,e.source==="scoutbook"?e.location_url:e.scoutbook_location_url,e.source==="scoutbook"?e.location:e.scoutbook_location);
  const label=summaryOnly&&typeof options.sourceName==="string"?options.sourceName:window.BasecampEventSources.label(e)||"BAND";el("event-detail-source").textContent=label+(e.archived===true?" (archived)":"");
  const external=eventLink(e.event_url);if(label==="BAND"&&external){const a=el("event-detail-source-link");a.href=external;a.hidden=false;}
  if(summaryOnly){controls();if(e.archived===true&&["google","scoutbook"].includes(e.source))void loadTripLink();status(e.archived===true?"Archived calendar event. Live event information and RSVP are unavailable.":"Calendar summary only. Event information and RSVP are not available for this calendar.");return;}
  el("event-detail-rsvp").append(rsvp.button(e));void rsvp.refresh();void load();
 }
 function edit(){
  if(busy||!record?.can_edit||editing||(nativePacking&&!nativePacking.canLeave()))return;
  editing=true;selection=null;draftPackingId=savedPacking()?.id||null;controls();status("");body.focus();if(supportsPacking())void loadPackingOptions();
 }
 function cancel(){
  if(!editing||busy||!canLeave())return;show(record);status("");
 }
 async function save(){
  if(!current||busy||!editing||!record?.can_edit)return;
  const html=snapshot();
  if(html.length>100000){status("Event information is too long (100,000 characters including formatting).",true);return;}
  const {key,unit,generation}=current,ticket=++seq;
  const master=packingChoices.get(draftPackingId)?.master;
  // Adding an independent interactive copy must not discard an imported link
  // or another event copy. Existing copies remain editable in the event panel.
  const chosen=master?(savedPacking()?.id||null):draftPackingId;
  const documentId=chosen?.startsWith("doc:")?chosen.slice(4):null;
  const publishedId=documentId?null:chosen;
  const keepDocument=Object.hasOwn(record,"packing_document")&&(master||chosen===(savedPacking()?.id||null));
  busy=true;controls();status("Saving event information…");
  try{
   const args={p_unit_id:unit,p_event_key:key,p_body_html:html,p_expected_version:record.version,p_show_in_next_event:nextEventInput.checked};
   const {data,error}=await (Object.hasOwn(record,"packing_document")?client.rpc("save_toolbox_event_information_with_document",{...args,p_packing_list_id:publishedId,p_document_id:keepDocument?null:documentId,p_keep_document:!!keepDocument}):supportsPacking()?client.rpc("save_toolbox_event_information_with_packing_and_next_event",{...args,p_packing_list_id:publishedId}):client.rpc("save_toolbox_event_information_with_next_event",args));
   if(!valid(ticket,unit,generation))return;if(error)throw error;
   show(data);
   window.dispatchEvent(new CustomEvent("basecamp-next-event-setting-saved",{detail:{unit,eventKey:key,show:nextEventInput.checked}}));
   if(master){
    // Reuse the server's permission, unit, source version and capacity checks.
    // Attach only after the optimistic document save succeeds.
    let attached=false;
    try{
     const result=await client.rpc("attach_toolbox_event_resource_packing",{p_unit_id:unit,p_event_key:key,p_card_id:master.id,p_expected_version:master.version});
     attached=!result.error&&Array.isArray(result.data?.lists);
    }catch{/* The document is saved; attachment outcome is not confirmed. */}
    if(!valid(ticket,unit,generation))return;
    void nativePacking?.open(current);
    status(attached?"Event information saved. Independent packing checklist attached.":"Event information saved, but the interactive checklist attachment was not confirmed. Refresh before retrying.",!attached);
   }else status("Event information saved.");
  }catch(error){if(valid(ticket,unit,generation)){
   status(error?.message==="Event information changed; refresh before saving"?"Another leader saved changes. Copy your edits before refreshing; your draft is still here.":knownErrors.has(error?.message)?error.message+" Your draft is still here.":"Unable to save. Your draft is still here.",true);
  }}finally{if(valid(ticket,unit,generation)){busy=false;controls();}}
 }
 function restoreSelection(){
  body.focus();
  if(selection&&body.contains(selection.commonAncestorContainer)){const s=window.getSelection();s.removeAllRanges();s.addRange(selection);}
 }
 function rememberSelection(){
  const s=window.getSelection();if(editing&&s?.rangeCount&&body.contains(s.anchorNode)&&body.contains(s.focusNode))selection=s.getRangeAt(0).cloneRange();
 }
 function insertLink(){
  restoreSelection();
  const s=window.getSelection(),selected=s?.toString()||"";
  const anchor=s?.anchorNode?.parentElement?.closest("a");
  const existing=anchor&&body.contains(anchor)?anchor.getAttribute("href"):"";
  const input=window.prompt("Link address (https:// or http://)",existing||"https://");
  if(input===null)return;
  const href=rules.safeLink(input);
  if(!href){status("Enter a valid http:// or https:// link without credentials.",true);return;}
  restoreSelection();
  if(selected){document.execCommand("createLink",false,href);}
  else if(anchor&&body.contains(anchor)){anchor.setAttribute("href",href);anchor.setAttribute("target","_blank");anchor.setAttribute("rel","noopener noreferrer");}
  else{
   const label=window.prompt("Text to display for the link",href);if(label===null)return;
   restoreSelection();const a=document.createElement("a");a.setAttribute("href",href);a.setAttribute("target","_blank");a.setAttribute("rel","noopener noreferrer");a.textContent=label.trim()||href;
   document.execCommand("insertHTML",false,a.outerHTML);
  }
  status("");rememberSelection();
 }
 tripLink.addEventListener("click",()=>{
  if(!current||tripLink.hidden||tripLink.disabled||!valid(seq,current.unit,current.generation))return;
  openTripPlan(current);
 });
 el("event-detail-back").addEventListener("click",()=>goBack(current?.back||"overview-panel",current?.annualYear??null));
 el("event-detail-refresh").addEventListener("click",()=>{if(canLeave())void load();});
 packingSelect.addEventListener("change",()=>{if(editing&&!busy&&catalogReady){const value=packingSelect.value||null,choice=packingChoices.get(value);if(value===null||(choice&&!choice.disabled))draftPackingId=value;else packingSelect.value=draftPackingId||"";}});
 packingLink.addEventListener("click",()=>{const row=savedPacking();if(!editing&&!busy&&row&&current&&valid(seq,current.unit,current.generation)){if(row.category==="google-document")openPackingDocument?.(record.packing_document,current);else openPacking?.(row.category,row.id,current);}});
 el("event-info-edit").addEventListener("click",edit);
 el("event-info-cancel").addEventListener("click",cancel);
 el("event-info-save").addEventListener("click",()=>void save());
 el("event-info-print").addEventListener("click",printInformation);
 window.addEventListener("afterprint",clearPrintSheet);
 document.addEventListener("selectionchange",rememberSelection);
 for(const b of toolbar.querySelectorAll("button")){
  b.addEventListener("mousedown",event=>{event.preventDefault();rememberSelection();});
  b.addEventListener("click",()=>{
   if(!editing||busy)return;
   const command=b.dataset.command;if(command==="link"){insertLink();return;}
   restoreSelection();document.execCommand(command,false,b.dataset.value||null);rememberSelection();
  });
 }
 body.addEventListener("click",event=>{if(editing&&event.target.closest?.("a"))event.preventDefault();});
 body.addEventListener("paste",event=>{
  event.preventDefault();if(!editing||busy)return;
  const html=event.clipboardData?.getData("text/html");
  if(html){const safe=rules.clean(html);document.execCommand("insertHTML",false,safe.innerHTML);}
  else document.execCommand("insertText",false,event.clipboardData?.getData("text/plain")||"");
 });
 body.addEventListener("drop",event=>event.preventDefault());
 body.addEventListener("keydown",event=>{if(editing&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="s"){event.preventDefault();void save();}});
 window.addEventListener("beforeunload",event=>{if(busy||dirty()){event.preventDefault();event.returnValue="";}});
 reset();
 return {open,reset,canLeave,isCurrent:context=>current===context};
};
