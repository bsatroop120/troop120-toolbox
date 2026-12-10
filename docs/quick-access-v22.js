"use strict";
window.createBasecampQuickAccess=function({client,el,message,icon,getUnit,getActor,getGeneration,canOpen,navigate,canAdmin,canAction,invokeAction,personalDashboardLabel=()=>"My Scouts"}){
  const catalog=[{"key":"troop-website","title":"Troop Website","icon":"globe","url":"http://bsatroop120.net/"},{"key":"venmo","title":"Venmo","icon":"payment","panel":"venmo-panel"},{"key":"packing","title":"Packing Lists","icon":"pack","panel":"packing-panel"},{"key":"scoutbook","title":"Scoutbook Plus","icon":"book","url":"https://advancements.scouting.org/roster"},{"key":"minutes","title":"PLC Minutes","icon":"list","panel":"leadership-reports-panel","tool":"minutes"},{"key":"events","title":"Upcoming Events","icon":"calendar","panel":"overview-panel"},{"key":"annual-calendar","title":"Annual Calendar","icon":"calendar","panel":"annual-calendar-panel"},{"key":"photos","title":"Pictures & Albums","icon":"image","panel":"photos-panel"},{"key":"advancement","title":"My Advancement","icon":"award","panel":"advancement-panel"},{"key":"my-scouts","title":"My Scouts","icon":"people","panel":"my-scouts-panel"},{"key":"meetings","title":"Meeting Plans","icon":"list","panel":"leadership-reports-panel","tool":"meetings"},{"key":"plc","title":"PLC Agendas","icon":"meeting","panel":"leadership-reports-panel","tool":"plc"},{"key":"reports","title":"Leadership Reports","icon":"list","panel":"leadership-reports-panel","tool":"reports"},{"key":"attendance","title":"Attendance","icon":"calendar","panel":"leadership-reports-panel","tool":"attendance"},{"key":"quartermaster","title":"Quartermaster","icon":"box","panel":"leadership-reports-panel","tool":"quartermaster"},{"key":"eagles","title":"Eagles Nest","icon":"award","panel":"eagles-panel"},{"key":"trail-eagle","title":"Trail to Eagle","icon":"award","panel":"eagle-resources-panel"},{"key":"bylaws","title":"Troop Bylaws","icon":"book","panel":"bylaws-panel"},{"key":"electronic-policy","title":"Electronic Use Policy","icon":"book","panel":"electronic-policy-panel"},{"key":"camping-gear","title":"Camping Gear","icon":"tent","panel":"resource-library-panel","tool":"camping-gear"},{"key":"welcome","title":"Welcome","icon":"people","panel":"welcome-panel"},{"key":"handbook","title":"Parent & Scout Handbook","icon":"book","panel":"parent-handbook-panel"},{"key":"orientation","title":"Orientation Slideshow","icon":"list","panel":"orientation-panel"},{"key":"first-campout","title":"First Campout Gear","icon":"tent","panel":"first-campout-panel"},{"key":"certificate","title":"Troop Certificate Builder","icon":"award","url":"https://bsatroop120.github.io/scout-certificate/"},{"key":"dashboard","title":"Dashboard","icon":"home","panel":"dashboard-panel"},{"key":"leadership","title":"PLC & Leadership","icon":"list","panel":"leadership-reports-panel","tool":"reports"},{"key":"resources","title":"Troop Desk","icon":"book","panel":"resource-center-panel"},{"key":"new-parents","title":"New Scouts & Parents","icon":"people","panel":"welcome-panel"},{"key":"rank-scout","title":"Scout Rank","icon":"award","panel":"advancement-panel","tool":"Scout"},{"key":"rank-tenderfoot","title":"Tenderfoot Rank","icon":"award","panel":"advancement-panel","tool":"Tenderfoot"},{"key":"rank-second-class","title":"Second Class Rank","icon":"award","panel":"advancement-panel","tool":"Second Class"},{"key":"rank-first-class","title":"First Class Rank","icon":"award","panel":"advancement-panel","tool":"First Class"},{"key":"merit-badges","title":"Merit Badges Overview","icon":"award","panel":"advancement-panel","tool":"mb-overview"},{"key":"study-guide","title":"Scout Study Guide","icon":"book","panel":"advancement-panel","tool":"study-guide"},{"key":"guide-advancement","title":"Guide to Advancement","icon":"book","url":"https://www.scouting.org/resources/guide-to-advancement/"},{"key":"scouter-rob","title":"Scouter Rob Videos","icon":"image","url":"https://www.youtube.com/channel/UC1nrhdtsFOdvHw0EfT3t9pQ/playlists"},{"key":"trail-eagle-videos","title":"Trail to Eagle Videos","icon":"image","url":"https://www.youtube.com/@scoutsbsa/videos"},{"key":"themed-modules","title":"Themed Modules","icon":"book","url":"https://troopleader.scouting.org/program-features/"},{"key":"eagle-workbook","title":"Eagle Scout Workbook","icon":"award","panel":"eagle-resources-panel","tool":"official-workbook"},{"key":"packing-backpacking","title":"Backpacking Packing List","icon":"pack","panel":"packing-panel","tool":"backpacking"},{"key":"packing-truck-camping","title":"Truck Camping Packing List","icon":"pack","panel":"packing-panel","tool":"truck-camping"},{"key":"packing-day-hikes","title":"Day Hikes Packing List","icon":"pack","panel":"packing-panel","tool":"day-hikes"},{"key":"packing-summer-camp","title":"Summer Camp Packing List","icon":"pack","panel":"packing-panel","tool":"summer-camp"},{"key":"packing-uss-yorktown","title":"USS Yorktown Packing List","icon":"pack","panel":"packing-panel","tool":"uss-yorktown"},{"key":"packing-chuck-box","title":"Chuck Box Packing List","icon":"pack","panel":"packing-panel","tool":"chuck-box"}];
  const byKey=new Map(catalog.map(c=>[c.key,c]));
  Object.defineProperty(byKey.get("my-scouts"),"title",{get:personalDashboardLabel});
  // Recognize previously saved, retired choices so older preferences remain readable.
  // They are not shown in the editor or dashboard and cannot be selected again.
  const retiredKeys=new Set(["uniform","band","calendar","profile","my-settings","my-access","whats-new","send-scoutmaster","read-messages","report-issue","administration","accounts-members","admin-announcements","admin-appearance","admin-band","admin-eagles","admin-google","admin-issues","admin-patrols","admin-photos","admin-resources","admin-calendar","admin-positions","admin-venmo","admin-camping","admin-policy","admin-meetings","admin-packing","admin-handbook","admin-plc","admin-trail-eagle","admin-bylaws"]);
  let patrolCatalog=[];
  const patrolKey=/^patrol:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(center|menu|roster|chuck-box)$/;
  const allPatrols={key:"all-patrols",title:"All Patrols",icon:"people",panel:"all-patrols-panel"};
  catalog.push(allPatrols);byKey.set(allPatrols.key,allPatrols);
  const defaults=["attendance","troop-website","welcome","electronic-policy","venmo","reports"];
  const mobileDefaults=["attendance","reports","minutes","packing-chuck-box","plc","advancement"];
  const mobile=document.documentElement.dataset.mobilePreview==="true";
  const DESKTOP_MAX=6,MOBILE_MAX=6,MAX=mobile?MOBILE_MAX:DESKTOP_MAX;
  const mobileAllowed=/^(Upcoming Events|Annual Calendar|Packing Lists|.*Packing List|My Advancement|.*Rank|Merit Badges Overview|Scout Study Guide|Guide to Advancement|Scouter Rob Videos|Trail to Eagle Videos|PLC & Leadership|PLC Minutes|PLC Agendas|Meeting Plans|Leadership Reports|Attendance|Quartermaster|Themed Modules|Dashboard|Troop Desk|My Scouts|My Scouting Trail|.*Patrol.*)$/i;
  const storageKey=(unit,actor)=>"basecamp-mobile-quick-access-v1:"+encodeURIComponent(unit)+":"+encodeURIComponent(actor);
  if(mobile){
    el("quick-access-reorder-hint").textContent="Choose up to six mobile shortcuts. Touch and drag any selected button to its new position, then tap Save Quick Access. Desktop shortcuts stay unchanged.";
    el("quick-access-default").textContent="Use Default";
    el("quick-access-count").textContent="0 of "+MAX+" selected";
  }
  let dragKey=null,touchDrag=null;
  let saved=null,draft=null,ready=false,loading=false,busy=false,seq=0;
  const active=()=>!!getUnit()&&!!getActor();
  const visible=()=>!el("my-settings-panel").hidden;
  const allowed=c=>active()&&(!mobile||mobileAllowed.test(c.title))&&(!c.admin||canAdmin())&&(!c.panel||canOpen(c.panel))&&(!c.action||canAction(c.action));
  // Existing saved spreadsheet-calendar shortcuts now open the authorized Annual Calendar.
  // Deduplicate accounts that had already selected both calendar shortcuts.
  const filter=keys=>[...new Set((keys??(mobile?mobileDefaults:defaults)).map(k=>k==="calendar"?"annual-calendar":k))].filter(k=>byKey.has(k)&&allowed(byKey.get(k))).slice(0,MAX);
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  const dirty=()=>!same(saved,draft);
  const edit=()=>active()&&visible()&&ready&&!loading&&!busy;
  const validOrder=(keys,max=DESKTOP_MAX)=>Array.isArray(keys)&&keys.length<=max&&new Set(keys).size===keys.length&&keys.every(k=>typeof k==="string"&&(byKey.has(k)||retiredKeys.has(k)||patrolKey.test(k)));
  const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  function button(title,fn,cls="secondary"){const b=node("button",cls,title);b.type="button";b.addEventListener("click",fn);return b;}
  function renderDashboard(){
    const grid=el("dashboard-quick-grid");grid.replaceChildren();
    el("dashboard-quick-customize").disabled=!active()||!canOpen("my-settings-panel");
    if(!active())return;
    const keys=filter(saved);
    for(const key of keys){
      const c=byKey.get(key);
      let tile;
      if(c.url){tile=node("a","dashboard-quick-tile");tile.href=c.url;tile.target="_blank";tile.rel="noopener noreferrer";tile.setAttribute("aria-label","Open "+c.title+" in a new tab");}
      else tile=button("",()=>{
        if(!active()||!allowed(c))return;
        if(c.action){invokeAction(c.action);return;}
        navigate(c.panel,c.tool??null,c.admin?"admin":"troop",c.patrolId??null);
        if(mobile&&!el(c.panel).hidden)document.dispatchEvent(new CustomEvent("basecamp:dashboard-destination",{detail:{panel:c.panel,tool:c.tool??null,patrolId:c.patrolId??null,key:c.key}}));
      },"dashboard-quick-tile");
      tile.append(icon(c.icon),node("strong","",c.title));grid.append(tile);
    }
    if(!keys.length)grid.append(node("p","dashboard-muted quick-access-empty","No shortcuts selected. Use Customize to add your favorites."));
  }
  function render(){
    if(!visible())return;
    const keys=filter(draft),editable=edit(),selected=el("quick-access-selected"),options=el("quick-access-options");
    clearDrag();selected.replaceChildren();options.replaceChildren();
    el("quick-access-count").textContent=keys.length+" of "+MAX+" selected";
    el("quick-access-mode").textContent=ready?(draft===null?(mobile?"Using the default mobile shortcuts":"Using the default shortcuts"):(mobile?"Personal mobile shortcuts":"Personal shortcuts")):"";
    el("quick-access-save").disabled=!editable||!dirty();
    el("quick-access-default").disabled=!editable||draft===null;
    el("quick-access-reload").disabled=!active()||loading||busy;
    if(!ready)return;
    if(!keys.length)selected.append(node("li","quick-access-preview-empty","Choose shortcuts below to build your dashboard."));
    for(const [i,key] of keys.entries()){
      const c=byKey.get(key),row=node("li","dashboard-quick-tile quick-access-selected-tile");
      row.dataset.key=key;row.draggable=editable&&!mobile;row.tabIndex=editable?0:-1;
      row.setAttribute("aria-label",c.title+", position "+(i+1)+" of "+keys.length);
      row.setAttribute("aria-describedby","quick-access-reorder-hint");
      row.setAttribute("aria-disabled",String(!editable));
      row.title=editable?"Drag to reorder "+c.title:c.title;
      const grip=node("span","quick-access-grip","⋮⋮");grip.setAttribute("aria-hidden","true");
      const remove=button("×",()=>toggle(key,false),"secondary quick-access-remove");
      remove.setAttribute("aria-label","Remove "+c.title);remove.title="Remove "+c.title;remove.disabled=!editable;remove.draggable=false;
      row.append(grip,icon(c.icon),node("strong","",c.title),remove);selected.append(row);
    }
    for(const c of [...catalog,...patrolCatalog].filter(allowed).sort((x,y)=>x.title.localeCompare(y.title)||x.key.localeCompare(y.key))){
      const label=node("label","quick-access-choice"),input=node("input");input.type="checkbox";input.checked=keys.includes(c.key);input.disabled=!editable||(!input.checked&&keys.length>=MAX);
      input.addEventListener("change",()=>{toggle(c.key,input.checked);options.querySelector('input[data-shortcut="'+c.key+'"]')?.focus();});input.dataset.shortcut=c.key;
      label.append(input,icon(c.icon),node("span","",c.title));options.append(label);
    }
  }
  function clearDrag(){
    const grid=el("quick-access-selected");
    for(const row of grid.querySelectorAll(".is-dragging,.is-drop-target"))row.classList.remove("is-dragging","is-drop-target");
    touchDrag?.ghost?.remove();
    dragKey=null;touchDrag=null;
  }
  function targetTile(target){
    const row=target?.closest?.(".quick-access-selected-tile[data-key]");
    return row&&row.parentElement===el("quick-access-selected")?row:null;
  }
  function markTarget(row){
    const grid=el("quick-access-selected");
    for(const tile of grid.querySelectorAll(".is-drop-target"))tile.classList.remove("is-drop-target");
    if(row&&row.dataset.key!==dragKey)row.classList.add("is-drop-target");
  }
  function startDrag(key,row){
    clearDrag();dragKey=key;row.classList.add("is-dragging");
  }
  function moveTile(key,targetKey){
    if(!edit()||key===targetKey)return false;
    const order=filter(draft),from=order.indexOf(key),to=order.indexOf(targetKey);
    if(from<0||to<0)return false;
    order.splice(from,1);order.splice(to,0,key);draft=order;changed();
    const tile=[...el("quick-access-selected").children].find(n=>n.dataset.key===key);
    tile?.focus({preventScroll:true});
    return true;
  }
  const tileGrid=el("quick-access-selected");
  tileGrid.addEventListener("dragstart",event=>{
    const row=targetTile(event.target);
    if(mobile||!edit()||!row||event.target.closest?.(".quick-access-remove")){event.preventDefault();return;}
    startDrag(row.dataset.key,row);
    if(event.dataTransfer){event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",dragKey);}
  });
  tileGrid.addEventListener("dragover",event=>{
    if(!dragKey||!edit())return;
    const row=targetTile(event.target);if(!row)return;
    event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect="move";markTarget(row);
  });
  tileGrid.addEventListener("dragleave",event=>{if(!tileGrid.contains(event.relatedTarget))markTarget(null);});
  tileGrid.addEventListener("drop",event=>{
    if(!dragKey||!edit())return;
    event.preventDefault();const key=dragKey,target=targetTile(event.target)?.dataset.key;clearDrag();
    if(target)moveTile(key,target);
  });
  tileGrid.addEventListener("dragend",clearDrag);
  // Touch and pen use pointer capture; only the selected tiles suppress touch panning.
  tileGrid.addEventListener("pointerdown",event=>{
    if((mobile?event.pointerType==="touch":event.pointerType==="mouse")||!event.isPrimary||!edit()||event.target.closest?.(".quick-access-remove"))return;
    const row=targetTile(event.target);if(!row)return;
    startDrag(row.dataset.key,row);touchDrag={kind:"pointer",id:event.pointerId,row};
    row.setPointerCapture(event.pointerId);event.preventDefault();
  });
  tileGrid.addEventListener("pointermove",event=>{
    if(touchDrag?.kind!=="pointer"||touchDrag.id!==event.pointerId)return;
    markTarget(targetTile(document.elementFromPoint(event.clientX,event.clientY)));
  });
  tileGrid.addEventListener("pointerup",event=>{
    if(touchDrag?.kind!=="pointer"||touchDrag.id!==event.pointerId)return;
    const key=dragKey,target=targetTile(document.elementFromPoint(event.clientX,event.clientY))?.dataset.key;
    const row=touchDrag.row;clearDrag();if(row.hasPointerCapture(event.pointerId))row.releasePointerCapture(event.pointerId);
    if(target)moveTile(key,target);
  });
  for(const type of ["pointercancel","lostpointercapture"])tileGrid.addEventListener(type,event=>{if(touchDrag?.kind==="pointer"&&touchDrag.id===event.pointerId)clearDrag();});
  // Native mobile HTML dragging can cancel pointer events (especially on iOS).
  // Handle finger gestures separately, with a floating, noninteractive preview.
  if(mobile){
    const touchById=(list,id)=>Array.from(list).find(t=>t.identifier===id);
    const dropTarget=t=>targetTile(document.elementFromPoint(t.clientX,t.clientY));
    tileGrid.addEventListener("touchstart",event=>{
      if(event.touches.length!==1){if(touchDrag?.kind==="touch")clearDrag();return;}
      if(!edit()||event.target.closest?.(".quick-access-remove"))return;
      const row=targetTile(event.target);if(!row)return;
      const t=event.changedTouches[0];
      if(!t)return;
      const rect=row.getBoundingClientRect();
      startDrag(row.dataset.key,row);
      touchDrag={kind:"touch",id:t.identifier,row,rect,startX:t.clientX,startY:t.clientY,ghost:null};
      if(event.cancelable)event.preventDefault();
    },{passive:false});
    tileGrid.addEventListener("touchmove",event=>{
      if(touchDrag?.kind!=="touch")return;
      if(event.touches.length!==1||!edit()){clearDrag();return;}
      const t=touchById(event.touches,touchDrag.id);if(!t)return;
      if(event.cancelable)event.preventDefault();
      const d=touchDrag,dx=t.clientX-d.startX,dy=t.clientY-d.startY;
      if(!d.ghost&&Math.hypot(dx,dy)<6)return;
      if(!d.ghost){
        const ghost=d.row.cloneNode(true);
        ghost.removeAttribute("tabindex");
        ghost.removeAttribute("aria-describedby");
        ghost.removeAttribute("title");
        ghost.removeAttribute("draggable");
        ghost.setAttribute("aria-hidden","true");
        ghost.className="quick-access-touch-ghost";
        ghost.querySelector(".quick-access-remove")?.remove();
        ghost.style.width=d.rect.width+"px";
        ghost.style.height=d.rect.height+"px";
        document.body.append(ghost);
        d.ghost=ghost;
      }
      d.ghost.style.transform="translate3d("+(d.rect.left+dx)+"px,"+(d.rect.top+dy)+"px,0)";
      markTarget(dropTarget(t));
    },{passive:false});
    tileGrid.addEventListener("touchend",event=>{
      if(touchDrag?.kind!=="touch")return;
      const t=touchById(event.changedTouches,touchDrag.id);if(!t)return;
      if(event.cancelable)event.preventDefault();
      const key=dragKey,target=touchDrag.ghost?dropTarget(t)?.dataset.key:null;
      clearDrag();
      if(target)moveTile(key,target);
    },{passive:false});
    tileGrid.addEventListener("touchcancel",()=>{if(touchDrag?.kind==="touch")clearDrag();});
    tileGrid.addEventListener("contextmenu",event=>{
      if(edit()&&targetTile(event.target)&&!event.target.closest?.(".quick-access-remove"))event.preventDefault();
    });
  }
  tileGrid.addEventListener("keydown",event=>{
    const row=targetTile(event.target);if(!row||event.target!==row||!edit())return;
    const keys=filter(draft),from=keys.indexOf(row.dataset.key);
    const columns=Math.max(1,getComputedStyle(tileGrid).gridTemplateColumns.trim().split(/\s+/).length);
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[event.key];
    if(delta===undefined)return;
    event.preventDefault();const to=from+delta;if(to>=0&&to<keys.length)moveTile(row.dataset.key,keys[to]);
  });
  function changed(){render();message("quick-access-status",dirty()?"Save Quick Access to apply your changes.":"No unsaved changes.");}
  function toggle(key,on){
    if(!edit()||!byKey.has(key)||!allowed(byKey.get(key)))return;
    const keys=filter(draft);
    if(on&&!keys.includes(key)){if(keys.length>=MAX)return;keys.push(key);}
    if(!on&&keys.includes(key))keys.splice(keys.indexOf(key),1);
    draft=keys;changed();
  }
  function ticket(){
    const unit=getUnit(),actor=getActor(),generation=getGeneration(),call=++seq;
    return {unit,actor,valid:()=>!!unit&&!!actor&&unit===getUnit()&&actor===getActor()&&generation===getGeneration()&&call===seq};
  }
  async function load(){
    if(!active()||loading||busy)return;
    const {unit,actor,valid}=ticket();loading=true;ready=false;render();
    message("quick-access-status","Loading Quick Access…");
    try{
      if(mobile){
        // Mobile defaults and device-local personal overrides are independent of desktop.
        saved=null;
        try{
          const raw=window.localStorage.getItem(storageKey(unit,actor));
          if(raw!==null){const parsed=JSON.parse(raw);if(validOrder(parsed,MAX))saved=parsed;}
        }catch{/* Mobile storage unavailable; use mobile defaults. */}
      }else{
        const {data,error}=await client.from("toolbox_personal_quick_access").select("shortcuts").eq("unit_id",unit).eq("profile_id",actor).maybeSingle();
        if(!valid())return;
        if(error||data&&!validOrder(data.shortcuts))throw Error("Invalid shortcuts");
        saved=data?data.shortcuts.slice():null;
      }
      draft=saved?.slice()??null;ready=true;renderDashboard();message("quick-access-status","");
    }catch{if(valid())message("quick-access-status","Quick Access settings are unavailable. Your dashboard remains usable. Select Reload to retry.",true);}
    finally{if(valid()){loading=false;render();}}
  }
  function setPatrols(rows){
    for(const c of patrolCatalog)byKey.delete(c.key);
    patrolCatalog=[];
    for(const p of rows){
      for(const [kind,title,icon,panel,tool] of [["center","Patrol","people","patrol-center-panel",null],["menu","Menu Planning","menu","meal-planning-panel",null],["roster","Patrol Roster","people","patrol-roster-panel",null],["chuck-box","Chuck Box Checklist","box","packing-panel","chuck-box"]]){
        const key="patrol:"+p.id+":"+kind;
        if(!patrolKey.test(key)||byKey.has(key))continue;
        const c={key,title:p.label+" — "+title,icon,panel,tool,patrolId:p.id};patrolCatalog.push(c);byKey.set(key,c);
      }
    }
    renderDashboard();render();
  }
  function reset(){clearDrag();for(const c of patrolCatalog)byKey.delete(c.key);patrolCatalog=[];seq++;saved=null;draft=null;ready=false;loading=false;busy=false;el("dashboard-quick-grid").replaceChildren();el("quick-access-selected").replaceChildren();el("quick-access-options").replaceChildren();message("quick-access-status","");}
  function open(){render();if(!ready&&!loading&&!busy)void load();}
  function canLeave(next){
    if(next==="my-settings-panel"||!visible())return true;
    if(busy){message("quick-access-status","Finish saving Quick Access before leaving.");return false;}
    if(dirty()&&!window.confirm("Discard unsaved Quick Access changes?"))return false;
    draft=saved?.slice()??null;return true;
  }
  el("dashboard-quick-customize").addEventListener("click",()=>{if(active()&&canOpen("my-settings-panel"))navigate("my-settings-panel","quick-access");});
  el("quick-access-default").addEventListener("click",()=>{if(edit()){draft=null;changed();}});
  el("quick-access-reload").addEventListener("click",()=>{if(active()&&!loading&&!busy&&(!dirty()||window.confirm("Discard unsaved Quick Access changes?")))void load();});
  el("quick-access-save").addEventListener("click",async()=>{
    if(!edit()||!dirty())return;
    const {unit,actor,valid}=ticket(),order=draft===null?null:filter(draft);
    busy=true;render();message("quick-access-status","Saving Quick Access…");
    try{
      if(mobile){
        const key=storageKey(unit,actor);
        if(order===null)window.localStorage.removeItem(key);
        else window.localStorage.setItem(key,JSON.stringify(order));
      }else{
        const {error}=await client.rpc("save_toolbox_personal_quick_access",{p_unit_id:unit,p_shortcuts:order});
        if(!valid())return;if(error)throw error;
      }
      if(!valid())return;
      saved=order?.slice()??null;draft=saved?.slice()??null;renderDashboard();message("quick-access-status",saved===null?(mobile?"Default mobile shortcuts restored.":"Default shortcuts restored."):(mobile?"Mobile Quick Access saved on this device.":"Quick Access saved to your account."));
    }catch{if(valid())message("quick-access-status",mobile?"Mobile shortcuts could not be saved on this device. Check browser storage settings and retry.":"Save could not be confirmed. Reload before retrying.",true);}
    finally{if(valid()){busy=false;render();}}
  });
  return {reset,open,load,canLeave,renderDashboard,setPatrols};
};
