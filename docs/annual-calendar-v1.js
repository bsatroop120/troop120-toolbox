"use strict";
window.createBasecampAnnualCalendar=function({client,el,getUnit,getActor,getGeneration,canAdmin=()=>false,openEvent=()=>{},pageState,getCache=()=>null}){
 const model=window.BasecampAnnualModel,legacyLabels={scoutbook:"Scoutbook",band:"BAND",google:"Google Calendar"};
 const legacyKeys=Object.keys(legacyLabels),selected=Object.create(null),types=Object.create(null);
 let catalog=model.defaultCatalog(),definitions=model.catalogMap(catalog);
 let labels={...legacyLabels},keys=[...legacyKeys],sourceAccess={},seq=0,events=[],visibility=null,coverage={},unitContext=null,actorContext=null,loaded=false,editSeq=0,printing=false,supplementalAvailable=false,holidayFeed=null,editMode=false,editBusy=false;
 const panel=()=>el("annual-calendar-panel"),sheet=()=>el("annual-calendar-sheet"),yearSelect=()=>el("annual-calendar-year");
 const prefContext=()=>({unit:getUnit(),actor:getActor(),generation:getGeneration()});
 const preferenceRules=window.BasecampAnnualPreferences,preferences=preferenceRules.create(client,prefContext);
 let preferencesReady=false,preferenceFailed=false,pendingPreferences=0,preferenceEpoch=0;
 const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const message=(s,error=false,quiet=false)=>{const n=el("annual-calendar-status");n.dataset.quiet=String(quiet&&!error);n.textContent=s;n.dataset.error=String(error);};
 const valid=(ticket,u,a,g)=>ticket===seq&&u===getUnit()&&a===getActor()&&g===getGeneration()&&!panel().hidden;
 function syncEditMode(){
   for(const id of ["annual-calendar-year","annual-calendar-reload","annual-calendar-reset-filters"]){const node=el(id);node.disabled=editBusy||(id==="annual-calendar-reset-filters"&&!loaded);}
   for(const input of el("annual-calendar-filters").querySelectorAll("input"))input.disabled=editBusy;
   const button=el("annual-calendar-edit-mode"),admin=!!getUnit()&&!!getActor()&&canAdmin()===true;
   if(!admin)editMode=false;
   button.hidden=!admin||panel().hidden;button.disabled=!loaded||printing||editBusy;
   if(editBusy)printControls(true);else if(loaded)printControls(printing||!supplementalAvailable);
   button.textContent=editMode?"Done":"Edit";button.setAttribute("aria-pressed",String(editMode));
   button.title=editMode?"Finish editing event types":"Edit calendar event types";
 }
 let editorAnchor=null,editorMonth=null,editorFrame=0;
 const editorNode=()=>el("annual-calendar-type-editor");
 function closeEditor(restoreFocus=false){
   editSeq++;editBusy=false;
   const editor=editorNode(),anchor=editorAnchor;
   editorAnchor=null;editorMonth=null;
   if(editorFrame){cancelAnimationFrame(editorFrame);editorFrame=0;}
   if(editor.hasAttribute("popover")){try{editor.hidePopover();}catch{}editor.removeAttribute("popover");}
   editor.hidden=true;editor.classList.remove("annual-type-popup");
   editor.removeAttribute("role");editor.removeAttribute("aria-labelledby");editor.removeAttribute("style");
   editor.replaceChildren();
   if(anchor?.isConnected){anchor.setAttribute("aria-expanded","false");if(restoreFocus)anchor.focus({preventScroll:true});}
   syncEditMode();
 }
 function positionEditor(){
   const editor=editorNode();
   if(!editorAnchor||!editorMonth||editor.hidden||!editorMonth.isConnected||panel().hidden)return;
   const viewport=window.visualViewport,margin=10,gap=8;
   const leftEdge=(viewport?.offsetLeft||0)+margin,rightEdge=(viewport?.offsetLeft||0)+(viewport?.width||document.documentElement.clientWidth)-margin;
   let topEdge=(viewport?.offsetTop||0)+margin,bottomEdge=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-margin;
   // Respect the sticky app header and mobile bottom navigation when present.
   const header=document.querySelector(".site-header"),bottomNav=document.querySelector(".mobile-bottom-nav:not([hidden])");
   if(header&&header.getClientRects().length){const r=header.getBoundingClientRect(),style=getComputedStyle(header);if(["sticky","fixed"].includes(style.position)&&r.top<=topEdge&&r.bottom>topEdge)topEdge=r.bottom+margin;}
   if(bottomNav&&bottomNav.getClientRects().length){const r=bottomNav.getBoundingClientRect();if(getComputedStyle(bottomNav).position==="fixed"&&r.top<bottomEdge&&r.bottom>=bottomEdge)bottomEdge=r.top-margin;}
   const width=Math.max(1,Math.min(480,rightEdge-leftEdge)),height=Math.max(1,bottomEdge-topEdge);
   editor.style.width=width+"px";editor.style.maxHeight=height+"px";
   const month=editorMonth.getBoundingClientRect(),trigger=editorAnchor.getBoundingClientRect(),popup=editor.getBoundingClientRect();
   // Prefer the space immediately above this month's heading. When the
   // heading is outside the visible area, use the clicked event as the
   // local anchor. Clamp at viewport edges without scrolling the page.
   const above=(month.top>=topEdge?month.top:trigger.top)-popup.height-gap;
   const left=Math.max(leftEdge,Math.min(month.left+(month.width-popup.width)/2,rightEdge-popup.width));
   const top=Math.max(topEdge,Math.min(above,bottomEdge-popup.height));
   editor.style.left=left+"px";editor.style.top=top+"px";
 }
 function scheduleEditorPosition(){
   if(!editorAnchor||editorFrame)return;
   editorFrame=requestAnimationFrame(()=>{editorFrame=0;positionEditor();});
 }
 function openMonthEditor(anchor,heading,focusTarget){
   const editor=editorNode(),month=anchor.closest(".annual-month");
   if(!month)return;
   editorAnchor=anchor;editorMonth=month;
   anchor.setAttribute("aria-expanded","true");
   heading.id="annual-type-popup-title";
   editor.setAttribute("role","dialog");editor.setAttribute("aria-labelledby",heading.id);
   editor.classList.add("annual-type-popup");editor.hidden=false;
   // Native manual popover uses the top layer, avoiding clipping by the
   // workspace's scroll containers. Fixed positioning is the fallback.
   if(typeof editor.showPopover==="function"){
     editor.setAttribute("popover","manual");
     try{editor.showPopover();}catch{editor.removeAttribute("popover");}
   }
   positionEditor();
   focusTarget.focus({preventScroll:true});
 }
 function finishEventEdit(eventKey){
   const monthKey=editorMonth?.dataset.month;
   closeEditor();render();
   if(!monthKey)return;
   const month=[...sheet().querySelectorAll(".annual-month")].find(m=>m.dataset.month===monthKey);
   const target=month&&[...month.querySelectorAll("button[data-annual-event-keys]")].find(b=>b.dataset.annualEventKeys.split("|").includes(eventKey));
   if(target){target.focus({preventScroll:true});return;}
   const heading=month?.querySelector(".annual-month-heading");
   if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
 }
 function toggleEditMode(){
   if(!loaded||panel().hidden||getUnit()!==unitContext||getActor()!==actorContext||!canAdmin()||printing||editBusy)return;
   editMode=!editMode;closeEditor();render();
 }
 function canNavigate(){return loaded&&!panel().hidden&&getUnit()===unitContext&&getActor()===actorContext&&!printing&&!editBusy;}
 function clearPrint(){document.body.classList.remove("annual-print-mode");const root=el("annual-calendar-print-root");root.classList.remove("annual-print-measure");root.replaceChildren();}
 function printControls(disabled){el("annual-calendar-print").disabled=disabled;}
 function clearSources(){keys=[...legacyKeys];labels={...legacyLabels};sourceAccess={};supplementalAvailable=false;holidayFeed=null;}
 function preferenceMessage(text,error=false){const n=el("annual-calendar-preference-status");n.dataset.quiet=String(!error);n.textContent=text;n.dataset.error=String(error);}
 function clearPreferences(){preferencesReady=false;preferenceFailed=false;pendingPreferences=0;preferenceEpoch++;preferenceMessage("");el("annual-calendar-reset-filters").disabled=true;}
 function reset(){seq++;catalog=model.defaultCatalog();definitions=model.catalogMap(catalog);editMode=false;loaded=false;clearPreferences();closeEditor();events=[];visibility=null;coverage={};loaded=false;printing=false;clearSources();unitContext=null;actorContext=null;for(const store of [selected,types])for(const k of Object.keys(store))delete store[k];sheet().replaceChildren();el("annual-calendar-filters").replaceChildren();yearSelect().replaceChildren();printControls(true);message("");clearPrint();}
 function savePreference(group,key,visible){
   if(!preferencesReady){preferenceMessage("Filters changed for this visit only — saved preferences are unavailable. Reload to retry.",true);return;}
   const c=prefContext(),epoch=preferenceEpoch;pendingPreferences++;preferenceMessage("Saving your filters…");
   void preferences.save(c,group,key,visible).then(ok=>{
     if(epoch!==preferenceEpoch||panel().hidden||c.unit!==getUnit()||c.actor!==getActor()||c.generation!==getGeneration())return;
     pendingPreferences--;
     if(group==="reset"&&ok)preferenceFailed=false;
     if(!ok)preferenceFailed=true;
     if(preferenceFailed)preferenceMessage("Some filter changes could not be saved. Reload to check your saved selections, or reset and try again.",true);
     else preferenceMessage(pendingPreferences?"Saving your filters…":"Filters saved to your account.");
   });
 }
 function checkbox(parent,label,key,store,group,related=[key]){
   const wrap=make("label","annual-filter"),box=make("input");
   box.type="checkbox";box.checked=related.some(k=>store[k]!==false);
   box.addEventListener("change",()=>{
     if(!loaded||editBusy||panel().hidden||getUnit()!==unitContext||getActor()!==actorContext)return;
     for(const k of related)store[k]=box.checked;
     closeEditor();render();
     for(const k of related)savePreference(group,k,box.checked);
   });
   wrap.append(box,document.createTextNode(label));parent.append(wrap);
 }
 function resetFilters(){
   if(!loaded||panel().hidden||getUnit()!==unitContext||getActor()!==actorContext)return;
   for(const store of [selected,types])for(const k of Object.keys(store))delete store[k];
   closeEditor();filters();render();savePreference("reset",null,null);
 }
 function filters(){
   const target=el("annual-calendar-filters");target.replaceChildren();
   const sources=make("fieldset"),sourceTitle=make("legend","","Calendar sources");sources.append(sourceTitle);
   for(const k of keys)if(visibility[k])checkbox(sources,labels[k]+(sourceAccess[k]==="only_me"?" (Only Me)":sourceAccess[k]==="adult_leaders"?" (Adult Leaders Only)":""),k,selected,"source");
   if(!keys.some(k=>visibility[k]))sources.append(make("span","","All sources are disabled by troop administration."));
   const categories=make("fieldset");categories.append(make("legend","","Event types"));
   for(const group of preferenceRules.groupsFor(catalog))checkbox(categories,group.label,group.keys[0],types,"type",group.keys);
   target.append(sources,categories);
 }
 function colorCell(cell,keys,defs){
   const colors=[...new Set(keys.map(k=>defs[k]?.color).filter(Boolean))];
   if(colors.length){const fg=model.textColor(colors[0]);cell.style.backgroundColor=colors[0];cell.style.color=fg;if(colors.some(c=>model.textColor(c)!==fg))cell.style.textShadow=fg==="#ffffff"?"0 0 2px #000,0 0 3px #000":"0 0 2px #fff,0 0 3px #fff";}
   if(colors.length>1)cell.style.backgroundImage="linear-gradient(90deg,"+colors.map((c,i)=>c+" "+(i*100/colors.length)+"% "+((i+1)*100/colors.length)+"%").join(",")+")";
   if(keys.length)cell.title=keys.map(k=>defs[k].label).join(", ");
 }
 function canEdit(e){return editMode&&canAdmin()===true&&model.canManageEventType(e,coverage); }
 function navigateEvent(e){
   if(!canNavigate()||editMode||!e)return;
   const sourceName=labels[e.source];
   openEvent(e,+yearSelect().value,sourceName);
 }
 function chooseEvent(candidates){
   if(!canNavigate()||editMode||!candidates.length)return;
   if(candidates.length===1){navigateEvent(candidates[0]);return;}
   closeEditor();const editor=el("annual-calendar-type-editor"),ticket=editSeq,request=seq,u=getUnit(),a=getActor(),g=getGeneration();
   const heading=make("h3","","Choose an event"),cancel=make("button","secondary","Cancel");cancel.type="button";
   const active=()=>valid(request,u,a,g)&&ticket===editSeq&&!editMode;
   const buttons=candidates.map(e=>{const b=make("button","secondary",e.title+" — "+labels[e.source]+" — "+new Date(e.starts_at).toLocaleString("en-US",{timeZone:"America/New_York"}));b.type="button";b.addEventListener("click",()=>{if(active())navigateEvent(e);});return b;});
   cancel.addEventListener("click",closeEditor);editor.replaceChildren(heading,...buttons,cancel);editor.hidden=false;editor.scrollIntoView({block:"nearest"});buttons[0].focus();
 }
 function eventLink(label,candidates){
   const editing=editMode&&canAdmin()===true;
   const available=editing?candidates.filter(canEdit):candidates;
   if(!available.length)return document.createTextNode(label);
   const wrap=make("span","annual-type-link-wrap");
   const button=make("button","annual-type-link",label),printed=make("span","annual-print-label",label);
   button.type="button";
   button.title=editing?(available.some(e=>e.archived===true)?"Change event type or remove archived copy":"Change event type"):"Open event details";
   button.setAttribute("aria-label",(editing?"Change event type: ":"Open event: ")+available.map(e=>e.title).join(", "));
   if(editing){button.dataset.annualEventKeys=available.map(e=>e.event_key).join("|");button.setAttribute("aria-haspopup","dialog");button.setAttribute("aria-expanded","false");button.setAttribute("aria-controls","annual-calendar-type-editor");}
   button.addEventListener("click",()=>{if(!button.isConnected||!canNavigate())return;if(editing){if(editMode)editEvents(available,button);}else if(!editMode)chooseEvent(available);});
   wrap.append(button,printed);return wrap;
 }
 function editEvents(candidates,anchor){
   if(!canNavigate()||!editMode||canAdmin()!==true||!anchor?.closest(".annual-month")||!candidates.length||!candidates.every(canEdit))return;
   closeEditor();const editor=el("annual-calendar-type-editor"),ticket=seq,u=getUnit(),a=getActor(),g=getGeneration(),year=+yearSelect().value,editTicket=editSeq;
   const heading=make("h3","","Change event type"),choose=make("select"),label=make("label","","Event"),details=make("p","annual-type-details"),typeLabel=make("label","","Event type"),select=make("select");
   candidates.forEach((e,i)=>choose.add(new Option(e.title+" — "+labels[e.source]+" — "+new Date(e.starts_at).toLocaleString("en-US",{timeZone:"America/New_York"}),String(i))));
   label.append(choose);label.hidden=candidates.length===1;
   select.add(new Option("Automatic (source category / calendar default / title)",""));
   for(const [key,type] of Object.entries(definitions))select.add(new Option(type.label,key));
   typeLabel.append(select);
   const save=make("button","","Save type"),remove=make("button","secondary annual-archive-remove","Remove archived event"),cancel=make("button","secondary","Cancel"),status=make("p","annual-type-details");
   save.type=remove.type=cancel.type="button";status.setAttribute("role","status");
   const active=()=>valid(ticket,u,a,g)&&editTicket===editSeq&&editMode&&canAdmin()===true;
   function update(){const e=candidates[+choose.value];const automatic=model.classify({...e,override_type:null},definitions);const raw=[e.event_type,...(Array.isArray(e.categories)?e.categories:[e.categories])].filter(Boolean).join(", ");details.textContent=e.title+" • "+labels[e.source]+" • Source category: "+(raw||"Not provided")+" • Automatic: "+definitions[automatic].label+(model.isCancellationTitle(e)?" • No Meeting title always takes precedence.":"");select.value=model.validTypeKey(e.override_type)?(Object.hasOwn(definitions,e.override_type)?e.override_type:"other"):"";select.disabled=model.isCancellationTitle(e);save.disabled=select.disabled;remove.hidden=!model.canRemoveArchivedEvent(e,coverage);remove.disabled=remove.hidden;if(e.archived===true)details.append(" • Archived copy — no longer in the current feed.");status.textContent="";}
   choose.addEventListener("change",()=>{update();positionEditor();});cancel.addEventListener("click",()=>{if(!editBusy)closeEditor(true);});
   save.addEventListener("click",async()=>{
     if(!active()||save.disabled||!canEdit(candidates[+choose.value]))return;
     const e=candidates[+choose.value],next=select.value||null;editBusy=true;syncEditMode();save.disabled=select.disabled=choose.disabled=cancel.disabled=remove.disabled=true;status.textContent="Saving…";
     try{
       const r=model.isSupplementalSource(e.source)
         ?await client.rpc("save_toolbox_supplemental_calendar_event_type",{p_unit_id:u,p_expected_actor:a,p_source_id:e.source.slice("supplemental:".length),p_year:year,p_event_key:e.event_key,p_event_type:next})
         :await client.rpc("save_toolbox_annual_calendar_event_type",{p_unit_id:u,p_source:e.source,p_year:year,p_event_key:e.event_key,p_event_type:next});
       if(!active())return;
       if(r.error||r.data?.event_key!==e.event_key||r.data?.override_type!==next)throw Error("save");
       getCache()?.invalidate("annual:"+e.source+":"+year);
       events=events.map(item=>item.source===e.source&&item.event_key===e.event_key?{...item,override_type:next}:item);
       finishEventEdit(e.event_key);message("Event type saved. Calendar colors updated.");
     }catch{if(active()){editBusy=false;syncEditMode();save.disabled=select.disabled=choose.disabled=cancel.disabled=false;remove.disabled=remove.hidden;status.textContent="Could not save the event type. Reload and try again.";}}
   });
   remove.addEventListener("click",async()=>{
     const e=candidates[+choose.value];
     if(!active()||remove.disabled||!canEdit(e)||!model.canRemoveArchivedEvent(e,coverage))return;
     if(!window.confirm("Permanently remove this archived copy from Basecamp? This will not delete the event in Scoutbook or Google Calendar."))return;
     if(!active())return;
     editBusy=true;syncEditMode();save.disabled=select.disabled=choose.disabled=cancel.disabled=remove.disabled=true;status.textContent="Removing archived copy…";
     try{
       const r=await client.rpc("remove_toolbox_annual_archived_event",{p_unit_id:u,p_expected_actor:a,p_source:e.source,p_year:year,p_event_key:e.event_key});
       if(!active())return;
       if(r.error||r.data!==true)throw Error("remove");
       getCache()?.invalidate("annual:"+e.source+":"+year);
       events=events.filter(item=>!(item.source===e.source&&item.event_key===e.event_key&&item.archived===true));
       const old=coverage[e.source];if(old)coverage[e.source]={...old,archive_count:Math.max(0,Number(old.archive_count||0)-1)};
       finishEventEdit(e.event_key);message("Archived copy removed from Basecamp. Source calendar unchanged.");
     }catch{if(active()){editBusy=false;syncEditMode();choose.disabled=cancel.disabled=false;update();status.textContent="Could not remove this archived event. It may have returned to the source calendar or your access may have changed. Reload and try again.";}}
   });
   editor.replaceChildren(heading,label,details,typeLabel,save,remove,cancel,status);update();openMonthEditor(anchor,heading,select.disabled?cancel:select);
 }
 function buildSheet(target,year,data,shown,typeFilter,printMode=null){
   const eventDefs=model.catalogMap(data.catalog||catalog);
   const months=model.buildYear(year,data.events,shown,typeFilter,eventDefs,data.holidayFeed);
   const defs={...eventDefs,holiday:model.holidayStyle};
   const viewKeys=Object.keys(data.labels).filter(k=>k!==model.holidaySource),viewCoverage=data.coverage;
   const title=make("h3","annual-sheet-title",year+"–"+(year+1)+" "+(document.title||"Troop 120 Basecamp").replace(/ Basecamp$/,"")+" Calendar of Events");
   title.dataset.unitBrandText=year+"–"+(year+1)+" {unit} Calendar of Events";
   const incomplete=viewKeys.filter(k=>shown[k]&&(!viewCoverage[k]?.window_start||!viewCoverage[k]?.window_end||viewCoverage[k].window_start>year+"-08-01"||viewCoverage[k].window_end<(year+1)+"-08-01"));
   const archived=viewKeys.filter(k=>shown[k]).reduce((sum,k)=>sum+(viewCoverage[k]?.archive_count||0),0);
   const restricted=viewKeys.some(k=>shown[k]&&data.sourceAccess[k]&&data.sourceAccess[k]!=="everyone");
   const warning=make("p","annual-sheet-warning","PREVIEW — history starts when feeds are captured; earlier dates may be missing."+(incomplete.length?" Incomplete source coverage: "+incomplete.map(k=>data.labels[k]).join(", ")+".":"")+(archived?" Includes "+archived+" archived event(s) no longer supplied within the current import window.":"")+(restricted?" Includes restricted calendars — do not distribute to unauthorized recipients.":"")+(!data.supplementalAvailable?" Additional calendar availability could not be verified.":""));
   const grid=make("div","annual-month-grid");
   // The one-page print has exactly the same twelve months as the screen.
   // Keep every event in its month; do not repeat calendars on continuation blocks.
   const pairs=model.printMonthPairs(months,false);
   for(const pair of pairs){
     const rowPair=make("div","annual-month-pair");
     for(const month of pair){
       if(!month){rowPair.append(make("div","annual-month-placeholder"));continue;}
       const card=make("section","annual-month"),heading=make("h4","annual-month-heading",month.heading+(month.continuation?" (continued)":"")),body=make("div","annual-month-body");
       card.dataset.month=month.key;card.style.order=String(months.findIndex(m=>m.key===month.key));
       const agendaHeading=make("h4","annual-agenda-heading",month.heading.replace(/ \d{4}$/,"")+(month.continuation?" (continued)":""));
       const table=make("table","annual-days");table.setAttribute("aria-label",month.heading+" dates");
       const head=table.createTHead().insertRow();
       for(const s of ["Su","M","Tu","W","Th","F","Sa"]){const th=make("th","",s);th.scope="col";head.append(th);}
       const tbody=table.createTBody();
       for(let i=0;i<42;i+=7){
         const tr=tbody.insertRow();for(const d of month.days.slice(i,i+7)){const td=tr.insertCell();if(d){td.textContent=d.number;colorCell(td,d.types,defs);}}
       }
       const agenda=make("div","annual-agenda");
       if(month.meetings.length){const meeting=make("p","annual-meetings",defs.meeting.label+": ");month.meetings.forEach((d,i)=>{if(i)meeting.append(", ");meeting.append(printMode?document.createTextNode(String(d)):eventLink(String(d),month.meetingEvents.filter(e=>e.date===d)));});agenda.append(meeting);}
       for(const e of month.agenda){const row=make("div","annual-event");row.style.backgroundColor=defs[e.type].color;row.style.color=model.textColor(defs[e.type].color);const name=make("span","annual-event-name");const eventLabel=e.title+(e.continuesBefore?" (cont.)":"")+(e.continuesAfter?" →":"")+(!printMode&&e.archived===true?" (archived)":"");name.append(printMode||e.source===model.holidaySource?document.createTextNode(eventLabel):eventLink(eventLabel,[e]));row.append(make("span","annual-event-date",e.dates),name);agenda.append(row);}
       body.append(heading,agendaHeading,table,agenda);card.append(body);rowPair.append(card);
     }
     grid.append(rowPair);
   }
   const legend=make("div","annual-legend"),legendEntries=[];for(const [k,t] of Object.entries(defs)){if(k==="holiday"?!shown[data.holidayFeed||model.holidaySource]:typeFilter[k]===false)continue;const item=make("span","",t.label);item.style.backgroundColor=t.color;item.style.color=model.textColor(t.color);legend.append(item);legendEntries.push({label:t.label,color:t.color});}
   target.append(title,warning,grid,legend);
   return {title:title.textContent,warning:warning.textContent,months,defs,legend:legendEntries};
 }
 function render(){
   syncEditMode();sheet().replaceChildren();if(!loaded||!visibility||panel().hidden)return;
   const year=+yearSelect().value;if(!year)return;
   const shown=Object.fromEntries(keys.map(k=>[k,visibility[k]&&selected[k]!==false]));
   buildSheet(sheet(),year,{events,labels,coverage,sourceAccess,supplementalAvailable,holidayFeed,catalog},shown,types);
   printControls(printing||editBusy||!supplementalAvailable);
 }
 async function fetchYear(u,year,actor,refreshes=null,force=false){
   const catalogPromise=model.readCatalog(client,u,actor);
   const v=await window.BasecampEventSources.readVisibility(client,u);
   if(!v)throw Error("visibility");
   const legacyPromises=legacyKeys.filter(k=>v[k]).map(async k=>{
     const loader=async()=>{
       if(k!=="band"){
         const annual=await client.rpc("get_toolbox_annual_calendar_classified_year",{p_unit_id:u,p_source:k,p_year:year});
         if(!annual.error&&annual.data&&Array.isArray(annual.data.events)&&typeof annual.data.window_start==="string"&&typeof annual.data.window_end==="string")return {k,data:annual.data,annual:true};
       }
       const {data,error}=await client.from(k==="band"?"toolbox_band_events":"toolbox_"+k+"_calendar_events").select(k==="band"?"events,refreshed_at":"enabled,events,refreshed_at").eq("unit_id",u).maybeSingle();
       if(error)throw error;
       return {k,data:data&&Array.isArray(data.events)&&(k==="band"||data.enabled===true)?data:null};
     };
     try{
       const cache=getCache();
       if(!cache||!refreshes||canAdmin()===true)return await loader(); // print and editor permissions always use live data
       const result=await cache.read("annual:"+k+":"+year,async()=>{const result=await loader();if(!result.data)throw Error("Calendar snapshot unavailable");return {...result,data:{...result.data,can_manage_types:false}};},{force});
       if(result.refresh)refreshes.push(result.refresh);
       return result.value;
     }catch{return {k,data:null};}
   });
   const additional=client.rpc("get_toolbox_supplemental_calendar_classified_year",{p_unit_id:u,p_year:year,p_public_only:false});
   const [legacy,supp,sharedCatalog]=await Promise.all([Promise.all(legacyPromises),Promise.resolve(additional).catch(()=>({error:true})),catalogPromise]);
   const allLabels={...legacyLabels},allVisibility={...v},allAccess={},allCoverage=Object.fromEntries(legacy.filter(r=>r.annual).map(r=>[r.k,r.data])),allEvents=legacy.flatMap(({k,data})=>(data?.events||[]).map(e=>({...e,source:k})));
   let available=!supp?.error&&Array.isArray(supp?.data);
   const supplementalRows=[];
   if(available){
     // Treat an unexpected response as unavailable, not as a partially trusted feed.
     const seen=new Set();
     for(const row of supp.data){
       const k="supplemental:"+row?.id;
       if(!model.isSupplementalSource(k)||seen.has(k)||typeof row.name!=="string"||!row.name.trim()||row.enabled!==true||!["everyone","adult_leaders","only_me"].includes(row.visibility)||!model.validTypeKey(row.default_type)||typeof row.can_manage_types!=="boolean"||!Array.isArray(row.events)||row.events.some(e=>e?.source!==k||typeof e.event_key!=="string"||!e.event_key.startsWith(k+":")||!/^[a-f0-9]{64}$/.test(e.event_key.slice(k.length+1))||(e.override_type!=null&&!model.validTypeKey(e.override_type)))){
         available=false;break;
       }
       seen.add(k);supplementalRows.push({k,row});
     }
   }
   if(available)for(const {k,row} of supplementalRows){
     allLabels[k]=row.name;allVisibility[k]=true;allAccess[k]=row.visibility;allCoverage[k]=row;allEvents.push(...row.events.map(e=>({...e,source:k,default_type:row.default_type})));
   }
   const holidayFeed=Object.keys(allLabels).find(k=>model.isSupplementalSource(k)&&model.holidayFeedName(allLabels[k]))||null;
   if(!holidayFeed){allLabels[model.holidaySource]="US Holidays";allVisibility[model.holidaySource]=true;}
   const status=legacy.map(({k,data,annual})=>allLabels[k]+": "+(data&&Number.isFinite(Date.parse(data.refreshed_at))?(annual?"annual snapshot / archive ":"upcoming-only snapshot ")+new Date(data.refreshed_at).toLocaleString():"no saved snapshot available"));
   if(available)for(const {row} of supplementalRows){
     const state={never:"not yet synchronized",failed:"last refresh failed; previous data retained",interrupted:"refresh interrupted; previous data retained",syncing:"syncing",updated:"synchronized"}[row.sync_status]||"sync status unknown";
     status.push(row.name+": "+state+(row.refreshed_at&&Number.isFinite(Date.parse(row.refreshed_at))?" • "+new Date(row.refreshed_at).toLocaleString():""));
   }else status.push("Additional calendar access could not be verified. Printing is disabled until reloaded successfully.");
   return {catalog:sharedCatalog||model.defaultCatalog(),catalogAvailable:!!sharedCatalog,holidayFeed,labels:allLabels,visibility:allVisibility,sourceAccess:allAccess,coverage:allCoverage,events:allEvents,supplementalAvailable:available,status:status.join(" • ")||"No calendar sources enabled.",hasError:!available||legacy.some(r=>!r.data)||supplementalRows.some(({row})=>["failed","interrupted"].includes(row.sync_status))};
 }
 async function open(allowAuto=true,preferredYear=null,force=false,background=false){
   const u=getUnit(),a=getActor(),g=getGeneration(),ticket=++seq;
   if(!u||!a||panel().hidden)return;
   const beforeEdit=editSeq;
   if(!background){editMode=false;loaded=false;closeEditor();clearPrint();clearPreferences();printing=false;}
   if(u!==unitContext||a!==actorContext){for(const store of [selected,types])for(const k of Object.keys(store))delete store[k];unitContext=u;actorContext=a;}
   if(!background){loaded=false;visibility=null;events=[];coverage={};clearSources();sheet().replaceChildren();el("annual-calendar-filters").replaceChildren();printControls(true);message("Loading saved calendar events…");}
   try{
     const current=model.currentYear(),previous=Number.isInteger(preferredYear)?preferredYear:+yearSelect().value;
     const retention=await client.rpc("get_toolbox_annual_calendar_retention",{p_unit_id:u});
     if(!valid(ticket,u,a,g))return;
     const count=!retention.error&&Number.isInteger(retention.data)&&retention.data>=1&&retention.data<=5?retention.data:5;
     const chosen=previous>=current-count&&previous<=current+1?previous:current;
     const refreshes=[];
     const [data,saved]=await Promise.all([fetchYear(u,chosen,a,refreshes,force),preferences.read({unit:u,actor:a,generation:g})]);
     if(!valid(ticket,u,a,g))return;
     if(background&&(editMode||editBusy||printing||editSeq!==beforeEdit||chosen!==+yearSelect().value))return;
     ({labels,visibility,sourceAccess,coverage,events,supplementalAvailable,holidayFeed}=data);keys=Object.keys(labels);catalog=data.catalog;definitions=model.catalogMap(catalog);
     // Only use preferences for sources independently authorized by the data read.
     if(!background){
     for(const store of [selected,types])for(const k of Object.keys(store))delete store[k];
     preferencesReady=!!saved;
     if(saved){
       for(const k of saved.hidden_sources)if(Object.hasOwn(labels,k)&&visibility[k])selected[k]=false;
       Object.assign(types,preferenceRules.typeVisibility(saved.hidden_types,catalog));
     }
     el("annual-calendar-reset-filters").disabled=false;
     preferenceMessage(saved?"Your filters are saved to your account.":"Saved filters unavailable; changes apply to this visit only.",!saved);
     yearSelect().replaceChildren(...Array.from({length:count+2},(_,i)=>current-count+i).map(y=>new Option(y+"–"+(y+1),String(y))));
     yearSelect().value=String(chosen);pageState?.set("annual-year",chosen);
     }
     loaded=true;filters();render();message(data.status+(data.catalogAvailable?"":" • Event type settings unavailable; using standard colors."),data.hasError||!data.catalogAvailable,true);
     if(refreshes.length){
       const savedEdit=editSeq;
       void Promise.all(refreshes).then(()=>{if(valid(ticket,u,a,g)&&!printing&&!editMode&&!editBusy&&editSeq===savedEdit&&chosen===+yearSelect().value)void open(false,chosen,false,true);}).catch(()=>{if(valid(ticket,u,a,g))message("Showing previously loaded calendar events; reopen or reload to retry.",true);});
     }
     if(allowAuto&&chosen===current&&supplementalAvailable&&keys.some(model.isSupplementalSource)){
       const savedEdit=editSeq;
       const refresh=await window.BasecampSupplementalEvents.refreshDue(client,u);
       if(!valid(ticket,u,a,g)||printing||editSeq!==savedEdit||chosen!==+yearSelect().value)return;
       if(refresh==="updated"&&!editMode&&!editBusy)void open(false,chosen,false,true);
       else if(refresh==="unavailable")message(data.status+" • Automatic refresh unavailable; showing authorized saved events.",true);
     }
   }catch{if(valid(ticket,u,a,g)){if(background){loaded=false;visibility=null;events=[];coverage={};clearSources();sheet().replaceChildren();el("annual-calendar-filters").replaceChildren();printControls(true);}message("Calendar access could not be verified. Reopen or reload to retry.",true);}}
 }
 // Fit the full authorized calendar at the physical Letter width, rather
 // than fitting to the browser viewport. Only density changes; never crop
 // the sheet, hide events, or apply a transform to the entire application.
 function fitPrintSheet(root,copy){
   const availableHeight=(11-0.6)*96-6; // 0.3-inch margins and rounding reserve
   root.classList.add("annual-print-measure");
   try{
     const fits=scale=>{
       copy.style.setProperty("--annual-print-scale",String(scale));
       const bounds=copy.getBoundingClientRect();
       return bounds.width>0&&bounds.height>0&&Math.max(bounds.height,copy.scrollHeight)<=availableHeight&&copy.scrollWidth<=copy.clientWidth+1;
     };
     let low=0.15,high=1.6;
     if(!fits(low))return null;
     if(fits(high))return high;
     for(let i=0;i<14;i++){
       const middle=(low+high)/2;
       if(fits(middle))low=middle;else high=middle;
     }
     fits(low);
     return low;
   }finally{root.classList.remove("annual-print-measure");}
 }
 async function printCalendar(){
   if(!loaded||printing||editBusy||!supplementalAvailable||panel().hidden||getUnit()!==unitContext||getActor()!==actorContext)return;
   const restricted=keys.some(k=>visibility[k]&&selected[k]!==false&&sourceAccess[k]&&sourceAccess[k]!=="everyone");
   if(restricted&&!window.confirm("The current selection includes restricted calendars. Print only for authorized recipients?"))return;
   const u=getUnit(),a=getActor(),g=getGeneration(),ticket=seq,year=+yearSelect().value;
   const wanted=Object.fromEntries(keys.map(k=>[k,visibility[k]&&selected[k]!==false])),chosenTypes={...types};
   closeEditor();printing=true;syncEditMode();printControls(true);message("Verifying calendar access before printing…");
   try{
     // Refetch from the server before printing so revoked access cannot
     // expose an old calendar snapshot from the current view.
     const data=await fetchYear(u,year,a);
     if(!valid(ticket,u,a,g)||year!==+yearSelect().value)return;
     if(!data.supplementalAvailable)throw Error("visibility");
     const shown=Object.fromEntries(Object.keys(data.labels).map(k=>[k,wanted[k]===true&&data.visibility[k]===true]));
     const nowRestricted=Object.keys(shown).some(k=>shown[k]&&data.sourceAccess[k]&&data.sourceAccess[k]!=="everyone");
     if(nowRestricted&&!restricted&&!window.confirm("A selected calendar is now restricted. Print only for authorized recipients?")){message("Printing canceled.");return;}
     const root=el("annual-calendar-print-root"),copy=make("div","annual-sheet");
     const allowedFilters=new Set(preferenceRules.groupsFor(data.catalog).flatMap(group=>group.keys));
     for(const k of Object.keys(chosenTypes))if(!allowedFilters.has(k))delete chosenTypes[k];
     const printData=buildSheet(copy,year,data,shown,chosenTypes,"current");
     // Mobile web print engines can disregard named page sizes and measured
     // layout. Pass the OS a real one-page PDF instead of reflowable HTML.
     if(window.BasecampAnnualPDF?.mobile()){
       try{
         const prepared=window.BasecampAnnualPDF.prepare(printData,model.textColor);
         if(!prepared){message("This selection is too crowded for one Letter page. Adjust calendar filters and try again.",true);return;}
         if(prepared.fontSize<8&&!window.confirm("This calendar has many events. All selected events will fit on one Letter page, but the text will be small. Download PDF anyway?")){
           message("Printing canceled. Adjust filters to make the one-page calendar easier to read.");return;
         }
         if(!valid(ticket,u,a,g)||year!==+yearSelect().value)return;
         window.BasecampAnnualPDF.download(prepared.canvas,year);
         message("One-page Letter PDF prepared. Open the downloaded PDF and choose Print.");
       }catch{if(valid(ticket,u,a,g))message("Unable to prepare the one-page PDF. Try again or adjust calendar filters.",true);}
       return;
     }
     root.replaceChildren(copy);
     try{
       const density=fitPrintSheet(root,copy);
       if(density===null){message("This selection is too crowded for one Letter page. Adjust calendar filters and try again.",true);return;}
       if(density*8.5<8&&!window.confirm("This calendar has many events. All selected events will fit on one Letter page, but the text will be small. Print anyway?")){
         message("Printing canceled. Adjust filters to make the one-page calendar easier to read.");return;
       }
       if(!valid(ticket,u,a,g)||year!==+yearSelect().value)return;
       document.body.classList.add("annual-print-mode");
       window.print();
     }finally{clearPrint();}
     if(valid(ticket,u,a,g))message(data.status,data.hasError,true);
   }catch{if(valid(ticket,u,a,g))message("Printing canceled: calendar access could not be verified.",true);}
   finally{if(valid(ticket,u,a,g)){printing=false;syncEditMode();printControls(!supplementalAvailable);}}
 }
 el("annual-calendar-edit-mode").addEventListener("click",toggleEditMode);
 el("annual-calendar-reset-filters").addEventListener("click",resetFilters);
 yearSelect().addEventListener("change",()=>void open());el("annual-calendar-reload").addEventListener("click",()=>void open(true,null,true));
 el("annual-calendar-print").addEventListener("click",()=>void printCalendar());
 // Close on Escape or clicking elsewhere; keep an in-flight write intact.
 document.addEventListener("keydown",event=>{
   if(editorAnchor&&event.key==="Escape"&&!editBusy&&!event.defaultPrevented){event.preventDefault();closeEditor(true);}
 });
 document.addEventListener("pointerdown",event=>{
   if(editorAnchor&&!editBusy&&!editorNode().contains(event.target)&&!editorAnchor.contains(event.target))closeEditor();
 });
 window.addEventListener("scroll",scheduleEditorPosition,{capture:true,passive:true});
 window.addEventListener("resize",scheduleEditorPosition,{passive:true});
 window.visualViewport?.addEventListener("resize",scheduleEditorPosition,{passive:true});
 window.visualViewport?.addEventListener("scroll",scheduleEditorPosition,{passive:true});
 if(typeof ResizeObserver==="function")new ResizeObserver(scheduleEditorPosition).observe(editorNode());
 window.addEventListener("afterprint",clearPrint);
 return {open,reset};
};
