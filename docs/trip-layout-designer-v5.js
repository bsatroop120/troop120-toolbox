"use strict";
// Layout-only draft tool. The blueprint uses stable field IDs, never trip record values.
window.createTripLayoutDesigner=function({el,sections,labels,canEdit,getUnit,approvedDefault,getPublished,publish}){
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
 const requiredFields=new Set(["general:$title","general:$start","general:$end","general:$status"]);
 const minWidth=m=>m.type==="vehicles"?12:m.type==="task"?4:m.type==="cost"?6:m.type==="link"?3:2;
 // Explicit, non-overlapping positions. Rows are independent of field order.
 const MAX_ROWS=120;
 const heightFor=(m,f)=>m.type==="vehicles"?5:m.type==="textarea"?Math.max(1,Math.ceil((30+18*f.rows)/60)):1;
 const order=(a,b)=>a.row-b.row||a.column-b.column;
 function overlaps(a,b){
  return a.column<b.column+b.width&&b.column<a.column+a.width&&a.row<b.row+heightFor(meta.get(b.id),b)&&b.row<a.row+heightFor(meta.get(a.id),a);
 }
 function inside(f){return Number.isInteger(f.row)&&Number.isInteger(f.column)&&f.row>=1&&f.column>=1&&f.column+f.width<=13&&f.row+heightFor(meta.get(f.id),f)<=MAX_ROWS+1;}
 function placement(s,f){
  if(!inside(f))return "Position exceeds the section grid.";
  const hit=s.fields.find(other=>other.id!==f.id&&overlaps(other,f));
  return hit?"Space occupied by "+meta.get(hit.id).label+". Move or resize that field first.":"";
 }
 function packLegacy(x){
  const result=copy(x);result.version=2;
  for(const s of result.sections){
   let row=1,col=1,height=1;
   for(const f of s.fields){
    if(col+f.width>13){row+=height;col=1;height=1;}
    f.row=row;f.column=col;col+=f.width;height=Math.max(height,heightFor(meta.get(f.id),f));
   }
  }
  return result;
 }
 const defaults=approvedDefault?copy(approvedDefault):packLegacy(starter);
 // Accept older drafts and convert their existing order/widths without discarding them.
 function validate(x){
  if(!x||![1,2].includes(x.version)||!Array.isArray(x.sections)||x.sections.length!==starter.sections.length)return null;
  const seen=new Set(),seenSections=new Set(),out={version:x.version,sections:[]};
  for(const s of x.sections){
   if(!s||!sectionMeta.has(s.id)||seenSections.has(s.id)||!Array.isArray(s.fields))return null;seenSections.add(s.id);
   const clean={id:s.id,fields:[]};out.sections.push(clean);
   for(const field of s.fields){
    const m=meta.get(field?.id);
    if(!m||seen.has(field.id)||m.adult!==sectionMeta.get(s.id).adult||(fixedTypes.has(m.type)&&s.id!==m.home)||!Number.isInteger(field.width)||field.width<minWidth(m)||field.width>12)return null;
    if(m.type==="textarea"&&(!Number.isInteger(field.rows)||field.rows<1||field.rows>14))return null;
    const f={id:field.id,width:field.width,...(m.type==="textarea"?{rows:field.rows}:{})};
    if(x.version===2){f.row=field.row;f.column=field.column;if(placement(clean,f))return null;}
    seen.add(field.id);clean.fields.push(f);
   }
  }
  if([...requiredFields].some(id=>!seen.has(id)))return null;
  const positioned=x.version===1?packLegacy(out):out;
  if(positioned.sections.some(s=>s.fields.some(f=>!inside(f))))return null;
  for(const s of positioned.sections)s.fields.sort(order);
  return positioned;
 }
 let draft=copy(defaults),storageKey="",selected="",dragged="",preview=false,storageOK=true,publishing=false,openRevision=0;
 const active=()=>dlg.open&&canEdit()&&!publishing;
 function say(text,error=false){notice.textContent=text;notice.dataset.error=String(error);}
 function saveDraft(){
  if(!active())return;
  try{localStorage.setItem(storageKey,JSON.stringify(draft));storageOK=true;}catch{storageOK=false;}
 }
 function commit(text="Layout draft saved in this browser."){saveDraft();render();say(storageOK?text:"Browser storage unavailable. Copy the layout before closing.");}
 function locate(id){for(const s of draft.sections){const i=s.fields.findIndex(f=>f.id===id);if(i!==-1)return {s,i,f:s.fields[i]};}return null;}
 function allowed(id,target){
  const m=meta.get(id);
  return m&&target&&m.adult===sectionMeta.get(target.id).adult&&(!fixedTypes.has(m.type)||m.home===target.id);
 }
 function changeField(s,f,patch){
  const next={...f,...patch},error=placement(s,next);
  if(error){renderSelection();say(error,true);return false;}
  Object.assign(f,next);return true;
 }
 function move(id,targetId,row,column){
  if(!active())return;
  const source=locate(id),target=draft.sections.find(s=>s.id===targetId);
  if(!source||!target)return;
  if(!allowed(id,target)){say("Move fields only to sections with matching access. Calculations, vehicle rows and checklist items stay in their own sections.",true);renderSelection();return;}
  if(row===undefined){
   row=Math.max(1,...target.fields.filter(f=>f.id!==id).map(f=>f.row+heightFor(meta.get(f.id),f)));
   column=1;
  }
  const next={...source.f,row,column},error=placement(target,next);
  if(error){say(error,true);renderSelection();return;}
  source.s.fields.splice(source.i,1);target.fields.push(next);target.fields.sort(order);selected=id;commit();
 }
 function removeSelected(){
  if(!active()||preview)return;
  const p=locate(selected);if(!p||requiredFields.has(selected))return;
  const label=meta.get(selected).label;p.s.fields.splice(p.i,1);selected="";commit(label+" removed from the layout. Saved trip values are retained.");
 }
 function restoreField(id){
  if(!active()||preview||!meta.has(id)||locate(id))return;
  const m=meta.get(id),target=draft.sections.find(s=>s.id===m.home);
  const original=defaults.sections.flatMap(s=>s.fields).find(f=>f.id===id);
  if(!target||!original)return;
  const field={...original};let placed=!placement(target,field);
  if(!placed)for(let row=1;row<=MAX_ROWS&&!placed;row++)for(let column=1;column<=13-field.width&&!placed;column++){
   const candidate={...field,row,column};if(!placement(target,candidate)){Object.assign(field,candidate);placed=true;}
  }
  if(!placed){say("No space for "+m.label+" in its original section. Move or resize fields first.",true);return;}
  target.fields.push(field);target.fields.sort(order);selected=id;commit(m.label+" restored. Move or resize it as needed.");
 }
 function moveRelative(dir){const p=locate(selected);if(p)move(selected,p.s.id,p.f.row+dir,p.f.column);}
 function insertRow(){
  const p=locate(selected);if(!p)return;
  if(p.s.fields.some(f=>f.row>=p.f.row&&!inside({...f,row:f.row+1}))){say("The section has reached its row limit.",true);return;}
  const at=p.f.row;for(const f of p.s.fields)if(f.row>=at)f.row++;
  commit("Blank row inserted above the selected field. Drag a field into the new space.");
 }
 function clearDrop(){for(const marker of canvas.querySelectorAll(".layout-position-marker"))marker.hidden=true;}
 function pointAt(grid,e){
  const rowCells=[...grid.querySelectorAll('[data-slot-column="1"]')],colCells=[...grid.querySelectorAll('[data-slot-row="1"]')];
  const nearest=(cells,axis,value)=>cells.reduce((best,n)=>{
   const r=n.getBoundingClientRect(),mid=axis==="x"?r.left+r.width/2:r.top+r.height/2;
   return !best||Math.abs(value-mid)<best.dist?{node:n,dist:Math.abs(value-mid)}:best;
  },null)?.node;
  const y=nearest(rowCells,"y",e.clientY),x=nearest(colCells,"x",e.clientX);
  return y&&x?{row:Number(y.dataset.slotRow),column:Number(x.dataset.slotColumn)}:null;
 }
 function wireDrop(grid,s,marker){
  const target=e=>{
   const p=locate(dragged),point=pointAt(grid,e);if(!p||!point)return null;
   const candidate={...p.f,row:point.row,column:Math.min(point.column,13-p.f.width)};
   return {candidate,error:allowed(dragged,s)?placement(s,candidate):"Fields must remain in compatible sections."};
  };
  grid.addEventListener("dragover",e=>{
   if(!active()||!dragged||preview)return;e.preventDefault();clearDrop();
   const t=target(e);if(!t)return;
   const f=t.candidate,m=meta.get(f.id);marker.style.gridColumn=f.column+" / span "+f.width;
   marker.style.gridRow=f.row+" / span "+Math.min(heightFor(m,f),Number(grid.dataset.rowCount)-f.row+1);
   marker.hidden=false;marker.classList.toggle("layout-blocked",!!t.error);e.dataTransfer.dropEffect=t.error?"none":"move";
  });
  grid.addEventListener("dragleave",e=>{if(!grid.contains(e.relatedTarget))marker.hidden=true;});
  grid.addEventListener("drop",e=>{
   if(!dragged||!active())return;e.preventDefault();e.stopPropagation();
   const t=target(e);marker.hidden=true;
   if(t){if(t.error)say(t.error,true);else move(dragged,s.id,t.candidate.row,t.candidate.column);}
   dragged="";
  });
 }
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
  const title=el("trip-layout-selected"),width=el("trip-layout-width"),height=el("trip-layout-rows"),target=el("trip-layout-section"),row=el("trip-layout-row"),column=el("trip-layout-column"),p=locate(selected),m=meta.get(selected);
  title.textContent=p?m.label:"Select a field to adjust it";
  width.replaceChildren();height.replaceChildren();target.replaceChildren();column.replaceChildren();
  const disabled=!p||preview;
  width.disabled=disabled;height.disabled=disabled||m?.type!=="textarea";target.disabled=disabled||fixedTypes.has(m?.type);row.disabled=disabled;column.disabled=disabled;
  el("trip-layout-up").disabled=disabled||p.f.row===1;el("trip-layout-down").disabled=disabled||p.f.row+heightFor(m,p.f)>MAX_ROWS;
  el("trip-layout-insert-row").disabled=disabled;
  const remove=el("trip-layout-remove"),restore=el("trip-layout-restore"),add=el("trip-layout-add");
  remove.disabled=disabled||requiredFields.has(selected);remove.title=requiredFields.has(selected)?"Required trip information cannot be removed":"Remove this field from the layout (saved data is retained)";
  const previous=restore.value,missing=[...meta].filter(([id])=>!locate(id));
  restore.replaceChildren(new Option(missing.length?"Select a removed field…":"No removed fields",""),...missing.map(([id,m])=>new Option(sectionMeta.get(m.home).title+" — "+m.label,id)));
  if(missing.some(([id])=>id===previous))restore.value=previous;
  restore.disabled=preview||!missing.length;add.disabled=preview||!restore.value;
  if(!p){row.value="";return;}
  for(let i=minWidth(m);i<=13-p.f.column;i++)width.append(new Option(i+" / 12 ("+Math.round(i/12*100)+"%)",String(i)));
  width.value=String(p.f.width);
  for(let i=1;i<=14;i++)height.append(new Option(String(i)+" lines",String(i)));height.value=String(p.f.rows||2);
  row.max=String(MAX_ROWS-heightFor(m,p.f)+1);row.value=String(p.f.row);
  for(let i=1;i<=13-p.f.width;i++)column.append(new Option(String(i),String(i)));column.value=String(p.f.column);
  for(const s of draft.sections)if(sectionMeta.get(s.id).adult===m.adult&&(!fixedTypes.has(m.type)||s.id===m.home))target.append(new Option(sectionMeta.get(s.id).title,s.id));target.value=p.s.id;
 }
 function addResize(n,f,m,grid,s){
  const handle=make("button","↔","layout-resize");handle.type="button";handle.title="Drag to resize width without moving other fields";handle.setAttribute("aria-label","Resize "+m.label);
  handle.addEventListener("pointerdown",e=>{
   if(!active()||preview||e.button!==0)return;e.preventDefault();select(f.id);
   const start=e.clientX,initial=f.width,rect=grid.getBoundingClientRect(),unit=(rect.width-14)/12;if(unit<=0)return;
   handle.setPointerCapture(e.pointerId);
   const update=ev=>{
    if(!active()||ev.pointerId!==e.pointerId)return;
    let width=Math.max(minWidth(m),Math.min(13-f.column,initial+Math.round((ev.clientX-start)/unit)));
    while(width>=minWidth(m)&&placement(s,{...f,width}))width--;
    if(width<minWidth(m))return;
    f.width=width;n.style.gridColumn=f.column+" / span "+f.width;el("trip-layout-width").value=String(f.width);handle.textContent=f.width+"/12";
   };
   const finish=ev=>{if(ev.pointerId!==e.pointerId)return;handle.removeEventListener("pointermove",update);handle.removeEventListener("pointerup",finish);handle.removeEventListener("pointercancel",finish);if(active())commit();};
   handle.addEventListener("pointermove",update);handle.addEventListener("pointerup",finish);handle.addEventListener("pointercancel",finish);
  });n.append(handle);
 }
 function render(){
  if(!active())return;canvas.classList.toggle("layout-preview-mode",preview);canvas.replaceChildren();
  for(const [si,s] of draft.sections.entries()){
   if(preview&&!s.fields.length)continue;
   s.fields.sort(order);
   const sm=sectionMeta.get(s.id),section=make("section",undefined,"trip-section layout-section"),h=make("h3",sm.title),grid=make("div",undefined,"layout-grid");
   if(sm.adult)h.append(make("small","Adult leaders only","trip-adult-label"));
   const last=Math.max(1,...s.fields.map(f=>f.row+heightFor(meta.get(f.id),f)-1));
   const rowCount=preview?last:Math.min(MAX_ROWS,last+1);
   grid.dataset.rowCount=String(rowCount);grid.style.gridTemplateRows="repeat("+rowCount+", minmax(var(--layout-row-height), auto))";
   if(!preview){
    const actions=make("span",undefined,"layout-section-actions");
    const up=button("↑",()=>{[draft.sections[si-1],draft.sections[si]]=[draft.sections[si],draft.sections[si-1]];commit();});up.disabled=si===0;up.title="Move section up";up.setAttribute("aria-label","Move "+sm.title+" up");
    const down=button("↓",()=>{[draft.sections[si+1],draft.sections[si]]=[draft.sections[si],draft.sections[si+1]];commit();});down.disabled=si===draft.sections.length-1;down.title="Move section down";down.setAttribute("aria-label","Move "+sm.title+" down");actions.append(up,down);h.append(actions);
    for(let r=1;r<=rowCount;r++)for(let c=1;c<=12;c++){
     const slot=make("div",undefined,"layout-slot");slot.dataset.slotRow=String(r);slot.dataset.slotColumn=String(c);slot.style.gridRow=String(r);slot.style.gridColumn=String(c);slot.setAttribute("aria-hidden","true");
     if(c===1)slot.textContent=String(r);
     slot.addEventListener("click",()=>{if(selected&&active())move(selected,s.id,r,c);});grid.append(slot);
    }
    const marker=make("div",undefined,"layout-position-marker");marker.hidden=true;marker.setAttribute("aria-hidden","true");grid.append(marker);wireDrop(grid,s,marker);
   }
   for(const f of s.fields){
    const m=meta.get(f.id),n=make("div",undefined,"layout-field");n.dataset.layoutField=f.id;n.style.gridColumn=f.column+" / span "+f.width;n.style.gridRow=f.row+" / span "+heightFor(m,f);
    if(!preview){
     n.classList.toggle("layout-selected",f.id===selected);n.addEventListener("click",()=>select(f.id));
     const grip=make("button","⋮⋮","layout-grip");grip.type="button";grip.draggable=true;grip.title="Drag "+m.label+" to a grid position";grip.setAttribute("aria-label","Select or drag "+m.label);
     grip.addEventListener("click",()=>select(f.id));grip.addEventListener("dragstart",e=>{if(!active()||preview){e.preventDefault();return;}select(f.id);dragged=f.id;e.dataTransfer.setData("text/plain",f.id);e.dataTransfer.effectAllowed="move";});
     grip.addEventListener("dragend",()=>{dragged="";clearDrop();});
     n.append(grip);
    }
    n.append(content(f,m));if(!preview)addResize(n,f,m,grid,s);grid.append(n);
   }
   section.append(h,grid);canvas.append(section);
  }
  el("trip-layout-preview").textContent=preview?"Edit Layout":"Preview Layout";el("trip-layout-tools").hidden=preview;renderSelection();
 }
 function open(){
  if(!canEdit()||dlg.open)return;
  const published=getPublished();openRevision=published.version;publishing=false;el("trip-layout-publish").disabled=false;
  const unit=String(getUnit());storageKey="basecamp:trip-layout-draft:v2:"+unit+":revision:"+openRevision;draft=copy(published.layout||defaults);storageOK=true;
  try{
   for(const key of [storageKey]){
    const raw=localStorage.getItem(key);if(!raw)continue;
    try{const v=validate(JSON.parse(raw));if(v){draft=v;break;}}catch{}
   }
  }catch{storageOK=false;}
  selected=draft.sections.flatMap(s=>s.fields)[0]?.id||"";preview=false;dragged="";transfer.hidden=true;el("trip-layout-json").value="";
  dlg.showModal();render();saveDraft();say(storageOK?"Drag a field into any empty grid space, or select it and set Row and Column. Click an empty cell to place the selected field. Resize without shifting other fields. Remove optional fields or restore them from the selector; saved values are retained.":"Browser storage unavailable. Copy your layout before closing.");
 }
 function close(force=false){if(publishing&&!force)return;if(dlg.open)dlg.close();selected="";dragged="";transfer.hidden=true;el("trip-layout-json").value="";}
 el("trip-layout-close").addEventListener("click",()=>close());
 dlg.addEventListener("cancel",e=>{if(publishing)e.preventDefault();});
 dlg.addEventListener("close",()=>{selected="";dragged="";transfer.hidden=true;el("trip-layout-json").value="";});
 el("trip-layout-preview").addEventListener("click",()=>{if(active()){preview=!preview;render();}});
 el("trip-layout-width").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p&&changeField(p.s,p.f,{width:Number(el("trip-layout-width").value)}))commit();}});
 el("trip-layout-rows").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p&&meta.get(selected).type==="textarea"&&changeField(p.s,p.f,{rows:Number(el("trip-layout-rows").value)}))commit();}});
 el("trip-layout-section").addEventListener("change",()=>{if(active())move(selected,el("trip-layout-section").value);});
 el("trip-layout-row").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p)move(selected,p.s.id,Number(el("trip-layout-row").value),p.f.column);}});
 el("trip-layout-column").addEventListener("change",()=>{if(active()){const p=locate(selected);if(p)move(selected,p.s.id,p.f.row,Number(el("trip-layout-column").value));}});
 el("trip-layout-insert-row").addEventListener("click",()=>{if(active())insertRow();});
 el("trip-layout-remove").addEventListener("click",removeSelected);
 el("trip-layout-restore").addEventListener("change",()=>{el("trip-layout-add").disabled=!active()||preview||!el("trip-layout-restore").value;});
 el("trip-layout-add").addEventListener("click",()=>restoreField(el("trip-layout-restore").value));
 el("trip-layout-up").addEventListener("click",()=>{if(active())moveRelative(-1);});el("trip-layout-down").addEventListener("click",()=>{if(active())moveRelative(1);});
 el("trip-layout-reset").addEventListener("click",()=>{if(active()&&window.confirm("Reset your draft to the currently published layout?")){draft=copy(getPublished().layout||defaults);selected=draft.sections.flatMap(s=>s.fields)[0]?.id||"";commit("Published layout restored in this browser.");}});
 el("trip-layout-export").addEventListener("click",async()=>{if(!active())return;const value=JSON.stringify(draft);transfer.hidden=false;el("trip-layout-json").value=value;try{await navigator.clipboard.writeText(value);if(active())say("Layout copied. Keep it as a backup or import it on another computer.");}catch{if(active()){el("trip-layout-json").select();say("Copy the selected layout text as a backup.");}}});
 el("trip-layout-publish").addEventListener("click",async()=>{if(!active()||publishing)return;const clean=validate(draft);if(!clean){say("Invalid layout. Review field positions.",true);return;}if(!window.confirm("Publish this layout for everyone in the troop? Existing trip data will not change."))return;publishing=true;el("trip-layout-publish").disabled=true;const key=storageKey;try{const r=await publish(clean,openRevision);if(!r)throw Error("Publish failed");try{localStorage.removeItem(key);}catch{}if(dlg.open&&canEdit()){say("Layout published.");close(true);}}catch(e){if(dlg.open&&canEdit())say(e?.message==="Trip layout changed; reload before publishing"?"Another administrator published a layout. Copy your draft, close, and refresh before importing it again.":"Unable to publish. Your draft is preserved; refresh and try again.",true);}finally{publishing=false;el("trip-layout-publish").disabled=false;}});
 el("trip-layout-import").addEventListener("click",()=>{if(active()){transfer.hidden=false;el("trip-layout-json").value="";el("trip-layout-json").focus();say("Paste a previously copied layout, then select Load Draft.");}});
 el("trip-layout-load").addEventListener("click",()=>{if(!active())return;try{const raw=el("trip-layout-json").value;if(raw.length>100000)throw Error("size");const v=validate(JSON.parse(raw));if(!v)throw Error("layout");draft=v;selected=draft.sections.flatMap(s=>s.fields)[0]?.id||"";transfer.hidden=true;el("trip-layout-json").value="";commit("Layout draft loaded.");}catch{say("Invalid or incompatible layout. No changes were made.",true);}});
 el("trip-layout-transfer-close").addEventListener("click",()=>{transfer.hidden=true;el("trip-layout-json").value="";});
 return {open,close:()=>close(true),validate,defaultLayout:()=>copy(defaults)};
};
