"use strict";
(function(root){
 const m=root.BasecampHistorianModel;
 root.createBasecampHistorian=function({client,container,getUnit,getGeneration,getActor,getCalendarEvents,takeAttendance,canTakeAttendance}){
  const doc=container.ownerDocument,make=(tag,t="",cls="")=>{const e=doc.createElement(tag);if(t)e.textContent=t;if(cls)e.className=cls;return e;};
  const button=(t,fn,primary=false)=>{const b=make("button",t,primary?"":"secondary");b.type="button";b.addEventListener("click",fn);return b;};
  const label=(name,input)=>{const field=make("label",name,"field");field.append(input);return field;};
  const field=(type,v="",max)=>{const i=make("input");i.type=type;i.value=v;if(max)i.maxLength=max;return i;};
  const select=(options,value="")=>{const s=make("select");s.replaceChildren(...options.map(([key,text])=>new Option(text,key)));s.value=value;return s;};
  let active=false,seq=0,scope=null,rows=[],level=0,write=false,record=null,baseline="",dirty=false,busy=false,timer=null,pending=null,handoff=false,form=null,rich=null,inputs=null,status=null,archive=null,searchSerial=0,retryButton=null;
  const context=()=>({unit:getUnit(),generation:getGeneration(),actor:getActor()});
  const valid=(s=scope)=>s&&s.unit===getUnit()&&s.generation===getGeneration()&&s.actor===getActor();
  const current=(n,s=scope)=>active&&n===seq&&valid(s);
  const report=(message,error=false)=>{if(!status)return;status.textContent=message;status.dataset.error=String(error);};
  async function call(action,args={}){const s=scope;if(!valid(s))throw Error("Unit changed");const {data,error}=await client.functions.invoke("resource-document-sources",{body:{unit_id:s.unit,action,...args}});if(!valid(s))throw Error("Unit changed");if(error){let msg="Historian operation could not be confirmed.";try{const j=await error.context?.json();if(typeof j?.error==="string")msg=j.error;}catch{}const e=Error(msg);e.status=error.context?.status;throw e;}return data;}
  function reset(){if(archive?.hidden)root.BasecampStructuredDocumentViewer?.close();seq++;searchSerial++;clearTimeout(timer);active=false;scope=null;rows=[];level=0;write=false;record=null;baseline="";dirty=false;busy=false;pending=null;handoff=false;form=null;rich=null;inputs=null;status=null;archive=null;container.replaceChildren();}
  function canLeave(target){if(pending)return !busy&&root.confirm("This save is unconfirmed. You can recover confirmed document content from the Historian archive. Text that never reached Google may need to be re-entered. Leave anyway?");return !busy&&((handoff&&(target==="attendance"||target==="historian"))||!dirty&&!pending&&!handoff||root.confirm("Discard unsaved Historian changes?"));}
  function close(preserve=false){if(preserve&&handoff&&valid()){active=false;clearTimeout(timer);return;}reset();}
  function titleBar(title,actions=[]){const head=make("div","","historian-toolbar");head.append(make("h2",title),...actions);return head;}
  function showArchive(){
   if(!active||!valid())return;record=null;pending=null;dirty=false;baseline="";clearTimeout(timer);form=null;rich=null;inputs=null;container.replaceChildren();archive=make("section");
   const create=button("New History Event",()=>void chooseEvent(),true);create.hidden=!(level>=2&&write);
   archive.append(titleBar("Historian",[create]));status=make("p","","status");status.setAttribute("role","status");
   if(!write&&level>=2)report("A compatible, verified Google Shared Drive folder is required before creating history events.");
   archive.append(status);
   const search=field("search","","200");search.placeholder="Search history events";search.setAttribute("aria-label","Search history");
   const years=[...new Set(rows.map(r=>m.dateKey(r.starts_at).slice(0,4)).filter(Boolean))].sort().reverse();
   const tags=[...new Set(rows.flatMap(r=>r.tags||[]))].sort(),categories=[...new Set(rows.map(r=>r.category).filter(Boolean))].sort();
   const year=select([["","All Years"],...years.map(t=>[t,t])]),tag=select([["","All Tags"],...tags.map(t=>[t,t])]),category=select([["","All Categories"],...categories.map(t=>[t,t])]),state=select([["","All Statuses"],["draft","Draft"],["published","Published"]]);
   if(level<2)state.hidden=true;
   const filters=make("div","","historian-filters"),grid=make("div","","historian-filters-row"),list=make("div","","historian-events");
   filters.append(search);grid.append(label("Year",year),label("Tags",tag),label("Event Categories",category),...(!state.hidden?[label("Status",state)]:[]),button("Clear Filters",()=>{search.value=year.value=tag.value=category.value=state.value="";void draw();}));
   filters.append(grid);archive.append(filters,list);container.append(archive);
   const cache=new Map();
   function render(items){list.replaceChildren();for(const r of items){const card=make("article","","historian-record");const summary=make("div");summary.append(make("h3",r.title),make("p",[m.dateKey(r.starts_at),r.category,r.location].filter(Boolean).join(" · "),"small"));
     const attendance=r.attendance_unavailable?"Attendance unavailable":r.scout_count==null?"Attendance not recorded":r.scout_count+" Scouts · "+(r.adult_count==null?"Adults not recorded":r.adult_count+" adults")+" · "+(r.guest_count||0)+" guests · "+(r.scout_count+(r.adult_count||0)+(r.guest_count||0))+" total";
     summary.append(make("p",attendance+(r.attendance_dirty?" · Attendance update pending":"")+(level>=2?" · "+(r.status==="draft"?"Draft":"Published"):""),"small"));
     if(r.tags?.length)summary.append(make("p",r.tags.join(" · "),"small"));const actions=make("div","","historian-actions");
     if(r.pending){actions.append(make("span","Previous operation pending","small"));if(write&&level>=(r.pending_kind==="trash"?3:2))actions.append(button("Recover",()=>void recover(r)));}else{if(r.version>0)actions.append(button("View",()=>void viewRecord(r)));if(level>=2&&write)actions.append(button(r.version?"Edit":"Resume Draft",()=>void editRecord(r)));if(level>=3&&write)actions.append(button("Delete",()=>void remove(r)));}card.append(summary,actions);list.append(card);}
    if(!items.length)list.append(make("p","No history events match these filters.","small"));
   }
   async function draw(){const ticket=++searchSerial,filters={year:year.value,tags:tag.value?[tag.value]:[],categories:category.value?[category.value]:[],status:state.value},q=search.value.trim(),candidates=m.filterRecords(rows,filters);
    if(!q){render(candidates);return;}const terms=q.toLowerCase().split(/\s+/),matches=m.filterRecords(candidates,{search:q});render(matches);
    // Search actual authorized Docs on demand. Do not duplicate narratives in Supabase.
    const remaining=candidates.filter(r=>!matches.includes(r)&&!r.pending&&r.version>0);if(!remaining.length)return;
    list.append(make("p","Searching document narratives and attendee names…","small"));
    const found=[...matches];let incomplete=false;
    for(let i=0;i<remaining.length;i+=3){if(ticket!==searchSerial||!active||!valid())return;
     const results=await Promise.all(remaining.slice(i,i+3).map(async r=>{try{if(!cache.has(r.id)){const d=await call("historian-read",{record_id:r.id});cache.set(r.id,String(d.full_text||"").toLowerCase());}return terms.every(t=>cache.get(r.id).includes(t))?r:null;}catch{incomplete=true;return null;}}));found.push(...results.filter(Boolean));}
    if(ticket===searchSerial&&active&&valid()){render(m.filterRecords(found));if(incomplete)list.append(make("p","Some documents could not be searched.","small"));}
   }
   let debounce;search.addEventListener("input",()=>{clearTimeout(debounce);debounce=setTimeout(()=>void draw(),350);});for(const x of [year,tag,category,state])x.addEventListener("change",()=>void draw());void draw();
  }
  async function open(){if(handoff&&record&&valid()){active=true;handoff=false;showEditor();changed();return;}
   reset();active=true;scope=context();const n=seq;container.append(make("h2","Historian"));status=make("p","Loading troop history…","status");container.append(status);
   try{const data=await call("historian-list");if(!current(n))return;if(!Array.isArray(data?.records)||!Number.isInteger(data.level))throw Error("Invalid history response");rows=data.records;level=data.level;write=data.write_ready===true;showArchive();if(write&&level>=2&&rows.some(r=>r.attendance_dirty))void syncDeferred(n);}catch(e){if(current(n))report(e.message,true);}
  }
  async function syncDeferred(n){
   try{const result=await call("historian-sync-deferred");if(!current(n)||record||!archive?.isConnected)return;if(result?.synchronized>0){const data=await call("historian-list");if(!current(n)||record||!archive?.isConnected)return;rows=data.records;showArchive();}if(result?.deferred)report("Some attendance corrections are pending and will be retried on the next authorized visit.");}catch{if(current(n)&&!record&&archive?.isConnected)report("Attendance corrections remain pending. They will be retried on the next authorized visit.");}
  }
  async function recover(r){
   if(busy||!write)return;const n=++seq;busy=true;report("Checking the interrupted history operation.");try{const result=await call("historian-recover",{record_id:r.id,expected_version:r.version});if(!current(n))return;if(!result?.recovered&&!result?.synchronized){report("The history operation is still pending. Try again after the current save lease expires.",true);return;}const data=await call("historian-list");if(!current(n))return;rows=data.records;showArchive();report(result?.needs_content?"The previous operation did not write content. Resume the draft or edit the saved version; never-confirmed text may need to be re-entered.":"History operation recovered.");}catch(e){if(current(n))report(e.message,true);}finally{if(current(n))busy=false;}
  }
  async function chooseEvent(){
   if(!active||!write||busy)return;container.replaceChildren(titleBar("New History Event",[button("Cancel",showArchive)]));status=make("p","Loading calendar events…","status");container.append(status);const list=make("div","","historian-events");container.append(list);
   const s=scope,n=++seq;let events=[];try{events=await getCalendarEvents();}catch{}if(!current(n,s))return;report("");
   const draw=older=>{list.replaceChildren();const result=m.eligibleCalendarEvents(events,rows,{getKey:e=>root.BasecampRSVPRules.key(e),isCancelled:e=>root.basecampNextOutingRules.isCancelled(e),showOlder:older});
    for(const e of result.events)list.append(button(m.dateKey(e.starts_at)+" · "+e.title,()=>newRecord(e)));
    if(result.hasOlder&&!older)list.append(button("Show Older Events",()=>draw(true)));list.append(button("Custom Event",()=>newRecord(null),true));};draw(false);
  }
  function newRecord(event){const now=new Date().toISOString();record={id:crypto.randomUUID(),version:0,calendar_event_key:event?root.BasecampRSVPRules.key(event):null,title:event?.title||"",starts_at:event?.starts_at||now,ends_at:event?.ends_at||now,location:event?.location||"",category:event?.event_category||event?.category||"",tags:[],album_links:[],attendance_id:null,attendance_unavailable:false,status:"draft",narrative:[],google_revision:null};baseline="";dirty=true;showEditor();}
  async function editRecord(r){if(busy)return;const n=++seq;report("Opening history event…");try{const data=await call("historian-read",{record_id:r.id});if(!current(n))return;record=data;baseline="";dirty=false;showEditor();}catch(e){if(current(n))report(e.message,true);}}
  async function viewRecord(r){if(busy)return;const n=++seq;report("Opening document…");try{const data=await call("historian-view",{record_id:r.id});if(!current(n))return;report("");root.BasecampStructuredDocumentViewer.open({source:archive,title:r.title,text:data.formatted_text||data.full_text||r.title,format:data.format||"plain",backLabel:"Back to Historian"});}catch(e){if(current(n))report(e.message,true);}}
  async function remove(r){if(busy||!root.confirm("Move this history document to Google Drive Trash? Attendance, calendar events and albums will not be deleted."))return;busy=true;try{await call("historian-trash",{record_id:r.id,operation_id:crypto.randomUUID(),expected_version:r.version});rows=rows.filter(x=>x.id!==r.id);showArchive();}catch(e){report(e.message,true);}finally{busy=false;}}
  const local=v=>{const d=new Date(v);return Number.isFinite(d.getTime())?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16):"";};
  function capture(){
   const a=inputs;const out={...record,title:a.title.value.trim(),starts_at:a.start.value?new Date(a.start.value).toISOString():"",ends_at:a.end.value?new Date(a.end.value).toISOString():"",location:a.location.value.trim(),category:a.category.value.trim(),tags:JSON.parse(a.tags.value),album_links:a.albums.value.split(/\s+/).map(x=>x.trim()).filter(Boolean),attendance_unavailable:a.unavailable.checked,narrative:rich.get().rich_body||[rich.get().body]};if(out.attendance_unavailable)out.attendance_id=null;return out;
  }
  function chooseAttendance(){if(busy||pending)return;
   let v;try{v=capture();}catch{return report("Check dates and formatted narrative.",true);}if(!v.starts_at||!v.ends_at)return report("Enter event dates first.",true);
   const pick=make("dialog");pick.append(make("h3","Choose Attendance"),make("p","Loading attendance…","small"));doc.body.append(pick);pick.addEventListener("close",()=>pick.remove(),{once:true});pick.showModal();const s=scope;
   void call("historian-attendance-options",{from_date:m.dateKey(v.starts_at),to_date:m.dateKey(v.ends_at)}).then(data=>{if(!valid(s)||!pick.isConnected)return;pick.replaceChildren(make("h3","Choose Attendance"));for(const a of data)pick.append(button(a.event_date+" · "+a.title,()=>{record={...capture(),attendance_id:a.id,attendance_unavailable:false};dirty=true;pick.close();showEditor();changed();}));if(!data.length)pick.append(make("p","No attendance records for these dates.","small"));pick.append(button("Cancel",()=>pick.close()));}).catch(()=>{if(pick.isConnected)pick.append(make("p","Unable to load attendance.","status"),button("Close",()=>pick.close()));});
  }
  function showEditor(){
   if(!record||!valid())return;container.replaceChildren();const actions=make("div","","historian-actions"),cancel=button("Cancel",()=>{if(canLeave())showArchive();}),draft=button(record.status==="published"?"Save Changes":"Save Draft",()=>void save(record.status),true),publish=button("Publish",()=>void save("published"),true);publish.hidden=record.status==="published";retryButton=button("Retry Save",()=>void save(pending?.payload.status||record.status),true);retryButton.hidden=!pending;actions.append(cancel,draft,publish,retryButton);
   container.append(titleBar(record.version?"Edit History Event":"New History Event",[actions]));status=make("p","","status");status.setAttribute("role","status");container.append(status);
   form=make("form","","historian-editor");form.addEventListener("submit",e=>e.preventDefault());
   const a=inputs={title:field("text",record.title,200),start:field("datetime-local",local(record.starts_at)),end:field("datetime-local",local(record.ends_at)),location:field("text",record.location,300),category:field("text",record.category,100),tags:field("hidden",JSON.stringify(record.tags||[])),albums:make("textarea"),unavailable:field("checkbox")};
   a.albums.value=(record.album_links||[]).join("\n");a.albums.rows=2;a.unavailable.checked=record.attendance_unavailable===true;
   const group=make("div","","historian-fields"),duration=make("p","","small");const dates=()=>{try{const mins=m.duration(new Date(a.start.value).toISOString(),new Date(a.end.value).toISOString());duration.textContent=mins===null?"Invalid dates":Math.floor(mins/60)+" h "+mins%60+" min";}catch{duration.textContent="";}};
   group.append(label("Event Name",a.title),label("Start",a.start),label("End",a.end),label("Location",a.location),label("Event Category",a.category),duration);form.append(group);
   const attend=make("section","","historian-attendance");attend.append(make("h3","Attendance"),make("p",record.attendance_id?"Attendance linked":record.attendance_unavailable?"Attendance unavailable":"No attendance linked","small"));
   const take=button("Take Attendance",async()=>{if(busy||pending)return;const s=scope;try{const a=await client.rpc("get_toolbox_attendance_access",{p_unit_id:s.unit});if(!valid(s))return;if(a.error||a.data?.unit_edit!==true)return report("Attendance editing is unavailable for this account.",true);record=capture();}catch{return report("Check event details.",true);}handoff=true;clearTimeout(timer);if(!takeAttendance(record)){handoff=false;report("Attendance editing is unavailable for this account.",true);}});take.hidden=!canTakeAttendance();
   attend.append(button("Choose Attendance",chooseAttendance),take,label("Attendance Unavailable",a.unavailable));form.append(attend);
   const tags=make("fieldset","","album-category-field"),tagOptions=make("div","","album-category-options"),addField=field("text","",80),add=button("Add Tag",()=>{const name=addField.value.trim();if(!name)return;const value=JSON.parse(a.tags.value);if(value.length>=40||value.some(x=>x.toLowerCase()===name.toLowerCase()))return;value.push(name);a.tags.value=JSON.stringify(value);known.add(name);addField.value="";drawTags();changed();});
   const known=new Set([...rows.flatMap(r=>r.tags||[]),...(record.tags||[])]);
   function drawTags(){tagOptions.replaceChildren();const selected=JSON.parse(a.tags.value);for(const t of [...known].sort((x,y)=>x.localeCompare(y))){const check=field("checkbox");check.checked=selected.includes(t);const option=make("label","","album-category-option");option.append(check,make("span",t));check.addEventListener("change",()=>{let values=JSON.parse(a.tags.value);if(check.checked&&!values.includes(t)){if(values.length>=40){check.checked=false;return;}values.push(t);}else if(!check.checked)values=values.filter(x=>x!==t);a.tags.value=JSON.stringify(values);changed();});tagOptions.append(option);}}
   const addLine=make("div","","historian-actions");addField.placeholder="New tag";addField.setAttribute("aria-label","New tag");addField.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();add.click();}});addLine.append(addField,add);tags.append(make("legend","Tags"),tagOptions,addLine,a.tags);drawTags();form.append(tags,label("Google Photos album links (one per line)",a.albums));
   const plain=make("textarea"),wrap=make("div","","historian-rich-wrap"),toolbar=make("div","","historian-rich-toolbar"),editor=make("div","","historian-rich-editor"),counter=make("p","","small");
   editor.setAttribute("role","textbox");editor.setAttribute("aria-label","Historical Narrative");editor.setAttribute("aria-multiline","true");wrap.append(toolbar,editor);
   for(const [t,c,v] of [["Bold","bold"],["Italic","italic"],["Underline","underline"],["Heading","formatBlock","h3"],["Bullets","insertUnorderedList"],["Numbering","insertOrderedList"],["Link","createLink"]]){const b=button(t,()=>{});b.dataset.command=c;if(v)b.dataset.value=v;toolbar.append(b);}
   form.append(make("h3","Historical Narrative"),plain,wrap,counter);container.append(form);
   const map={"announcement-text":plain,"announcement-rich-wrap":wrap,"announcement-rich-toolbar":toolbar,"announcement-rich-editor":editor,"announcement-length":counter};
   rich=root.BasecampAnnouncementRich.createEditor(k=>map[k],{maxChars:12000});rich.sync(true,true);const narrative=record.narrative||[],body=root.BasecampAnnouncementRich.validate(narrative);rich.set({body,rich_body:narrative});
   baseline=JSON.stringify(capture());dates();if(record.version===0)dirty=true;
   form.addEventListener("input",()=>{dates();changed();});form.addEventListener("change",changed);toolbar.addEventListener("click",()=>queueMicrotask(changed));
   if(pending){report("A previous save is unconfirmed. Retry the same save before continuing.",true);for(const e of form.elements)e.disabled=true;rich.sync(false,true);}
   if(handoff)report("Return from Attendance to resume this history event.");
  }
  function changed(){if(!active||!record||busy||pending)return;try{dirty=JSON.stringify(capture())!==baseline||record.version===0;}catch{dirty=true;}clearTimeout(timer);if(dirty&&record.status==="draft")timer=setTimeout(()=>{if(active&&valid()&&!busy&&!handoff)void save("draft",true);},3500);}
  async function save(mode,auto=false){
   if(!record||!active||!valid()||busy||!write)return;clearTimeout(timer);let data;
   try{data=pending?.payload||capture();data.status=pending?.payload.status||mode;if(!data.title||m.duration(data.starts_at,data.ends_at)===null){if(!auto)report("Enter a title and valid event dates.",true);return;}const errors=data.status==="published"?m.publishErrors(data):[];if(errors.length){report(errors.join(" "),true);return;}
    if(!pending)pending={operation:crypto.randomUUID(),payload:data,version:record.version};
   }catch{if(!auto)report("Check event dates and narrative formatting.",true);return;}
   const s=scope,n=seq;busy=true;rich.sync(false,true);for(const e of form.elements)e.disabled=true;if(retryButton)retryButton.disabled=true;report("Saving history…");
   try{const res=await call("historian-save",{record_id:record.id,operation_id:pending.operation,expected_version:pending.version,history:pending.payload});if(!current(n,s))return;
    if(!res||res.id!==record.id||res.version<=record.version)throw Error("Save status uncertain");record=res;pending=null;dirty=false;rows=rows.filter(r=>r.id!==record.id).concat(record);if(auto){baseline=JSON.stringify(capture());}else showEditor();report("Saved.");
   }catch(e){if(current(n,s)){dirty=true;if(e.status===400)pending=null;report(e.message+" Your changes remain in this editor.",true);}}finally{if(current(n,s)){busy=false;rich.sync(!pending,true);for(const e of form.elements)e.disabled=!!pending;if(retryButton){retryButton.hidden=!pending;retryButton.disabled=false;}}}
  }
  function resumeAttendance(id){if(!handoff||!record||!valid())return false;record.attendance_id=id;record.attendance_unavailable=false;dirty=true;return true;}
  root.addEventListener("beforeunload",event=>{if(valid()&&(dirty||pending||busy||handoff)){event.preventDefault();event.returnValue="";}});
  return {open,close,reset,canLeave,resumeAttendance,isHandoff:()=>handoff&&valid(),hasUnsaved:()=>dirty||!!pending};
 };
})(window);
