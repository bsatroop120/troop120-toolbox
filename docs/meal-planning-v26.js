"use strict";
// Canonical persisted meal-plan identity, shared with Upcoming Events.
window.BasecampMealPlanEventKey=e=>/^(google|scoutbook):[a-f0-9]{64}$/.test(e?.event_key||"")&&e.event_key.startsWith(e.source+":")?e.event_key:e?.event_url||(e?.starts_at&&e?.title?e.starts_at+"|"+e.title:"");
window.createToolboxMealPlanning = function createToolboxMealPlanning({client,getUnit,getMealUnit,getGeneration,el,message,icon,onPatrolAccess=()=>{},onPatrolChanged=()=>{},onEventBack=()=>{}}){
  const duties=[
    ["head-cook","Head Cook","Plan and execute meal preparation, coordinate the Assistant Cook, operate stoves or cook fires, handle seasoning, and ensure food hygiene and safety."],
    ["assistant-cook","Assistant Cook","Assist with meal preparation, chop ingredients, season food, operate cooking equipment as appropriate, and follow food hygiene and safety rules."],
    ["head-cleanup","Head Cleanup","Lead dishwashing, rinsing, sanitizing, and kitchen cleanup."],
    ["assistant-cleanup","Assistant Cleanup","Assist with washing, rinsing, sanitizing dishes, utensils, and cooking equipment."],
    ["fire-water","Fire & Water","Fetch and supply water for cooking and washing, gather fuel, set up lightweight or propane camp stoves, and safely build, light, manage and extinguish campfires."],
    ["site-cleanup","Site Cleanup","Keep the patrol campsite clean and organized, manage trash, and follow Leave No Trace principles."],
    ["tool-yard","Tool Yard","Organize, maintain and properly secure tools in the designated tool yard."]
  ];
  const mealDuties=duties.slice(0,4),dailyDuties=duties.slice(4);
  const dayKey=day=>day.trim().toLowerCase();
  const shopperDescription="Review the menu, prepare the shopping list, purchase food and supplies within the patrol budget, and retain receipts.";
  const $=el, node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
  const btn=(text,fn,cls="secondary")=>{const b=node("button",cls,text);b.type="button";b.addEventListener("click",fn);return b};
  const copy=v=>JSON.parse(JSON.stringify(v));
  const meal=(day,kind)=>({id:crypto.randomUUID(),day,kind,menu:"",duties:{}});
  function blankShoppingItem(){return {item:"",quantity:"",purchased:false}}
  function ensureShoppingRow(items,min=10){while(items.length<min)items.push(blankShoppingItem());return items}
  function shoppingHasContent(item){return Boolean(item.item.trim()||item.quantity.trim()||item.purchased)}
  function shoppingForSave(items){return items.filter(shoppingHasContent)}
  function parseAttending(value,badInput=false){
  if(badInput)return undefined;
  if(value==="")return null;
  const n=Number(value);
  return Number.isInteger(n)&&n>=0&&n<=500?n:undefined;
}
  function attendingLabel(value){
  return Number.isInteger(value)&&value>=0&&value<=500?String(value):"Not set";
}
  const schedule=window.basecampMealEventSchedule;
  const defaultPlan=event=>{const template=schedule.build(event);return {roster_required:true,meals:template.meals.map(m=>meal(m.day,m.kind)),daily_duties:template.days.map(day=>({day,duties:{}})),shoppers:[null,null],shopping:ensureShoppingRow([]),attending:null};};
  const when=e=>{try{return schedule.describe(e);}catch{return new Date(e.event_start||e.starts_at).toLocaleDateString("en-US",{timeZone:"America/New_York",month:"short",day:"numeric",year:"numeric"});}};
  const eventKey=window.BasecampMealPlanEventKey;
  function isMealPlanningMeeting(title){
  const name=title.trim().replace(/[’']/g,"").replace(/\s+/g," ");
  return /\bmeetings?\b/i.test(name)
    || /^(?:PLC|Patrol Leaders(?: Council)?)(?:\s*[-–—:]\s*.*)?$/i.test(name)
    || /^(?:Parents?(?: & | and |\/\s*)?(?:Committee)?|Parents? Committee|Committee)$/i.test(name);
}
  let patrols=[],scouts=[],assignments=[],plans=[],events=[],editor=null,tab="menu",dirty=false,busy=false,loadSeq=0,patrolSeq=0,patrolBusy=false;
  let patrolEdit=null,patrolReady=false,mealReady=false,removing=false;
  const patchEditor=window.BasecampPatrolPatches?.createEditor({client,el,getUnit,getGeneration,onState:()=>{$("patrol-save").disabled=!getUnit()||!patrolReady||patrolBusy||!!patchEditor?.isPending();}});
  let mealPatrols=[],mealRoster=[],selectedPatrolId=null;
  const validMeal=(u,g)=>!!u&&u===getMealUnit()&&g===getGeneration();
  const canEditPatrol=id=>mealPatrols.some(p=>p.id===id&&p.can_edit===true);
  const editablePatrols=()=>mealPatrols.filter(p=>p.active&&p.can_edit===true);
  // A lease is per patrol and per editor/tab; role permission alone never enables editing.
  let lockInfo=null,lease=null,lockBusy=false,polling=false,renderedEditable=null;
  const statusToken=crypto.randomUUID();
  const ownsLease=id=>!!lease&&lease.unit===getMealUnit()&&lease.patrol===id&&lockInfo?.mine===true&&Date.now()<lease.until;
  const canEditCurrent=()=>!!editor&&canEditPatrol(editor.patrol_id)&&ownsLease(editor.patrol_id);
  const lockLabel=()=>lockInfo?.locked?"Locked by "+(lockInfo.owner_name||"another member"):"";
  const lockedElsewhere=()=>lockInfo?.locked&&!lockInfo.mine;
  const unavailable=()=>!lockInfo||lockedElsewhere()||lockBusy;
  const lockRPC=(unit,patrol,token,action)=>checked(client.rpc("manage_toolbox_meal_lock",{p_unit_id:unit,p_patrol_id:patrol,p_token:token,p_action:action}));
  function acceptLock(info,token,unit,patrol){
    if(!info||typeof info.locked!=="boolean"||typeof info.mine!=="boolean")throw Error("Invalid meal lock status");
    lockInfo=info;
    if(info.mine){
      if(!info.locked||!Number.isFinite(info.remaining_ms)||info.remaining_ms<=0)throw Error("Invalid meal lock expiry");
      lease={unit,patrol,token,until:Date.now()+Math.max(0,info.remaining_ms-2000)};
    }else if(lease?.unit===unit&&lease?.patrol===patrol)lease=null;
  }
  async function acquireLock(unit,patrol,g,seq){
    const token=lease?.unit===unit&&lease?.patrol===patrol?lease.token:crypto.randomUUID();
    let info;try{info=await lockRPC(unit,patrol,token,"acquire")}catch(e){try{await lockRPC(unit,patrol,token,"release")}catch{}throw e}
    if(!validMeal(unit,g)||seq!==loadSeq||selectedPatrolId!==patrol||$("meal-planning-panel").hidden){
      if(info?.mine)try{await lockRPC(unit,patrol,token,"release")}catch{}
      return false;
    }
    acceptLock(info,token,unit,patrol);
    return ownsLease(patrol);
  }
  async function releaseLock(){
    const held=lease;lease=null;lockInfo=null;
    if(held)try{await lockRPC(held.unit,held.patrol,held.token,"release")}catch{/* lease expires if connection is lost */}
  }
  function lockMessage(){
    if(!lockInfo)return "Checking edit availability…";
    if(lockedElsewhere())return lockLabel()+" — saved plans are view-only.";
    if(lockInfo.mine)return "You are editing this patrol’s plans.";
    return "";
  }
  async function pollLock(){
    const unit=getMealUnit(),patrol=selectedPatrolId,g=getGeneration(),seq=loadSeq;
    if(!unit||!patrol||!mealReady||polling||lockBusy||busy||removing||$("meal-planning-panel").hidden||document.hidden)return;
    polling=true;
    const held=lease,token=held?.token||statusToken;
    const oldLabel=lockMessage();
    const valid=()=>validMeal(unit,g)&&seq===loadSeq&&selectedPatrolId===patrol&&!$("meal-planning-panel").hidden&&!lockBusy&&!busy&&!removing&&lease===held;
    try{
      const info=await lockRPC(unit,patrol,token,held?"renew":"status");
      if(!valid())return;
      acceptLock(info,token,unit,patrol);
    }catch{
      if(!valid())return;
      lockInfo=null;
    }finally{polling=false}
    if(!validMeal(unit,g)||seq!==loadSeq||selectedPatrolId!==patrol||$("meal-planning-panel").hidden)return;
    if(editor){
      if(renderedEditable!==canEditCurrent()){
        // Capture the separately stored attending input before switching to read-only.
        if(renderedEditable){const attending=readAttending();if(attending!==undefined)editor.plan.attending=attending;}
        renderTab();
      }else syncEditor();
      if(dirty&&!canEditCurrent())message("meal-status","Your editing lock is no longer confirmed. Unsaved changes remain in this view; copy or print them before reopening the plan.",true);
    }else if($("meal-create-dialog").open){
      if(!ownsLease(patrol)){$("meal-start").disabled=true;message("meal-create-status",lockLabel()||"Your editing lock is unavailable. Cancel and reopen New Meal Plan.",true);}
      else if(oldLabel!==lockMessage())previewEvent();
    }else if(oldLabel!==lockMessage())renderList();
  }
  window.setInterval(()=>void pollLock(),10000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void pollLock()});
  window.addEventListener("focus",()=>void pollLock());
  window.addEventListener("pageshow",()=>void pollLock());
  window.addEventListener("pagehide",()=>{void releaseLock()});

  const valid=(u,g)=>!!u&&u===getUnit()&&g===getGeneration();
  function selectOptions(select,options,selected="",placeholder="Select"){
    select.replaceChildren();const first=node("option","",placeholder);first.value="";select.append(first);
    for(const [value,label] of options){const o=node("option","",label);o.value=value;select.append(o)}
    select.value=selected||"";
    if(select.selectedIndex<0)select.selectedIndex=0;
  }
  function closeCreate(){
    const dialog=$("meal-create-dialog");if(dialog.open)dialog.close();
    message("meal-create-status","");$("meal-event-preview").hidden=true;$("meal-event-preview").replaceChildren();
  }
  let returnToEvents=false;
  function reset(){
    returnToEvents=false;
    delete $("meal-planning-panel").dataset.eventReturn;
    void releaseLock();lockBusy=false;polling=false;
    mealPatrols=[];mealRoster=[];selectedPatrolId=null;
    loadSeq++;patrolSeq++;patrols=[];scouts=[];assignments=[];plans=[];events=[];editor=null;dirty=false;busy=false;patrolBusy=false;patrolEdit=null;patrolReady=false;mealReady=false;removing=false;
    for(const id of ["patrol-directory","patrol-archive-list","patrol-roster","meal-plan-list","meal-tab-content","meal-print","meal-event-title","meal-event-detail","meal-editor-state","meal-new-patrol","meal-new-event","meal-patrol-filter","meal-access-summary","meal-new-patrol-name"])$(id).replaceChildren();
    document.body.classList.remove("meal-print-mode");
    for(const id of ["patrol-status","meal-status"])message(id,"");
    $("meal-attending").value="";$("meal-attending-readonly").textContent="";
    $("meal-toolbar-shoppers").hidden=true;$("meal-toolbar-shopper-names").textContent="";
    $("meal-editor").hidden=true;$("meal-list-view").hidden=false;closeCreate();
    $("patrol-archived").hidden=true;$("patrol-archived").open=false;
    closePatrolEditor();$("patrol-save").disabled=true;$("patrol-add").disabled=true;
    $("meal-new").disabled=true;$("meal-start").disabled=true;$("meal-save").hidden=true;
    $("meal-lock-status").textContent="";$("meal-new-lock-target").removeAttribute("title");$("meal-new-lock-target").tabIndex=-1;
    $("meal-patrol-filter-field").hidden=true;$("meal-new-patrol-field").hidden=false;$("meal-new-patrol-name").hidden=true;
  }
  function canLeave(id,patrolId=null){
    const same=id==="meal-planning-panel"&&patrolId===selectedPatrolId;
    if(same)return true;
    if(id!=="patrol-admin-panel"&&!$("patrol-form").hidden){
      if(patrolBusy)return false;
      if(patchEditor?.hasDraft()&&!window.confirm("Discard unsaved patrol patch changes?"))return false;
      closePatrolEditor();
    }
    if(removing||lockBusy||busy){message("meal-status","Wait for the current meal plan action to finish.");return false}
    if(editor&&dirty&&!window.confirm("Discard unsaved changes to this meal plan?"))return false;
    returnToEvents=false;
    delete $("meal-planning-panel").dataset.eventReturn;
    ++loadSeq;closeCreate();void releaseLock();
    editor=null;dirty=false;$("meal-tab-content").replaceChildren();$("meal-editor").hidden=true;return true;
  }
  window.addEventListener("beforeunload",e=>{if(dirty&&editor){e.preventDefault();e.returnValue=""}});
  async function checked(query){
    const result=await query;
    if(result.error)throw result.error;
    if(result.count!==undefined&&result.count!==null&&Array.isArray(result.data)&&result.count!==result.data.length)throw Error("Record limit reached");
    return result.data;
  }
  async function directory(u){
    return Promise.all([
      checked(client.from("patrols").select("id,name,active",{count:"exact"}).eq("unit_id",u).order("name").limit(500)),
      checked(client.from("members").select("id,display_name,active",{count:"exact"}).eq("unit_id",u).eq("member_type","youth").order("display_name").limit(500)),
      checked(client.from("patrol_members").select("patrol_id,member_id",{count:"exact"}).eq("unit_id",u).limit(500))
    ]);
  }
  const patrolOptions=(activeOnly=true)=>patrols.filter(p=>!activeOnly||p.active).map(p=>[p.id,p.name+(p.active?"":" (Archived)")]);
  function closePatrolEditor(){
    patrolEdit=null;patchEditor?.reset();$("patrol-form").reset();$("patrol-form-title").textContent="Add Patrol";
    $("patrol-form").hidden=true;$("patrol-add").setAttribute("aria-expanded","false");
  }
  function editPatrol(p=null){
    if(patrolBusy||!patrolReady)return;
    if(patchEditor?.hasDraft()&&!window.confirm("Discard unsaved patrol patch changes?"))return;
    patrolEdit=p?.id||null;$("patrol-name").value=p?.name||"";$("patrol-active").checked=p?.active??true;
    $("patrol-form-title").textContent=p?"Edit Patrol":"Add Patrol";
    $("patrol-form").hidden=false;$("patrol-add").setAttribute("aria-expanded","true");$("patrol-name").focus();patchEditor?.setEnabled(true);void patchEditor?.open(p);
  }
  function renderPatrol(){
    const box=$("patrol-directory"),archived=$("patrol-archive-list"),roster=$("patrol-roster");box.replaceChildren();archived.replaceChildren();roster.replaceChildren();$("patrol-archived").hidden=true;
    const enabled=!!getUnit()&&patrolReady&&!patrolBusy;
    $("patrol-save").disabled=!enabled||!!patchEditor?.isPending();patchEditor?.setEnabled(enabled);$("patrol-add").disabled=!enabled;$("patrol-refresh").disabled=patrolBusy;$("patrol-cancel").disabled=patrolBusy;$("patrol-name").disabled=!enabled;$("patrol-active").disabled=!enabled;
    if(!patrolReady)return;
    if(!patrols.some(p=>p.active))box.append(node("p","small","No active patrols. Select Add Patrol to begin."));
    for(const p of patrols){
      const row=node("div","patrol-row patrol-name-row");
      const count=scouts.filter(s=>s.active&&assignments.some(a=>a.member_id===s.id&&a.patrol_id===p.id)).length;
      const detail=node("div","patrol-row-name");detail.append(node("strong","",p.name),node("span","small",count+" Scout"+(count===1?"":"s")));
      const actions=node("div","patrol-row-actions");
      const edit=btn("Edit",()=>editPatrol(p));edit.disabled=!enabled;edit.setAttribute("aria-label","Edit "+p.name);
      const archive=btn(p.active?"Remove":"Restore",()=>{if(patchEditor?.hasDraft()&&!window.confirm("Discard unsaved patrol patch changes?"))return;if(window.confirm((p.active?"Remove ":"Restore ")+p.name+"? Historical meal plans and Scout assignments are retained."))void savePatrol(p.id,p.name,!p.active)},p.active?"danger":"secondary");
      archive.disabled=!enabled;archive.setAttribute("aria-label",(p.active?"Remove ":"Restore ")+p.name);
      actions.append(edit,archive);row.append(detail,actions);
      (p.active?box:archived).append(row);
    }
    $("patrol-archived").hidden=!patrols.some(p=>!p.active);
    for(const s of scouts.filter(s=>s.active)){
      const row=node("div","patrol-row patrol-assignment-row"),label=node("label","",s.display_name),select=node("select");
      const current=assignments.find(a=>a.member_id===s.id)?.patrol_id||"";
      select.id="patrol-assign-"+s.id;label.htmlFor=select.id;
      const opts=patrolOptions(),old=patrols.find(p=>p.id===current&&!p.active);
      if(old)opts.push([old.id,old.name+" (Archived)"]);
      selectOptions(select,opts,current,"Unassigned");select.disabled=!enabled;
      const save=btn("Save",()=>void assignScout(s.id,select.value||null));save.disabled=!enabled||!!old;
      select.addEventListener("change",()=>save.disabled=!enabled||select.value===current);
      save.disabled=true;
      row.append(label,select,save);roster.append(row);
    }
    if(!scouts.some(s=>s.active))roster.append(node("p","small","Add approved Scout members in Accounts & Members first."));
  }
  async function loadPatrol(){
    const u=getUnit(),g=getGeneration(),seq=++patrolSeq;if(!u)return;
    patrolReady=false;renderPatrol();message("patrol-status","Loading patrols and Scout assignments…");
    try{
      const data=await directory(u);if(!valid(u,g)||seq!==patrolSeq)return;
      [patrols,scouts,assignments]=data;patrolReady=true;renderPatrol();message("patrol-status","");
    }catch{if(valid(u,g)&&seq===patrolSeq)message("patrol-status","Unable to load patrol management. Verify the database migration and permissions.",true)}
  }
  async function savePatrol(id,name,active,patchChange=null){
    const u=getUnit(),g=getGeneration();if(!u||patrolBusy||!patrolReady)return;
    patrolBusy=true;renderPatrol();message("patrol-status","Saving patrol…");
    try{
      const args={p_unit_id:u,p_patrol_id:id,p_name:name,p_active:active};
      if(patchChange){const c=patchChange.crop||{shape:"circle",x:0.5,y:0.5,scale:1};await checked(client.rpc("save_toolbox_patrol_with_patch_crop",{...args,p_patch_data:patchChange.data,p_crop_shape:c.shape,p_crop_x:c.x,p_crop_y:c.y,p_crop_scale:c.scale}));}
      else await checked(client.rpc("save_toolbox_patrol",args));
      if(!valid(u,g))return;
      closePatrolEditor();
      onPatrolChanged();await loadPatrol();if(valid(u,g)&&patrolReady)message("patrol-status","Patrol saved.");
    }catch{if(valid(u,g))message("patrol-status",patchChange?"Unable to save the patrol and patch. Check for duplicate names, administrator access and database availability.":"Unable to save patrol. Check for duplicate names and administrator access.",true)}
    finally{if(valid(u,g)){patrolBusy=false;renderPatrol()}}
  }
  async function assignScout(memberId,patrolId){
    const u=getUnit(),g=getGeneration();if(!u||patrolBusy||!patrolReady)return;
    patrolBusy=true;renderPatrol();message("patrol-status","Saving assignment…");
    try{
      await checked(client.rpc("assign_toolbox_patrol",{p_unit_id:u,p_member_id:memberId,p_patrol_id:patrolId}));
      if(!valid(u,g))return;
      onPatrolChanged();await loadPatrol();if(valid(u,g)&&patrolReady)message("patrol-status","Scout assignment saved.");
    }catch{if(valid(u,g))message("patrol-status","Unable to save assignment. Select an active Scout and patrol.",true)}
    finally{if(valid(u,g)){patrolBusy=false;renderPatrol()}}
  }
  function memberControl(member,ticket){
    const box=node("div","manage-inline-form"),u=getUnit();
    if(!u||member.member_type!=="youth"||!member.active)return box;
    const field=node("div","field"),label=node("label","","Patrol"),select=node("select");select.id="member-patrol-"+member.id;label.htmlFor=select.id;
    let current="";
    const save=btn("Save patrol",async()=>{
      if(!valid(u,ticket)||!box.isConnected||select.value===current)return;
      save.disabled=true;select.disabled=true;
      try{
        await checked(client.rpc("assign_toolbox_patrol",{p_unit_id:u,p_member_id:member.id,p_patrol_id:select.value||null}));
        if(valid(u,ticket)){onPatrolChanged();if(box.isConnected){current=select.value;message("lifecycle-message","Patrol assignment saved.")}}
      }catch{if(valid(u,ticket)&&box.isConnected)message("lifecycle-message","Unable to save patrol assignment.",true)}
      finally{if(valid(u,ticket)&&box.isConnected){select.disabled=false;save.disabled=select.value===current}}
    });
    select.disabled=true;save.disabled=true;field.append(label,select);box.append(field,save);
    select.addEventListener("change",()=>save.disabled=select.value===current);
    void directory(u).then(([ps,,as])=>{
      if(!valid(u,ticket)||!box.isConnected)return;
      current=as.find(x=>x.member_id===member.id)?.patrol_id||"";
      selectOptions(select,ps.filter(p=>p.active||p.id===current).map(p=>[p.id,p.name+(p.active?"":" (Archived)")]),current,"Unassigned");
      select.disabled=false;save.disabled=true;
    }).catch(()=>{if(valid(u,ticket)&&box.isConnected)selectOptions(select,[],"","Patrols unavailable")});
    return box;
  }
  $("patrol-add").addEventListener("click",()=>editPatrol());
  $("patrol-cancel").addEventListener("click",()=>{if(!patrolBusy){closePatrolEditor();$("patrol-add").focus();}});
  $("patrol-refresh").addEventListener("click",()=>{if(patchEditor?.hasDraft()&&!window.confirm("Discard unsaved patrol patch changes?"))return;closePatrolEditor();void loadPatrol();});
  $("patrol-form").addEventListener("submit",e=>{e.preventDefault();if(patchEditor?.isPending())return;void savePatrol(patrolEdit,$("patrol-name").value.trim(),$("patrol-active").checked,patchEditor?.change())});
  function applyMealAccess(access){
    if(!access||!Array.isArray(access.patrols)||!Array.isArray(access.roster))throw Error("Invalid meal access response");
    onPatrolAccess(access.patrols);
    mealPatrols=access.patrols.filter(p=>p.id===selectedPatrolId);mealRoster=access.roster.filter(r=>r.patrol_id===selectedPatrolId);
  }
  function renderList(){
    const filter=$("meal-patrol-filter"),previous=filter.value;
    const opts=mealPatrols.map(p=>[p.id,p.name+(p.active?"":" (Removed)")+(p.can_edit?"":" (Read only)")]);
    selectOptions(filter,opts,mealPatrols.length===1?mealPatrols[0].id:previous,"All Patrols");
    $("meal-patrol-filter-field").hidden=true;
    const writable=editablePatrols(),summary=$("meal-access-summary");
    summary.textContent=!mealReady?"":mealPatrols.length===0?"No patrols are assigned to your account.":mealPatrols.length===1?mealPatrols[0].name+(mealPatrols[0].can_edit?"":" — Read only"):writable.length===0?"All accessible patrols — Read only":"Patrols available to your account";
    const box=$("meal-plan-list");box.replaceChildren();
    const rows=plans.filter(p=>mealPatrols.some(q=>q.id===p.patrol_id)&&(!filter.value||p.patrol_id===filter.value));
    $("meal-new").hidden=!mealReady||!writable.length;
    $("meal-new").disabled=removing||!mealReady||!writable.length||unavailable();
    $("meal-new-lock-target").hidden=$("meal-new").hidden;
    const hint=lockedElsewhere()?lockLabel():!lockInfo?"Edit availability not yet confirmed":"";
    $("meal-new-lock-target").title=hint;$("meal-new-lock-target").tabIndex=hint?0:-1;
    $("meal-new-lock-target").classList.toggle("meal-locked",!!hint);
    $("meal-lock-status").textContent=mealReady?lockMessage():"";
    $("meal-reload").disabled=removing||lockBusy;
    if(!rows.length)box.append(node("p","small",!mealReady?"Saved plans are not loaded.":mealPatrols.length===0?"Contact an administrator if you should have patrol access.":writable.length?"No saved meal plans. Select New Meal Plan to get started.":"No saved meal plans."));
    if(rows.length){
      const header=node("div","meal-list-head");
      for(const label of ["Event","Patrol","Date","Status",""])header.append(node("span","",label));
      box.append(header);
    }
    for(const p of rows){
      const row=node("div","meal-plan-row");
      const title=node("div","meal-list-title");title.append(node("strong","",p.event_title),node("span","meal-list-attending","Attending: "+attendingLabel(p.attending)));
      const patrol=node("span","meal-list-patrol",p.patrol_name),date=node("span","meal-list-date",when(p));
      const state=node("span","meal-list-state",(new Date(p.event_end).getTime()<Date.now()?"Previous":"Upcoming")+(lockedElsewhere()?" · Locked":canEditPatrol(p.patrol_id)?"":" · Read only"));
      const openButton=btn(lockedElsewhere()||!canEditPatrol(p.patrol_id)?"View":"Open",()=>void openSaved(p.id));openButton.setAttribute("aria-label","Open "+p.event_title+" — "+p.patrol_name);
      const actions=node("div","meal-list-actions");openButton.disabled=removing||lockBusy;actions.append(openButton);
      if(canEditPatrol(p.patrol_id)){const remove=btn("",()=>void removePlan(p),"danger meal-remove-icon");remove.append(icon("trash"));remove.title="Remove meal plan";remove.setAttribute("aria-label","Remove "+p.event_title+" — "+p.patrol_name);remove.disabled=removing||unavailable();if(lockedElsewhere())remove.title=lockLabel();actions.append(remove)}
      row.append(title,patrol,date,state,actions);box.append(row);
    }
  }
  async function removePlan(p){
    const u=getMealUnit(),g=getGeneration(),patrol=selectedPatrolId;
    if(!u||removing||busy||editor||!mealReady||unavailable()||p.patrol_id!==patrol||!canEditPatrol(p.patrol_id)||!plans.some(x=>x.id===p.id&&x.version===p.version))return;
    if(!window.confirm("Permanently remove the plan for "+p.event_title+" — "+p.patrol_name+"? This removes its menu, duty roster and shopping list. This cannot be undone."))return;
    const seq=++loadSeq;removing=true;renderList();message("meal-status","Removing patrol plan…");
    const valid=()=>validMeal(u,g)&&seq===loadSeq&&selectedPatrolId===patrol&&!$("meal-planning-panel").hidden;
    try{
      if(!await acquireLock(u,patrol,g,seq)){if(valid())message("meal-status",lockLabel()||"Unable to obtain the edit lock.",true);return}
      const result=await checked(client.rpc("remove_toolbox_locked_meal_plan",{p_unit_id:u,p_plan_id:p.id,p_patrol_id:patrol,p_expected_version:p.version,p_token:lease.token}));
      if(!valid())return;
      if(result!==true)throw Error("Removal not confirmed");
      lease=null;lockInfo={locked:false,mine:false};
      plans=plans.filter(x=>x.id!==p.id);removing=false;renderList();message("meal-status","Patrol plan removed.");
    }catch(e){
      if(!valid())return;
      await releaseLock();removing=false;
      const reason=e?.message==="Meal plan changed; reload before removing"?"This plan has changed. Review the updated plan before removing it.":e?.message==="Meal plan edit access required"?"Your patrol edit access has changed.":e?.message==="Meal plan unavailable"?"This plan is no longer available.":e?.message==="Meal plan edit lock required or expired"?"The editing lock expired. Refresh and try again.":"Removal could not be confirmed. Refresh the list before retrying.";
      await open(patrol);
      if(validMeal(u,g)&&selectedPatrolId===patrol&&!$("meal-planning-panel").hidden&&mealReady)message("meal-status",reason,true);
    }finally{if(valid()){removing=false;renderList()}}
  }
  async function open(patrolId=selectedPatrolId,planId=null,fromEvent=undefined){
    if(removing||lockBusy)return;
    if(fromEvent!==undefined) returnToEvents=fromEvent===true;
    else if(patrolId!==selectedPatrolId) returnToEvents=false;
    $("meal-back").textContent=returnToEvents?"← Back to Upcoming Events":"← Saved Meal Plans";
    $("meal-planning-panel").dataset.eventReturn=String(returnToEvents);
    if(editor&&!$("meal-editor").hidden&&patrolId===selectedPatrolId)return;
    if(lease)await releaseLock();lockInfo=null;
    selectedPatrolId=patrolId;
    $("meal-editor").hidden=true;$("meal-list-view").hidden=false;closeCreate();
    const u=getMealUnit(),g=getGeneration(),seq=++loadSeq;
    $("meal-preview-note").hidden=false;
    if(!u||!selectedPatrolId){$("meal-list-view").hidden=true;message("meal-status","Choose an authorized patrol.");return}
    mealReady=false;mealPatrols=[];mealRoster=[];plans=[];events=[];renderList();message("meal-status","Loading your patrol meal plans…");
    try{
      const access=await checked(client.rpc("get_toolbox_meal_access",{p_unit_id:u}));
      if(!validMeal(u,g)||seq!==loadSeq||$("meal-planning-panel").hidden)return;
      applyMealAccess(access);
      if(!mealPatrols.length){mealReady=true;renderList();message("meal-status","You no longer have access to this patrol. Select another available patrol.",true);return}
      const [records,snapshot,lock,google,scoutbook,visibility]=await Promise.all([
        checked(client.from("toolbox_meal_plans").select("id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,updated_at,version,attending:plan->attending",{count:"exact"}).eq("unit_id",u).eq("patrol_id",selectedPatrolId).order("event_start",{ascending:false}).limit(500)),
        editablePatrols().length?checked(client.from("toolbox_band_events").select("events").eq("unit_id",u).maybeSingle()):Promise.resolve(null),
        lockRPC(u,selectedPatrolId,statusToken,"status").catch(()=>null),
        editablePatrols().length?window.BasecampEventSources.readGoogle(client,u):Promise.resolve(null),
        editablePatrols().length?window.BasecampEventSources.readScoutbook(client,u):Promise.resolve(null),
        editablePatrols().length?window.BasecampEventSources.readVisibility(client,u):Promise.resolve(null)
      ]);
      if(!validMeal(u,g)||seq!==loadSeq||$("meal-planning-panel").hidden)return;
      plans=records;
      if(lock)acceptLock(lock,statusToken,u,selectedPatrolId);
      const seen=new Set();
      events=window.BasecampEventSources.merge(snapshot?.events,google?.events,scoutbook?.events,visibility).filter(e=>e&&typeof e.title==="string"&&!isMealPlanningMeeting(e.title)&&Number.isFinite(Date.parse(e.starts_at))&&Number.isFinite(Date.parse(e.ends_at))&&Math.max(Date.parse(e.starts_at),Date.parse(e.ends_at))>=Date.now()).sort((a,b)=>a.starts_at.localeCompare(b.starts_at)).filter(e=>{const key=eventKey(e);if(seen.has(key))return false;seen.add(key);return true});
      mealReady=true;renderList();message("meal-status",!lockInfo?"Edit availability could not be confirmed. Plans can be viewed; refresh to edit.":editablePatrols().length&&!visibility?"Calendar visibility unavailable. Existing plans remain accessible.":"",!lockInfo||!!editablePatrols().length&&!visibility);
      // A linked event opens only a saved, currently authorized plan.
      if(planId){if(records.some(p=>p.id===planId&&p.patrol_id===patrolId))await openSaved(planId);else message("meal-status","This saved meal plan is no longer available.",true);}
    }catch{if(validMeal(u,g)&&seq===loadSeq&&!$("meal-planning-panel").hidden){mealReady=false;mealPatrols=[];mealRoster=[];plans=[];events=[];renderList();message("meal-status","Meal plans could not be loaded. Confirm migration 025 is installed and your account has access.",true)}}
  }
  $("meal-patrol-filter").addEventListener("change",renderList);
  $("meal-reload").addEventListener("click",()=>void open());
  $("meal-new").addEventListener("click",async()=>{
    const u=getMealUnit(),g=getGeneration(),chosen=selectedPatrolId,seq=++loadSeq;
    if(removing||!mealReady||!u||unavailable())return;
    const writable=editablePatrols();if(!writable.length)return;
    lockBusy=true;renderList();
    try{
      if(!await acquireLock(u,chosen,g,seq)){message("meal-status",lockLabel()||"Unable to obtain the edit lock.",true);return}
      selectOptions($("meal-new-patrol"),writable.map(p=>[p.id,p.name]),chosen,"Choose patrol");
      $("meal-new-patrol-field").hidden=true;
      $("meal-new-patrol-name").hidden=false;
      $("meal-new-patrol-name").textContent=writable[0].name;
      selectOptions($("meal-new-event"),events.map(e=>[eventKey(e),e.title+" — "+when(e)+(window.BasecampEventSources.label(e)?" · "+window.BasecampEventSources.label(e):"")]),"","Choose upcoming event");
      previewEvent();
      const dialog=$("meal-create-dialog");if(!dialog.open)dialog.showModal();
    }catch{if(validMeal(u,g)&&seq===loadSeq){await releaseLock();message("meal-status","Unable to reserve editing. Refresh and try again.",true)}}
    finally{if(validMeal(u,g)&&seq===loadSeq){lockBusy=false;renderList()}}
  });
  function previewEvent(){
    const preview=$("meal-event-preview"),start=$("meal-start");
    const p=editablePatrols().find(p=>p.id===$("meal-new-patrol").value),event=events.find(e=>eventKey(e)===$("meal-new-event").value);
    preview.replaceChildren();preview.hidden=true;start.disabled=true;start.textContent="Create Meal Plan";
    message("meal-create-status",events.length?"":"No upcoming non-meeting events are available. Ask an administrator to sync BAND.",!events.length);
    if(!ownsLease(selectedPatrolId)){message("meal-create-status",lockLabel()||"An active editing lock is required. Cancel and reopen.",true);return}
    if(!p||!event)return;
    const existing=plans.find(x=>x.patrol_id===p.id&&x.event_key===eventKey(event));
    if(existing){
      preview.append(node("strong","","Saved plan already exists"),node("p","small","Open the existing menu and duty roster without replacing any information."));
      preview.hidden=false;start.textContent="Open Existing Plan";start.disabled=false;return;
    }
    try{
      const t=schedule.build(event);
      preview.append(node("strong","",schedule.describe(event)));
      const summary=t.mode==="auto"?t.meals.length+" meals • "+t.days.length+" daily duty days":t.dayCount+" event day"+(t.dayCount===1?"":"s")+" • Custom menu";
      preview.append(node("p","small",summary));
      if(t.mode==="auto"){
        const list=node("ul","meal-event-preview-days");
        for(const day of t.days){
          const kinds=t.meals.filter(m=>m.day===day).map(m=>m.kind);
          list.append(node("li","",day+": "+(kinds.length?kinds.join(", "):"Daily duties only")));
        }
        preview.append(list);
      }else start.textContent="Create Custom Plan";
      preview.append(node("p","small",t.reason));preview.hidden=false;start.disabled=false;
    }catch{message("meal-create-status","The selected event has invalid dates. Refresh the BAND calendar and select the event again.",true);}
  }
  $("meal-new-event").addEventListener("change",previewEvent);
  $("meal-new-patrol").addEventListener("change",previewEvent);
  async function cancelCreate(){
    if(lockBusy)return;closeCreate();await releaseLock();renderList();void pollLock();
  }
  $("meal-cancel-create").addEventListener("click",()=>void cancelCreate());
  $("meal-create-dialog").addEventListener("cancel",e=>{e.preventDefault();void cancelCreate()});
  $("meal-create").addEventListener("submit",e=>{
    e.preventDefault();if(removing||lockBusy||!getMealUnit()||!mealReady||!ownsLease(selectedPatrolId))return;
    const p=editablePatrols().find(p=>p.id===$("meal-new-patrol").value),event=events.find(e=>eventKey(e)===$("meal-new-event").value);
    if(!p||!event)return;
    const existing=plans.find(x=>x.patrol_id===p.id&&x.event_key===eventKey(event));
    if(existing){closeCreate();void openSaved(existing.id);return}
    let plan;
    try{plan=defaultPlan(event);}catch{message("meal-create-status","The selected event dates could not be used.",true);return;}
    ++loadSeq;editor={id:null,patrol_id:p.id,patrol_name:p.name,event_key:eventKey(event),event_title:event.title,event_start:event.starts_at,event_end:event.ends_at,version:0,plan,duty_names:{}};
    dirty=true;showEditor();
  });
  async function openSaved(id){
    if(removing||lockBusy)return;
    const u=getMealUnit(),g=getGeneration(),patrol=selectedPatrolId,seq=++loadSeq;if(!u||!mealReady)return;
    lockBusy=true;renderList();message("meal-status","Loading meal plan…");
    try{
      // Acquire before reading the editable version, so it cannot become stale while another user saves.
      if(canEditPatrol(patrol)&&(!lockedElsewhere()||ownsLease(patrol))){
        try{await acquireLock(u,patrol,g,seq)}catch{lockInfo=null}
      }
      if(!validMeal(u,g)||seq!==loadSeq||$("meal-planning-panel").hidden)return;
      const [access,data]=await Promise.all([
        checked(client.rpc("get_toolbox_meal_access",{p_unit_id:u})),
        checked(client.from("toolbox_meal_plans").select("id,patrol_id,patrol_name,event_key,event_title,event_start,event_end,version,plan,duty_names").eq("unit_id",u).eq("patrol_id",selectedPatrolId).eq("id",id).single())
      ]);
      if(!validMeal(u,g)||seq!==loadSeq||$("meal-planning-panel").hidden)return;
      applyMealAccess(access);
      if(!mealPatrols.some(p=>p.id===data.patrol_id)){await releaseLock();lockBusy=false;void open();return}
      if(!canEditPatrol(data.patrol_id)&&lease)await releaseLock();
      editor=copy(data);dirty=false;showEditor();
    }catch{if(validMeal(u,g)&&seq===loadSeq&&!$("meal-planning-panel").hidden){await releaseLock();mealReady=false;mealPatrols=[];mealRoster=[];plans=[];events=[];renderList();message("meal-status","Unable to load this meal plan. Refresh to check current patrol access.",true)}}
    finally{if(validMeal(u,g)&&seq===loadSeq){lockBusy=false;if(editor)syncEditor();else renderList()}}
  }
  function showEditor(){
    prepareDailyPlan();
    if(canEditCurrent())ensureShoppingRow(editor.plan.shopping);
    tab="menu";$("meal-list-view").hidden=true;closeCreate();$("meal-editor").hidden=false;
    $("meal-event-title").textContent=editor.event_title;
    $("meal-event-detail").textContent=editor.patrol_name+" • "+when(editor);
    setAttendingField();
    message("meal-status","");renderTab();syncEditor();
  }
  function setAttendingField(){
    $("meal-attending").value=Number.isInteger(editor?.plan?.attending)?String(editor.plan.attending):"";
  }
  function readAttending(){
    const input=$("meal-attending");
    return parseAttending(input.value,input.validity.badInput);
  }
  $("meal-attending").addEventListener("input",()=>{if(editor&&!busy&&canEditCurrent())changed()});
  function syncEditor(){
    const editable=canEditCurrent();
    $("meal-attending-field").hidden=!editable;
    $("meal-attending").disabled=busy||!editable;
    $("meal-attending-readonly").hidden=editable;
    $("meal-attending-readonly").textContent="Attending: "+attendingLabel(editor?.plan?.attending);
    $("meal-attending-note").hidden=!editable;
    $("meal-save").hidden=!editable;$("meal-save").disabled=busy||!editable||!getMealUnit();$("meal-back").disabled=busy||lockBusy;
    $("meal-save").textContent=dirty?"Save & Finish":"Finish Editing";
    $("meal-section-title").textContent=({menu:"Menu",roster:"Duty Roster",shopping:"Shopping List"})[tab];
    const showShoppers=!!editor&&tab==="shopping";
    $("meal-toolbar-shoppers").hidden=!showShoppers;
    $("meal-toolbar-shopper-names").textContent=showShoppers?shoppingShopperNames().join(" & "):"";
    for(const section of ["menu","roster","shopping"]){const button=$("meal-print-"+section);button.hidden=tab!==section;button.disabled=busy||!editor;}
    $("meal-editor-state").textContent=!editable?(dirty?"Lock lost · unsaved draft":lockedElsewhere()?lockLabel()+" · Read only":"Read only"):dirty?"Editing · unsaved changes":"You hold the edit lock";
  }
  function changed(){if(!canEditCurrent())return;dirty=true;syncEditor()}
  function field(text,value,fn,{multiline=false,max=100,placeholder=""}={}){
    const label=node("label","meal-field"),control=node(multiline?"textarea":"input");label.append(node("span","",text));
    if(multiline)control.rows=3;else control.type="text";control.maxLength=max;control.placeholder=placeholder;control.value=value||"";
    control.addEventListener("input",()=>{fn(control.value);changed()});label.append(control);return label;
  }
  function renderMenu(box){
    for(const [i,m] of editor.plan.meals.entries()){
      const row=node("div","meal-card meal-menu-row"),heading=node("div","meal-card-heading");
      heading.append(field("Day",m.day,v=>m.day=v,{max:40}),field("Meal",m.kind,v=>m.kind=v,{max:40}));
      const remove=btn("",()=>{if(editor.plan.meals.length<=1)return;if(!window.confirm("Remove this meal and its duty assignments?"))return;editor.plan.meals.splice(i,1);changed();renderTab()},"danger meal-remove-icon");
      remove.append(icon("trash"));remove.title="Remove meal";remove.setAttribute("aria-label","Remove "+(m.day+" "+m.kind).trim());
      remove.disabled=editor.plan.meals.length<=1;row.append(heading,field("Menu",m.menu,v=>m.menu=v,{multiline:true,max:3000,placeholder:"Enter food and drinks for this meal"}),remove);box.append(row);
    }
    const add=btn("+ Add Day / Meal",()=>{if(editor.plan.meals.length>=40)return;editor.plan.meals.push(meal("","Breakfast"));changed();renderTab()});add.disabled=editor.plan.meals.length>=40;box.append(add);
  }
  function scoutChoices(current){
    const active=mealRoster.filter(s=>s.patrol_id===editor.patrol_id).map(s=>({id:s.member_id,display_name:s.display_name}));
    const options=active.map(s=>[s.id,s.id===current&&editor.duty_names?.[s.id]?editor.duty_names[s.id]:s.display_name]);
    if(current&&!active.some(s=>s.id===current))options.push([current,(editor.duty_names?.[current]||"Former patrol member")+" (Historical)"]);
    return options;
  }
  function scoutSelect(current,fn,caption){
    const select=node("select","duty-select");select.setAttribute("aria-label",caption);
    selectOptions(select,scoutChoices(current),current||"","Unassigned");
    select.addEventListener("change",()=>{fn(select.value||null);changed()});return select;
  }
  function dutyLabel(name,description){
    const wrap=node("div","duty-label"),b=btn(name,()=>{tip.hidden=!tip.hidden;b.setAttribute("aria-expanded",String(!tip.hidden))},"duty-name");
    const tip=node("span","duty-description",description);tip.hidden=true;
    b.title=description;b.setAttribute("aria-expanded","false");wrap.append(b,tip);return wrap;
  }
  // Convert older plans in memory. The original database row is untouched until Save.
  function prepareDailyPlan(){
    editor.dailyConflicts=[];
    const plan=editor.plan;
    if(!Array.isArray(plan.daily_duties)){
      plan.daily_duties=[];
      const groups=new Map();
      for(const meal of plan.meals){
        const day=meal.day.trim();if(!day)continue;
        const k=dayKey(day);
        if(!groups.has(k))groups.set(k,{day,values:{}});
        const group=groups.get(k);
        for(const [key] of dailyDuties){
          const id=meal.duties[key];
          if(id){(group.values[key]??=new Set()).add(id);delete meal.duties[key]}
        }
      }
      for(const group of groups.values()){
        const row={day:group.day,duties:{}};
        for(const [key,values] of Object.entries(group.values)){
          const ids=[...values];
          if(ids.length===1)row.duties[key]=ids[0];
          else if(ids.length>1)editor.dailyConflicts.push({day:dayKey(group.day),key,ids});
        }
        plan.daily_duties.push(row);
      }
    }
    dailyRows();
  }
  function dailyRows(){
    const list=editor.plan.daily_duties;
    const map=new Map(list.map(r=>[dayKey(r.day),r]));
    const ordered=[],seen=new Set();
    for(const meal of editor.plan.meals){
      const day=meal.day.trim(),key=dayKey(day);
      if(!key||seen.has(key))continue;
      seen.add(key);
      if(!map.has(key)){const row={day,duties:{}};map.set(key,row);list.push(row)}
      ordered.push(map.get(key));
    }
    for(const row of list){const key=dayKey(row.day);if(!seen.has(key)){seen.add(key);ordered.push(row)}}
    if(ordered.every(row=>schedule.dayOrdinal(row.day)!==null))ordered.sort((a,b)=>schedule.dayOrdinal(a.day)-schedule.dayOrdinal(b.day));
    editor.plan.daily_duties=ordered;
    return ordered;
  }
  function dailyConflict(day,key){return (editor.dailyConflicts||[]).find(c=>c.day===dayKey(day)&&c.key===key)}
  function dailyDisplay(row,key){
    const conflict=dailyConflict(row.day,key);
    return conflict?"Previous assignments: "+conflict.ids.map(id=>dutyDisplayName(id)||"Former patrol member").join(" / "):dutyDisplayName(row.duties[key]);
  }
  function dailySelect(row,key,name){
    const conflict=dailyConflict(row.day,key);
    if(!conflict)return scoutSelect(row.duties[key],v=>{if(v)row.duties[key]=v;else delete row.duties[key]},name+", "+row.day);
    const select=node("select","duty-select");select.setAttribute("aria-label",name+", "+row.day+" — resolve previous assignments");
    const opts=scoutChoices(null);
    for(const id of conflict.ids)if(!opts.some(o=>o[0]===id))opts.push([id,(editor.duty_names?.[id]||"Former patrol member")+" (Historical)"]);
    selectOptions(select,opts,"","Unassigned");
    const prompt=node("option","","Choose daily assignment");prompt.value="__conflict__";prompt.disabled=true;select.prepend(prompt);select.value=prompt.value;
    select.addEventListener("change",()=>{
      if(select.value==="__conflict__")return;
      if(select.value)row.duties[key]=select.value;else delete row.duties[key];
      editor.dailyConflicts=editor.dailyConflicts.filter(c=>c!==conflict);changed();renderTab();
    });
    const wrap=node("div","daily-conflict");wrap.append(select,node("p","small",dailyDisplay(row,key)));return wrap;
  }
  function dutyGroupSpace(body,columns){
    const spacer=node("tr","meal-duty-spacer");spacer.setAttribute("aria-hidden","true");
    const cell=node("td");cell.colSpan=columns;spacer.append(cell);body.append(spacer);
  }
  function renderDutyTable(box,editable,daily){
    const section=node("section","meal-duty-section");
    section.append(node("h3","",daily?"Daily Duties":"Meal Duties"));
    if(daily) section.append(node("p","small","One assignment per day, regardless of the number of meals."));
    const columns=daily?dailyRows():editor.plan.meals,defs=daily?dailyDuties:mealDuties;
    const scroll=node("div","meal-table-scroll"),table=node("table","meal-duty-table"+(daily?" meal-daily-table":"")),head=node("thead"),header=node("tr");
    header.append(node("th","","Duty"));
    for(const col of columns){
      const th=node("th","",daily?col.day:(col.day||"Day")+" "+(col.kind||"Meal"));th.scope="col";
      if(daily&&editable&&!editor.plan.meals.some(m=>dayKey(m.day)===dayKey(col.day))){
        const remove=btn("Remove day",()=>{
          if(!window.confirm("Remove "+col.day+" and its daily duty assignments?"))return;
          editor.plan.daily_duties=editor.plan.daily_duties.filter(r=>r!==col);
          editor.dailyConflicts=editor.dailyConflicts.filter(c=>c.day!==dayKey(col.day));changed();renderTab();
        });
        remove.classList.add("daily-remove-day");th.append(remove);
      }
      header.append(th);
    }
    head.append(header);table.append(head);const body=node("tbody");
    for(const [key,name,desc] of defs){
      const tr=node("tr"),th=node("th");th.scope="row";th.append(dutyLabel(name,desc));tr.append(th);
      for(const col of columns){
        const td=node("td");
        if(editable){
          td.append(daily?dailySelect(col,key,name):scoutSelect(col.duties[key],v=>{if(v)col.duties[key]=v;else delete col.duties[key]},name+", "+col.day+" "+col.kind));
        }else td.textContent=(daily?dailyDisplay(col,key):dutyDisplayName(col.duties[key]))||"—";
        tr.append(td);
      }
      body.append(tr);
      if(!daily&&(key==="assistant-cook"||key==="assistant-cleanup"))dutyGroupSpace(body,columns.length+1);
    }
    table.append(body);scroll.append(table);section.append(scroll);
    if(daily&&editable){
      const line=node("div","daily-add-day"),input=node("input");input.type="text";input.maxLength=40;input.placeholder="Additional day";input.setAttribute("aria-label","Additional daily duty day");
      const add=btn("+ Add Day",()=>{
        const day=input.value.trim();
        if(!day){input.focus();return}
        if(dailyRows().some(r=>dayKey(r.day)===dayKey(day))){message("meal-status","That day is already listed.",true);return}
        if(dailyRows().length>=40){message("meal-status","Daily duty limit reached.",true);return}
        editor.plan.daily_duties.push({day,duties:{}});changed();message("meal-status","");renderTab();
      });
      line.append(input,add);section.append(line);
    }
    if(daily&&(editor.dailyConflicts||[]).length)section.append(node("p","small","Older meal-by-meal assignments differed. Review these before saving a single daily assignment."));
    box.append(section);
  }
  function renderRoster(box){
    const label=node("label","meal-check"),check=node("input");check.type="checkbox";check.checked=editor.plan.roster_required;
    check.addEventListener("change",()=>{editor.plan.roster_required=check.checked;changed();renderTab()});label.append(check,node("span","","Duty roster required for this event"));box.append(label);
    if(!check.checked){box.append(node("p","small","Duty roster not required. Existing assignments are retained if you enable it again."));return}
    renderDutyTable(box,true,false);
    renderDutyTable(box,true,true);
    const shoppers=node("div","meal-card meal-shoppers");shoppers.append(dutyLabel("Shoppers",shopperDescription));
    for(let i=0;i<2;i++)shoppers.append(scoutSelect(editor.plan.shoppers[i],v=>editor.plan.shoppers[i]=v,"Shopper "+(i+1)));
    shoppers.append(node("p","small","Two Scouts per event, not per meal."));box.append(shoppers);
  }
  // Read the two existing Duty Roster assignments; no independent shopping-list values.
  function shoppingShopperNames(){
    return [0,1].map(i=>{
      const id=editor.plan.shoppers?.[i];
      return id?(dutyDisplayName(id)||"Name unavailable"):"Unassigned";
    });
  }
  function shoppingShopperSummary(){
    const row=node("div","shopping-print-shoppers");
    const names=shoppingShopperNames();
    row.append(node("strong","shopping-shopper-label","Shoppers:"),node("span","shopping-shopper-names",names.join(" & ")));
    return row;
  }
  // Keep the existing stored item/quantity/purchased fields and patrol access checks.
  function renderShopping(box,editable=true){
    const items=editor.plan.shopping;
    const wrap=node("section","shopping-checklist");
    const summary=node("div","shopping-summary");
    const title=node("h3","","Shopping List"),status=node("span","shopping-count");
    status.setAttribute("aria-live","polite");
    const progress=node("progress","shopping-progress");
    progress.setAttribute("aria-label","Shopping progress");
    summary.append(title,status,progress);wrap.append(summary);
    function updateProgress(){
      const named=items.filter(i=>i.item.trim()),bought=named.filter(i=>i.purchased).length;
      const text=named.length?bought+" of "+named.length+" purchased":"No items yet";
      if(status.textContent!==text)status.textContent=text;
      progress.max=Math.max(1,named.length);progress.value=bought;progress.hidden=!named.length;
    }
    updateProgress();
    const table=node("div","shopping-grid"+(editable?" shopping-editable":" shopping-readonly"));
    table.setAttribute("role","table");table.setAttribute("aria-label","Patrol shopping checklist");
    const header=node("div","shopping-grid-row shopping-grid-header");header.setAttribute("role","row");
    for(const [label,cls] of [["Bought","shopping-check-cell"],["Item","shopping-item-cell"],["Quantity","shopping-quantity-cell"],...(editable?[["Actions","shopping-actions-cell"]]:[])]){
      const cell=node("div",cls,label);cell.setAttribute("role","columnheader");header.append(cell);
    }
    table.append(header);
    const body=node("div","shopping-grid-body");body.setAttribute("role","rowgroup");table.append(body);
    const redrawAndFocus=(index,selector)=>{
      renderTab();
      const next=$("meal-tab-content").querySelectorAll(".shopping-item-row")[index];
      next?.querySelector(selector)?.focus();
    };
    function cell(cls,child){const c=node("div",cls);c.setAttribute("role","cell");if(child)c.append(child);return c;}
    for(const [i,item] of items.entries()){
      const row=node("div","shopping-grid-row shopping-item-row");
      row.setAttribute("role","row");row.dataset.purchased=String(item.purchased);
      if(editable){
        const check=node("input","shopping-check");check.type="checkbox";check.checked=item.purchased;
        const itemInput=node("input","shopping-item-input"),quantity=node("input","shopping-quantity-input");
        const labelCheck=()=>check.setAttribute("aria-label","Purchased: "+(item.item.trim()||"item "+(i+1)));
        labelCheck();
        check.addEventListener("change",()=>{
          if(busy||!canEditCurrent())return;
          item.purchased=check.checked;row.dataset.purchased=String(check.checked);changed();updateProgress();
        });
        for(const [control,key,max,placeholder,label] of [[itemInput,"item",160,"Food or supply","Item"],[quantity,"quantity",80,"e.g. 2 lbs","Quantity"]]){
          control.type="text";control.maxLength=max;control.value=item[key];control.placeholder=placeholder;
          control.setAttribute("aria-label",label+" "+(i+1));
          control.addEventListener("input",()=>{
            if(busy||!canEditCurrent())return;
            item[key]=control.value;labelCheck();changed();updateProgress();
          });
        }
        const checkLabel=node("label","shopping-check-target");checkLabel.append(check);
        const actions=node("div","shopping-actions");
        function move(delta){
          if(busy||!canEditCurrent()||i+delta<0||i+delta>=items.length)return;
          [items[i],items[i+delta]]=[items[i+delta],items[i]];changed();redrawAndFocus(i+delta,".shopping-item-input");
        }
        const up=btn("↑",()=>move(-1),"secondary shopping-icon-button"),down=btn("↓",()=>move(1),"secondary shopping-icon-button");
        up.disabled=i===0;down.disabled=i===items.length-1;
        for(const [button,label] of [[up,"Move item up"],[down,"Move item down"]]){button.title=label;button.setAttribute("aria-label",label+" — row "+(i+1));}
        const remove=btn("",()=>{
          if(busy||!canEditCurrent())return;
          items.splice(i,1);ensureShoppingRow(items,1);changed();redrawAndFocus(Math.min(i,items.length-1),".shopping-item-input");
        },"danger shopping-icon-button shopping-remove");
        remove.append(icon("trash"));remove.title="Remove item";remove.setAttribute("aria-label","Remove "+(item.item.trim()||"item "+(i+1)));
        actions.append(up,down,remove);
        row.append(cell("shopping-check-cell",checkLabel),cell("shopping-item-cell",itemInput),cell("shopping-quantity-cell",quantity),cell("shopping-actions-cell",actions));
      }else{
        const mark=node("span","shopping-read-mark",item.purchased?"✓":"□");mark.setAttribute("role","img");mark.setAttribute("aria-label",item.purchased?"Purchased":"Not purchased");
        row.append(cell("shopping-check-cell",mark),cell("shopping-item-cell",node("span","shopping-read-name",item.item)),cell("shopping-quantity-cell",node("span","shopping-read-quantity",item.quantity||"—")));
      }
      body.append(row);
    }
    if(items.length||editable)wrap.append(table);
    else wrap.append(node("p","small shopping-empty","No shopping items entered."));
    if(editable){
      const footer=node("div","shopping-footer");
      const add=btn("+ Add Item",()=>{
        if(busy||!canEditCurrent()||items.length>=200)return;
        items.push(blankShoppingItem());changed();redrawAndFocus(items.length-1,".shopping-item-input");
      },"secondary shopping-add");
      add.disabled=items.length>=200;
      footer.append(add,node("span","shopping-help","One combined list for the event. Check items off as you shop."));
      wrap.append(footer);
    }
    box.append(wrap);
  }
  function renderTab(){
    renderedEditable=canEditCurrent();
    const box=$("meal-tab-content");box.replaceChildren();
    for(const b of $("meal-tabs").querySelectorAll("button")){if(b.dataset.tab===tab)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current")}
    if(!editor)return;
    syncEditor();
    if(!canEditCurrent()){renderReadOnly(box);return}
    if(tab==="menu")renderMenu(box);else if(tab==="roster")renderRoster(box);else renderShopping(box);
    if(busy)for(const control of box.querySelectorAll("button,input,select,textarea"))control.disabled=true;
  }
  for(const b of $("meal-tabs").querySelectorAll("button"))b.addEventListener("click",()=>{if(!editor)return;tab=b.dataset.tab;renderTab()});
  async function finishEditing(){
    const u=getMealUnit(),g=getGeneration(),patrol=selectedPatrolId;
    if(lockBusy||busy)return;
    lockBusy=true;editor=null;dirty=false;$("meal-tab-content").replaceChildren();
    $("meal-save").disabled=true;$("meal-back").disabled=true;
    try{await releaseLock();}finally{lockBusy=false;}
    if(validMeal(u,g)&&selectedPatrolId===patrol&&!$("meal-planning-panel").hidden)await open(patrol);
  }
  $("meal-back").addEventListener("click",()=>{if(busy||lockBusy)return;if(returnToEvents){onEventBack();return;}if(dirty&&!window.confirm("Discard unsaved changes and release the editing lock?"))return;void finishEditing()});
  $("meal-save").addEventListener("click",async()=>{
    const u=getMealUnit(),g=getGeneration();if(!u||!editor||busy||!canEditCurrent())return;
    if(!dirty){void finishEditing();return}
    const attending=readAttending();
    if(attending===undefined){message("meal-status","Enter a whole attending count from 0 to 500, or leave it blank if unknown.",true);$("meal-attending").focus();return}
    if(editor.plan.meals.some(m=>!m.day.trim()||!m.kind.trim())){message("meal-status","Enter a day and meal name for every meal.",true);return}
    dailyRows();
    if((editor.dailyConflicts||[]).length){tab="roster";renderTab();message("meal-status","Enable the Duty Roster if needed, then choose one Scout or Unassigned for each conflicting previous daily duty before saving.",true);return}
    if(editor.plan.daily_duties.length>40){message("meal-status","Use no more than 40 daily duty days.",true);return}
    const shopping=shoppingForSave(editor.plan.shopping);
    if(shopping.some(i=>!i.item.trim())){tab="shopping";renderTab();message("meal-status","Enter an item name for rows with a quantity or purchase checkmark. Completely blank rows can be left empty.",true);return}
    if(editor.plan.shoppers[0]&&editor.plan.shoppers[0]===editor.plan.shoppers[1]){message("meal-status","Choose two different Shoppers.",true);return}
    busy=true;syncEditor();renderTab();message("meal-status","Saving all three sections…");
    try{
      const p=await checked(client.rpc("save_toolbox_locked_meal_plan",{p_unit_id:u,p_plan_id:editor.id,p_expected_version:editor.version,p_patrol_id:editor.patrol_id,p_event_key:editor.event_key,p_plan:{...editor.plan,shopping,attending},p_token:lease.token}));
      if(!validMeal(u,g))return;
      if(!p?.id||!p?.plan)throw Error("Save response missing");
      lease=null;lockInfo=null;editor=null;dirty=false;busy=false;$("meal-tab-content").replaceChildren();
      await open();if(validMeal(u,g))message("meal-status","Menu, duty roster and shopping list saved. Editing lock released.");
    }catch(e){
      if(validMeal(u,g)){
        if(e?.message==="Meal plan edit access required"){
          await releaseLock();editor=null;dirty=false;mealRoster=[];$("meal-tab-content").replaceChildren();busy=false;await open();
          if(validMeal(u,g))message("meal-status","Your patrol edit access has changed. Showing your current authorized patrols.",true);
        }else if(e?.message==="Meal plan edit lock required or expired"){
          editor.plan.attending=attending;lease=null;lockInfo=null;message("meal-status","The editing lock expired. Your unsaved draft is still here; copy or print it before reopening.",true);
        }else message("meal-status",e?.message==="Meal plan changed; reload before saving"?"Another user saved this plan. Your changes are still here. Copy them before reopening the latest version.":e?.message==="Reload the Toolbox to use daily duties"?"Reload Basecamp to use daily duties. Copy any unsaved changes first.":"Save failed. Your changes are still here; check your connection and assignments.",true);
      }
    }
    finally{if(validMeal(u,g)){busy=false;if(editor){syncEditor();renderTab()}}}
  });
  function dutyDisplayName(id){
    if(!id)return "";
    return editor.duty_names?.[id]||mealRoster.find(s=>s.patrol_id===editor.patrol_id&&s.member_id===id)?.display_name||"";
  }
  function renderReadOnly(box){
    if(tab==="menu"){
      for(const meal of editor.plan.meals){
        const card=node("section","meal-card");
        card.append(node("h3","",meal.day+" "+meal.kind),node("p","meal-review-menu",meal.menu||"No menu entered"));box.append(card);
      }
      return;
    }
    if(tab==="shopping"){renderShopping(box,false);return;}
    if(!editor.plan.roster_required){box.append(node("p","small","Duty roster not required."));return}
    renderDutyTable(box,false,false);
    renderDutyTable(box,false,true);
    const shoppers=node("div","meal-card meal-shoppers");shoppers.append(dutyLabel("Shoppers",shopperDescription),node("span","",editor.plan.shoppers.map(id=>dutyDisplayName(id)||"Unassigned").join(" • ")));box.append(shoppers);
  }
  let printSeq=0;
  async function printPlan(section){
    if(!editor)return;const attending=canEditCurrent()?readAttending():editor.plan.attending;
    if(canEditCurrent()&&attending===undefined){message("meal-status","Enter a valid attending count before printing.",true);$("meal-attending").focus();return}
    const root=$("meal-print");
    const plan=editor,u=getMealUnit(),g=getGeneration(),patrol=editor.patrol_id,ticket=++printSeq;
    const valid=()=>ticket===printSeq&&editor===plan&&validMeal(u,g)&&selectedPatrolId===patrol&&!$("meal-planning-panel").hidden;
    root.replaceChildren();
    const header=node("header","meal-print-header");header.append(node("h1","",(document.title||"Troop 120 Basecamp").replace(/ Basecamp$/,"")),node("h2","",editor.event_title),node("p","",editor.patrol_name+" • "+when(editor)),node("p","meal-print-attending","Attending: "+attendingLabel(attending)));root.append(header);
    const names=dutyDisplayName;
    const addTable=(title,headings,rows,grouped=false)=>{
      const area=node("section","meal-print-section");area.append(node("h2","",title));
      const table=node("table"),thead=node("thead"),tr=node("tr");for(const h of headings)tr.append(node("th","",h));thead.append(tr);table.append(thead);
      const tbody=node("tbody");for(const r of rows){const row=node("tr");for(const v of r)row.append(node("td","",v));tbody.append(row);if(grouped&&(r[0]==="Assistant Cook"||r[0]==="Assistant Cleanup"))dutyGroupSpace(tbody,headings.length)}table.append(tbody);area.append(table);root.append(area);return area;
    };
    if(section==="all"||section==="menu")addTable("Menu",["Meal","Menu"],editor.plan.meals.map(m=>[m.day+" "+m.kind,m.menu]));
    if(section==="all"||section==="roster"){
      if(editor.plan.roster_required){
        // Split long event rosters across groups of four meals for legible letter-size printing.
        for(let i=0;i<editor.plan.meals.length;i+=4){
          const meals=editor.plan.meals.slice(i,i+4);
          addTable(i?"Meal Duties (continued)":"Meal Duties",["Duty",...meals.map(m=>m.day+" "+m.kind)],mealDuties.map(([k,n])=>[n,...meals.map(m=>names(m.duties[k]))]),true);
        }
        const days=dailyRows();
        for(let i=0;i<days.length;i+=4){const group=days.slice(i,i+4);addTable(i?"Daily Duties (continued)":"Daily Duties",["Duty",...group.map(d=>d.day)],dailyDuties.map(([key,name])=>[name,...group.map(row=>dailyDisplay(row,key))]));}
        addTable("Shoppers",["Shopper 1","Shopper 2"],[editor.plan.shoppers.map(names)]);
      }else root.append(node("p","","Duty Roster: Not required"));
    }
    if(section==="all"||section==="shopping"){
      const items=shoppingForSave(editor.plan.shopping);
      const shopping=addTable("Shopping List",["Bought","Item","Quantity"],items.map(i=>[i.purchased?"☑":"☐",i.item,i.quantity]));
      shopping.classList.add("shopping-print-section");
      const count=node("p","shopping-print-count",items.length?items.filter(i=>i.purchased).length+" of "+items.length+" purchased":"No shopping items entered.");
      shopping.insertBefore(shoppingShopperSummary(),shopping.querySelector("table"));
      shopping.insertBefore(count,shopping.querySelector("table"));
    }
    if(dirty)root.append(node("p","meal-print-draft","Draft — unsaved changes"));
    // Read the same authorized, saved crop used by the patrol headers. Do
    // not print another patrol's image if navigation or sign-out occurred.
    const patches=window.BasecampPatrolPatches;
    if(patches){
      try{
        await patches.paintCenter(client,u,patrol,header,valid);
        const img=header.querySelector(".patrol-patch-image");
        if(img)await img.decode();
      }catch{patches.clear(header);}
    }
    if(!valid()||header.parentNode!==root)return;
    document.body.classList.add("meal-print-mode");window.print();
  }
  window.addEventListener("afterprint",()=>{printSeq++;document.body.classList.remove("meal-print-mode");$("meal-print").replaceChildren()});
  for(const section of ["menu","roster","shopping"])$("meal-print-"+section).addEventListener("click",()=>{if(editor&&!busy)printPlan(section)});
  return {reset,open,openPatrol:loadPatrol,canLeave,memberControl};
};
