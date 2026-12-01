"use strict";
// Layout-only draft tool. The blueprint uses stable field IDs, never trip record values.
window.createTripLayoutDesigner=function({el,sections,labels,canEdit,getUnit}){
 const dlg=el("trip-layout-dialog"),canvas=el("trip-layout-canvas"),notice=el("trip-layout-notice"),transfer=el("trip-layout-transfer");
 const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const sectionId=title=>title.toLowerCase().replace(/[^a-z]+/g,"-");
 const meta=new Map(),sectionMeta=new Map();
 const starter={version:1,sections:[]};
 function addField(section,key,label,type="text",width=3,rows=2,choices=[]){
  const id=(sectionMeta.get(section.id).adult?"adult:":"general:")+key;
  if(meta.has(id))throw Error("Duplicate layout ID "+id);
  meta.set(id,{label,type,adult:sectionMeta.get(section.id).adult,home:section.id,choices,rows});
  section.fields.push({id,width,...(type==="textarea"?{rows}:{})});
 }
 for(const [title,adult,fields] of sections){
  const s={id:sectionId(title),fields:[]};sectionMeta.set(s.id,{title,adult});starter.sections.push(s);
  if(title==="Event Information"){
   addField(s,"$title","Event Title","text",6);addField(s,"$start","Departure Date","date");addField(s,"$end","Return Date","date");addField(s,"$status","Planning Status","select",3,2,Object.values(labels));
  }
  const ordered=title==="Travel Plan"?["departure_location","pickup_location","destination","departure_time","pickup_time","address","distance"].map(k=>fields.find(f=>f[0]===k)):fields;
  for(const [key,label,type,choices] of ordered){
   const width=title==="Travel Plan"?4:key==="packing_list"?6:["purpose","permits","hazards"].includes(key)?6:type==="textarea"?12:3;
   addField(s,key,label,type||"text",width,["notes","itinerary","forecast"].includes(key)?3:2,choices||[]);
  }
  if(title==="Travel Plan")addField(s,"$maps","Open destination in Google Maps ↗","link",8);
  if(title==="Trip Details")addField(s,"$cost","Estimated Trip Cost","cost",12);
  if(title==="Transportation")addField(s,"$vehicles","Vehicle Rows and Seat Capacity","vehicles",12);
  if(title==="Administration")for(const label of ["Consent forms / Waiver","Deposit / Fee Paid","Health Forms","Local Requirements","Reservation Made","Licenses and Permits","Insurance","Other Requirement"])addField(s,"$task"+s.fields.length,label,"task",6);
  if(title==="Weather Forecast")addField(s,"$weather","Weather.com · Weather Underground","link",12);
 }
 const fixedTypes=new Set(["vehicles","cost","task","link"]);
 const minWidth=m=>m.type==="vehicles"?12:m.type==="task"?4:m.type==="cost"?6:m.type==="link"?3:2;
 // Validate exact field inventory, role boundary, integer spans and text-area heights.
 function validate(x){
  if(!x||x.version!==1||!Array.isArray(x.sections)||x.sections.length!==starter.sections.length)return null;
  const seen=new Set(),seenSections=new Set(),out={version:1,sections:[]};
  for(const s of x.sections){
   if(!s||!sectionMeta.has(s.id)||seenSections.has(s.id)||!Array.isArray(s.fields))return null;seenSections.add(s.id);
   const clean={id:s.id,fields:[]};out.sections.push(clean);
   for(const field of s.fields){
    const m=meta.get(field?.id);
    if(!m||seen.has(field.id)||m.adult!==sectionMeta.get(s.id).adult||(fixedTypes.has(m.type)&&s.id!==m.home)||!Number.isInteger(field.width)||field.width<minWidth(m)||field.width>12)return null;
    if(m.type==="textarea"&&(!Number.isInteger(field.rows)||field.rows<1||field.rows>14))return null;
    seen.add(field.id);clean.fields.push({id:field.id,width:field.width,...(m.type==="textarea"?{rows:field.rows}:{})});
   }
  }
  return seen.size===meta.size?out:null;
 }
 let draft=copy(starter),storageKey="",selected="",dragged="",preview=false,storageOK=true;
 const active=()=>dlg.open&&canEdit();
 function say(text,error=false){notice.textContent=text;notice.dataset.error=String(error);}
 function saveDraft(){
  if(!active())return;
  try{localStorage.setItem(storageKey,JSON.stringify(draft));storageOK=true;}catch{storageOK=false;}
 }
 function commit(text="Layout draft saved in this browser."){saveDraft();render();say(storageOK?text:"Browser storage unavailable. Copy the layout before closing.");}
 function locate(id){for(const s of draft.sections){const i=s.fields.findIndex(f=>f.id===id);if(i!==-1)return {s,i,f:s.fields[i]};}return null;}
 function move(id,targetId,before=null){
  if(!active())return;
  const source=locate(id),target=draft.sections.find(s=>s.id===targetId),m=meta.get(id);
  if(!source||!target||!m||before===id)return;
  if(m.adult!==sectionMeta.get(targetId).adult||fixedTypes.has(m.type)&&m.home!==targetId){say("Move fields only to sections with matching access. Calculations, vehicle rows and checklist items stay in their own sections.",true);return;}
  if(before!==null&&!target.fields.some(f=>f.id===before))return;
  source.s.fields.splice(source.i,1);const i=before===null?target.fields.length:target.fields.findIndex(f=>f.id===before);
  target.fields.splice(i,0,source.f);selected=id;commit();
 }
 function moveRelative(dir){const p=locate(selected);if(!p)return;const j=p.i+dir;if(j<0||j>=p.s.fields.length)return;[p.s.fields[p.i],p.s.fields[j]]=[p.s.fields[j],p.s.fields[p.i]];commit();}
 function select(id){if(!active())return;selected=id;for(const n of canvas.querySelectorAll("[data-layout-field]"))n.classList.toggle("layout-selected",n.dataset.layoutField===id);renderSelection();}
 function button(text,click,cls="secondary"){const b=make("button",text,cls);b.type="button";b.addEventListener("click",e=>{e.preventDefault();if(active())click();});return b;}
 function mockInput(m,f){
  const input=make(m.type==="textarea"?"textarea":m.type==="select"?"select":"input");
  if(m.type==="textarea"){input.rows=f.rows;input.style.minHeight="0";}
  else if(m.type==="select"){input.append(new Option("Select…",""),...m.choices.map(v=>new Option(String(v),String(v))));}
  else input.type=["date","time","number"].includes(m.type)?m.type:m.type==="count"?"number":"text";
  input.disabled=true;input.tabIndex=-1;return input;
 }
 function content(f,m){
  if(m.type==="link"){return make("span",m.label,"layout-preview-link");}
  if(m.type==="cost"){const d=make("div",undefined,"trip-calculation");d.append(make("strong","0 participants · $0.00 estimated trip total"),make("p","Scout: $0.00 per person · Adult: $0.00 per person"));return d;}
  if(m.type==="vehicles"){const d=make("div");for(let i=0;i<5;i++){const r=make("div",undefined,"layout-vehicle-row");r.append(make("small","Vehicle "+(i+1)));for(const l of ["Driver","Vehicle Type","Seat Belts","Passenger Seats","Pull Trailer"]){const label=make("label",i===0?l:"","trip-field"),input=make("input");input.disabled=true;label.append(input);r.append(label);}d.append(r);}d.append(make("div","0 seat belts · 0 passenger seats · 0 drivers","trip-calculation"));return d;}
  if(m.type==="task"){const d=make("div",undefined,"layout-task-preview"),l=make("label",m.label,"trip-check"),ck=make("input");ck.type="checkbox";ck.disabled=true;l.prepend(ck);const input=make("input");input.disabled=true;input.placeholder="Assigned to";d.append(l,input);return d;}
  const l=make("label",m.label,"trip-field");l.append(mockInput(m,f));return l;
 }
 function renderSelection(){
  const title=el("trip-layout-selected"),width=el("trip-layout-width"),height=el("trip-layout-rows"),target=el("trip-layout-section"),p=locate(selected),m=meta.get(selected);
  title.textContent=p?m.label:"Select a field to adjust it";
  width.replaceChildren();height.replaceChildren();target.replaceChildren();
  const disabled=!p||preview;
  width.disabled=disabled;height.disabled=disabled||m?.type!=="textarea";target.disabled=disabled||fixedTypes.has(m?.type);
  el("trip-layout-up").disabled=disabled||p.i===0;el("trip-layout-down").disabled=disabled||p.i===p.s.fields.length-1;
  if(!p)return;
  for(let i=minWidth(m);i<=12;i++)width.append(new Option(i+" / 12 ("+Math.round(i/12*100)+"%)",String(i)));
  width.value=String(p.f.width);
  for(let i=1;i<=14;i++)height.append(new Option(String(i)+" lines",String(i)));height.value=String(p.f.rows||2);
  for(const s of draft.sections)if(sectionMeta.get(s.id).adult===m.adult&&(!fixedTypes.has(m.type)||s.id===m.home))target.append(new Option(sectionMeta.get(s.id).title,s.id));target.value=p.s.id;
 }
 function addResize(n,f,m,grid){
  const handle=make("button","↔","layout-resize");handle.type="button";handle.title="Drag to resize width";handle.setAttribute("aria-label","Resize "+m.label);
  handle.addEventListener("pointerdown",e=>{
   if(!active()||preview||e.button!==0)return;e.preventDefault();select(f.id);
   const start=e.clientX,initial=f.width,rect=grid.getBoundingClientRect(),unit=rect.width/12;if(unit<=0)return;
   handle.setPointerCapture(e.pointerId);
   const update=ev=>{if(!active()||ev.pointerId!==e.pointerId)return;f.width=Math.max(minWidth(m),Math.min(12,initial+Math.round((ev.clientX-start)/unit)));n.style.gridColumn="span "+f.width;el("trip-layout-width").value=String(f.width);handle.textContent=f.width+"/12";};
   const finish=ev=>{if(ev.pointerId!==e.pointerId)return;handle.removeEventListener("pointermove",update);handle.removeEventListener("pointerup",finish);handle.removeEventListener("pointercancel",finish);if(active())commit();};
   handle.addEventListener("pointermove",update);handle.addEventListener("pointerup",finish);handle.addEventListener("pointercancel",finish);
  });n.append(handle);
 }
 function render(){
  if(!active())return;canvas.classList.toggle("layout-preview-mode",preview);canvas.replaceChildren();
  for(const [si,s] of draft.sections.entries()){
   const sm=sectionMeta.get(s.id),section=make("section",undefined,"trip-section layout-section"),h=make("h3",sm.title),grid=make("div",undefined,"layout-grid");
   if(sm.adult)h.append(make("small","Adult leaders only","trip-adult-label"));
   if(!preview){
    const actions=make("span",undefined,"layout-section-actions");
    const up=button("↑",()=>{[draft.sections[si-1],draft.sections[si]]=[draft.sections[si],draft.sections[si-1]];commit();});up.disabled=si===0;up.title="Move section up";up.setAttribute("aria-label","Move "+sm.title+" up");
    const down=button("↓",()=>{[draft.sections[si+1],draft.sections[si]]=[draft.sections[si],draft.sections[si+1]];commit();});down.disabled=si===draft.sections.length-1;down.title="Move section down";down.setAttribute("aria-label","Move "+sm.title+" down");actions.append(up,down);h.append(actions);
    h.addEventListener("dragover",e=>{if(dragged){e.preventDefault();e.dataTransfer.dropEffect="move";}});h.addEventListener("drop",e=>{e.preventDefault();if(dragged)move(dragged,s.id);dragged="";});
   }
   for(const f of s.fields){
    const m=meta.get(f.id),n=make("div",undefined,"layout-field");n.dataset.layoutField=f.id;n.style.gridColumn="span "+f.width;
    if(!preview){
     n.classList.toggle("layout-selected",f.id===selected);n.addEventListener("click",()=>select(f.id));
     const grip=make("button","⋮⋮","layout-grip");grip.type="button";grip.draggable=true;grip.title="Drag to move "+m.label;grip.setAttribute("aria-label","Select or drag "+m.label);
     grip.addEventListener("click",()=>select(f.id));grip.addEventListener("dragstart",e=>{if(!active()||preview){e.preventDefault();return;}select(f.id);dragged=f.id;e.dataTransfer.setData("text/plain",f.id);e.dataTransfer.effectAllowed="move";});
     grip.addEventListener("dragend",()=>{dragged="";canvas.querySelectorAll(".layout-drop-target").forEach(x=>x.classList.remove("layout-drop-target"));});
     n.addEventListener("dragover",e=>{if(dragged&&dragged!==f.id){e.preventDefault();e.dataTransfer.dropEffect="move";n.classList.add("layout-drop-target");}});n.addEventListener("dragleave",()=>n.classList.remove("layout-drop-target"));n.addEventListener("drop",e=>{e.preventDefault();e.stopPropagation();n.classList.remove("layout-drop-target");if(dragged)move(dragged,s.id,f.id);dragged="";});
     n.append(grip);
    }
    n.append(content(f,m));if(!preview)addResize(n,f,m,grid);grid.append(n);
   }
   if(!preview){
    const drop=make("div","Drop here to move to end of section","layout-drop-end");drop.addEventListener("dragover",e=>{if(dragged){e.preventDefault();e.dataTransfer.dropEffect="move";drop.classList.add("layout-drop-target");}});drop.addEventListener("dragleave",()=>drop.classList.remove("layout-drop-target"));drop.addEventListener("drop",e=>{e.preventDefault();if(dragged)move(dragged,s.id);dragged="";});grid.append(drop);
   }
   section.append(h,grid);canvas.append(section);
  }
  el("trip-layout-preview").textContent=preview?"Edit Layout":"Preview Layout";el("trip-layout-tools").hidden=preview;renderSelection();
 }
 function open(){
  if(!canEdit()||dlg.open)return;
  storageKey="basecamp:trip-layout-draft:v1:"+String(getUnit());draft=copy(starter);storageOK=true;
  try{const raw=localStorage.getItem(storageKey);if(raw){const v=validate(JSON.parse(raw));if(v)draft=v;}}catch{storageOK=false;}
  selected=draft.sections[0]?.fields[0]?.id||"";preview=false;dragged="";transfer.hidden=true;el("trip-layout-json").value="";
  dlg.showModal();render();say(storageOK?"Drag a field by its grip, resize using its right edge, or select it and use the toolbar. Only your draft changes.":"Browser storage unavailable. Copy your layout before closing.");
 }
 function close(){if(dlg.open)dlg.close();selected="";dragged="";transfer.hidden=true;el("trip-layout-json").value="";}
 el("trip-layout-close").addEventListener("click",close);
 dlg.addEventListener("close",()=>{selected="";dragged="";transfer.hidden=true;el("trip-layout-json").value="";});
 el("trip-layout-preview").addEventListener("click",()=>{if(active()){preview=!preview;render();}});
 el("trip-layout-width").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p){p.f.width=Number(el("trip-layout-width").value);commit();}}});
 el("trip-layout-rows").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p&&meta.get(selected).type==="textarea"){p.f.rows=Number(el("trip-layout-rows").value);commit();}}});
 el("trip-layout-section").addEventListener("change",()=>{if(active())move(selected,el("trip-layout-section").value);});
 el("trip-layout-up").addEventListener("click",()=>{if(active())moveRelative(-1);});el("trip-layout-down").addEventListener("click",()=>{if(active())moveRelative(1);});
 el("trip-layout-reset").addEventListener("click",()=>{if(active()&&window.confirm("Reset your layout draft to the current default?")){draft=copy(starter);selected=draft.sections[0].fields[0].id;commit("Default layout restored in this browser.");}});
 el("trip-layout-export").addEventListener("click",async()=>{if(!active())return;const value=JSON.stringify(draft);transfer.hidden=false;el("trip-layout-json").value=value;try{await navigator.clipboard.writeText(value);if(active())say("Layout copied. Paste it into the Basecamp ChatGPT conversation when you are ready to make it permanent.");}catch{if(active()){el("trip-layout-json").select();say("Copy the selected layout text and paste it into ChatGPT.");}}});
 el("trip-layout-import").addEventListener("click",()=>{if(active()){transfer.hidden=false;el("trip-layout-json").value="";el("trip-layout-json").focus();say("Paste a previously copied layout, then select Load Draft.");}});
 el("trip-layout-load").addEventListener("click",()=>{if(!active())return;try{const raw=el("trip-layout-json").value;if(raw.length>100000)throw Error("size");const v=validate(JSON.parse(raw));if(!v)throw Error("layout");draft=v;selected=draft.sections[0]?.fields[0]?.id||"";transfer.hidden=true;el("trip-layout-json").value="";commit("Layout draft loaded.");}catch{say("Invalid or incompatible layout. No changes were made.",true);}});
 el("trip-layout-transfer-close").addEventListener("click",()=>{transfer.hidden=true;el("trip-layout-json").value="";});
 return {open,close,validate,defaultLayout:()=>copy(starter)};
};
