"use strict";
window.createBasecampQuartermaster=function({client,el,message,getUnit,getGeneration,admin,manage}){
 const M=window.BasecampQuartermasterModel,p=admin?"qma":"qm",shell=el(p+"-shell");
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
 const append=(parent,...nodes)=>{parent.append(...nodes);return parent;};
 const opt=(value,label)=>new Option(label,value);
 const statusText=s=>M.statuses[s]||s,conditionText=s=>M.conditions[s]||s;
 const stamp=x=>x?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(new Date(x)):"—";
 const dateOnly=x=>x||"—";
 const pretty=x=>String(x||"").replaceAll("-"," ").replace(/^./,s=>s.toUpperCase());
 let seq=0,busy=false,data=null,tab=admin?"Inventory":"Overview",filters={},sort="name",historyFilters={},history=[],historyLoaded=false,historyMore=false,historyAsset="",historyOffset=0;
 const expanded=new Set(),selected=new Set();
 const toolbar=node("div","qm2-toolbar"),heading=node("h2","",admin?"Quartermaster Inventory":"Quartermaster");
 const buttons=node("div","qm2-actions"),nav=node("nav","qm2-tabs"),status=node("p","status"),content=node("div","qm2-content"),editor=node("section","qm2-editor");
 status.id=p+"-status";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 nav.setAttribute("aria-label","Quartermaster sections");editor.hidden=true;
 function btn(text,fn,primary=false){const b=node("button",primary?"":"secondary",text);b.type="button";b.disabled=busy;b.addEventListener("click",()=>{if(!busy)fn();});return b;}
 function field(label,input){const l=node("label","qm2-field");input.setAttribute("aria-label",label);l.append(node("span","",label),input);return l;}
 function input(type="text",value="",required=false){const n=node("input");n.type=type;n.value=value??"";n.required=required;if(type==="text")n.maxLength=120;return n;}
 function area(value=""){const n=node("textarea");n.rows=2;n.maxLength=4000;n.value=value??"";return n;}
 function select(options,value=""){const n=node("select");n.append(...options.map(([v,l])=>opt(v,l)));n.value=value??"";return n;}
 function checkbox(checked=false){const n=node("input");n.type="checkbox";n.checked=checked;return n;}
 function setStatus(text,error=false){status.textContent=text;status.classList.toggle("error",error);}
 function manager(){return data&&["admin","manager"].includes(data.access);}
 function isAdmin(){return data?.access==="admin";}
 function group(a){return data.groups.find(g=>g.id===a.group_id)||{};}
 function cat(a){return data.categories.find(c=>c.id===group(a).category_id)||{};}
 function patrolName(a){return data.patrols.find(x=>x.id===a.patrol_id)?.name||a.patrol_name||"Troop";}
 function assetLabel(a){return a.asset_id+" · "+group(a).name;}
 function badge(s){return node("span","qm2-status qm2-"+s,statusText(s));}
 function active(){return !!getUnit()&&!shell.closest("section").hidden;}
 function token(){const u=getUnit(),g=getGeneration(),t=++seq;return {u,valid:()=>t===seq&&g===getGeneration()&&u===getUnit()&&active()};}
 async function rpc(name,u,args={}){const {data:d,error}=await client.rpc(name,{p_unit_id:u,...args});if(error)throw error;return d;}
 function clearEditor(){editor.hidden=true;editor.replaceChildren();}
 function reset(){seq++;busy=false;data=null;tab=admin?"Inventory":"Overview";filters={};historyFilters={};history=[];historyLoaded=false;historyAsset="";historyOffset=0;historyMore=false;selected.clear();expanded.clear();clearEditor();content.replaceChildren();nav.replaceChildren();setStatus("");renderToolbar();}
 function renderToolbar(){
  buttons.replaceChildren();
  if(admin){const b=btn("Back to Quartermaster",()=>{});b.id="qma-back";
   // The existing app attaches its navigation listener after construction. Keep the same node.
   if(backButton){buttons.append(backButton);backButton.disabled=busy;}else{backButton=b;buttons.append(b);}
  }
  if(data){if(manager()&&tab==="Inventory")buttons.append(btn("Add Equipment",()=>addEquipment(),true));buttons.append(btn("Print",printCurrent));}
  buttons.append(btn("Refresh",()=>void open(true)));
 }
 let backButton=null;
 shell.classList.add("qm2-shell");shell.replaceChildren(append(toolbar,heading,buttons),status,nav,editor,content);
 renderToolbar();
 function refreshTabs(){
  nav.replaceChildren();
  const tabs=["Overview","Inventory","Check In / Out","Maintenance & Repairs",...(manager()?["Inventory History"]:[])];
  for(const t of tabs){const b=btn(t,()=>switchTab(t));b.setAttribute("aria-current",t===tab?"page":"false");nav.append(b);}
 }
 function switchTab(t,override){
  if(!data||busy)return;clearEditor();selected.clear();if(override)filters=override;tab=t;render();
  if(t==="Inventory History"&&!historyLoaded)void loadHistory();
 }
 async function open(preserve=false){
  if(!getUnit()||busy)return;const t=token();busy=true;clearEditor();data=null;content.replaceChildren();nav.replaceChildren();setStatus("Loading inventory…");renderToolbar();
  try{const d=await rpc("get_toolbox_quartermaster_v2",t.u);if(!t.valid())return;
   if(!d||!Array.isArray(d.assets)||!Array.isArray(d.groups)||!Array.isArray(d.categories)||!["admin","manager","reader"].includes(d.access))throw Error("Unexpected inventory response");
   data=d;if(!preserve){tab=admin?"Inventory":"Overview";filters={};}historyLoaded=false;history=[];historyOffset=0;selected.clear();setStatus("");
  }catch(err){if(t.valid())setStatus(err?.message==="Quartermaster access required"?"You do not have Quartermaster inventory access.":"Inventory is unavailable. Refresh after the database update.",true);}
  finally{if(t.valid()){busy=false;render();if(data&&tab==="Inventory History")void loadHistory();}}
 }
 async function save(name,args,success){
  if(!manager()||busy)return;const t=token();busy=true;setStatus("Saving…");const form=editor.querySelector("form");const controls=[...shell.querySelectorAll("button,input,select,textarea")].filter(x=>!x.disabled);controls.forEach(x=>x.disabled=true);
  try{
   await rpc(name,t.u,args);if(!t.valid())return;
   const d=await rpc("get_toolbox_quartermaster_v2",t.u);if(!t.valid())return;data=d;selected.clear();history=[];historyLoaded=false;historyOffset=0;clearEditor();setStatus(success);
  }catch(err){if(t.valid())setStatus((err?.message||"Unable to confirm the update")+". Refresh before retrying if equipment changed.",true);}
  finally{if(t.valid()){busy=false;controls.forEach(x=>x.disabled=false);render();if(tab==="Inventory History")void loadHistory();}}
 }
 function render(){renderToolbar();if(!data){nav.replaceChildren();return;}refreshTabs();content.replaceChildren();
  if(tab==="Overview")overview();else if(tab==="Inventory")inventory();else if(tab==="Check In / Out")checkoutView();else if(tab==="Maintenance & Repairs")maintenance();else historyView();
 }
 function summaryCards(){
  const c=M.totals(data.assets),root=node("div","qm2-stats");
  for(const [key,title] of [["total","Total Equipment"],["available","Available"],["checked-out","Checked Out"],["needs-repair","Needs Repair"],["missing","Missing"]]){
   const b=btn("",()=>switchTab("Inventory",key==="total"?{}:{status:key}));b.classList.add("qm2-stat","qm2-tone-"+key);b.append(node("strong","",c[key]),node("span","",title));root.append(b);
  }return root;
 }
 function sectionCard(tone,title,count,link){
  const section=node("section","qm2-card qm2-section-card qm2-tone-"+tone),header=node("div","qm2-section-header"),heading=node("div","qm2-section-heading"),body=node("div","qm2-section-body");
  heading.append(node("h3","",title));if(count!==null)heading.append(node("span","qm2-section-count",count));
  header.append(heading);if(link&&count){const action=btn("View all",link);action.classList.add("qm2-card-action");action.setAttribute("aria-label","View all "+title.toLowerCase());header.append(action);}
  section.append(header,body);return {section,body};
 }
 function compactList(tone,title,rows,empty,link,limit=6){
  const {section,body}=sectionCard(tone,title,rows.length,link);
  if(!rows.length)body.append(node("p","qm2-section-empty small",empty));
  for(const a of rows.slice(0,limit)){
   const row=node("div","qm2-compact-row"),open=btn("",()=>detail(a));open.classList.add("qm2-compact-link");
   open.setAttribute("aria-label",assetLabel(a));
   open.append(node("strong","qm2-compact-name",group(a).name),node("span","qm2-compact-id",a.asset_id));
   const meta=a.checkout?[a.checkout.recipient_name,a.checkout.expected_return&&"Due "+a.checkout.expected_return].filter(Boolean).join(" · "):a.repair?.issue||conditionText(a.condition);
   row.append(open,badge(a.status));if(meta)row.append(node("span","qm2-compact-meta small",meta));body.append(row);
  }
  return section;
 }
 function overview(){
  content.append(summaryCards());const grid=node("div","qm2-dashboard");
  grid.append(compactList("checked-out","Equipment checked out",data.assets.filter(a=>a.status==="checked-out"),"No equipment checked out.",()=>switchTab("Inventory",{status:"checked-out"})),
   compactList("overdue","Overdue returns",data.assets.filter(a=>M.overdue(a)),"No overdue returns.",()=>switchTab("Inventory",{status:"checked-out",overdue:true})),
   compactList("needs-repair","Equipment needing repair",data.assets.filter(a=>a.status==="needs-repair"),"No equipment needing repair.",()=>switchTab("Maintenance & Repairs")),
   compactList("missing","Missing equipment",data.assets.filter(a=>a.status==="missing"),"No missing equipment.",()=>switchTab("Inventory",{status:"missing"})));
  const activity=sectionCard("activity","Recent inventory activity",null,null),recent=activity.body;activity.section.classList.add("qm2-activity-card");grid.append(activity.section);content.append(grid);
  if(manager()){
   const u=getUnit(),g=getGeneration(),t=seq;void rpc("get_toolbox_qm_history",u,{p_asset:null,p_offset:0}).then(rows=>{if(t!==seq||g!==getGeneration()||!recent.isConnected)return;for(const h of rows.slice(0,6)){const a=data.assets.find(x=>x.id===h.asset_uuid);recent.append(node("p","qm2-line",pretty(h.action)+" · "+(a?assetLabel(a):"Equipment")+" · "+stamp(h.occurred_at)));}if(!rows.length)recent.append(node("p","qm2-section-empty small","No activity yet."));recent.append(btn("Inventory History",()=>switchTab("Inventory History")));}).catch(()=>{if(recent.isConnected)recent.append(node("p","qm2-section-empty small","Recent activity unavailable."));});
   if(data.suggestions?.length){const starter=sectionCard("activity","Starter equipment to verify",data.suggestions.length,null);starter.body.append(node("p","small",data.suggestions.length+" suggestions are not counted until physically verified."),btn("Review suggestions",()=>suggestions()));content.append(starter.section);}
  }else recent.append(node("p","qm2-section-empty small","Activity history is available to authorized Quartermasters."));
 }
 function categoryOptions(all=true){return [...(all?[["","All categories"]]:[]),...data.categories.map(c=>[c.id,c.name+(c.archived?" (Archived)":"")])];}
 function patrolOptions(all=true){const map=new Map(data.patrols.map(x=>[x.id,x.name]));for(const a of data.assets)if(a.patrol_id&&!map.has(a.patrol_id))map.set(a.patrol_id,a.patrol_name+" (Historical)");return [...(all?[["","All patrol assignments"]]:[]),["troop","Troop"],...map];}
 function recipientOptions(){const map=new Map();for(const a of data.assets)if(a.checkout)map.set([a.checkout.recipient_type,a.checkout.recipient_id??a.checkout.recipient_name].join(":"),a.checkout.recipient_name);return [["","All recipients"],...map];}
 function eventOptions(extra=[]){const map=new Map([...(data.history_events||[]).map(e=>[e.key,e.title||"Historical event"]),...(data.events||[]).map(e=>[e.key,e.title+(e.starts_at?" · "+M.easternDate(new Date(e.starts_at)):"")])]);for(const a of data.assets)if(a.checkout?.event_key&&!map.has(a.checkout.event_key))map.set(a.checkout.event_key,a.checkout.event_title||"Historical event");for(const h of extra){const x=h.details?.checkout;if(x?.event_key&&!map.has(x.event_key))map.set(x.event_key,x.event_title||"Historical event");}return [["","All events"],...map];}
 function filterBar(onUpdate){
  const bar=node("div","qm2-filters"),q=input("search",filters.q||"");q.placeholder="Equipment, brand, model, asset ID";
  const f=(key,label,options)=>{const n=select(options,filters[key]||"");n.addEventListener("change",()=>{filters[key]=n.value;onUpdate();});return field(label,n);};
  q.addEventListener("input",()=>{filters.q=q.value;onUpdate();});
  bar.append(field("Search",q),f("status","Status",[["","All Active Equipment"],...Object.entries(M.statuses).map(([k,v])=>[k,k==="available"?"Available (In Stock)":v])]),f("category","Category",categoryOptions()),f("condition","Condition",[["","All conditions"],...Object.entries(M.conditions)]),f("patrol","Patrol assignment",patrolOptions()),f("recipient","Checked out to",recipientOptions()),f("event","Associated event",eventOptions()));
  const overdue=checkbox(!!filters.overdue);overdue.addEventListener("change",()=>{filters.overdue=overdue.checked;onUpdate();});
  bar.append(field("Overdue returns only",overdue),btn("Clear Filters",()=>{filters={};selected.clear();render();}));return bar;
 }
 function inventory(){
  const actions=node("div","qm2-actions");
  if(manager()){actions.append(btn("Verify Inventory",()=>verifyInventory()),btn("Bulk Edit",()=>bulkEdit()),btn("Check Out Selected",()=>selectedAction("checkout")),btn("Return Selected",()=>selectedAction("return")));if(data.suggestions?.length)actions.append(btn("Verify Starter Suggestions ("+data.suggestions.length+")",suggestions));}
  if(isAdmin())actions.append(btn("Manage Categories",categories));
  const order=select([["name","Equipment A–Z"],["-name","Equipment Z–A"],["-total","Total: high to low"],["-available","Available: high to low"],["-checked-out","Checked out: high to low"],["-needs-repair","Needs repair: high to low"],["-missing","Missing: high to low"]],sort);
  actions.append(field("Sort",order));const list=node("div","qm2-list"),selection=node("p","small");
  function draw(){
   const rows=M.filter(data,filters),ids=new Set(rows.map(a=>a.id));for(const id of selected)if(!ids.has(id))selected.delete(id);
   selection.textContent=rows.length+" matching equipment records · "+selected.size+" selected";list.replaceChildren();
   if(manager()&&rows.length){const toggle=checkbox(rows.every(a=>selected.has(a.id)));toggle.addEventListener("change",()=>{for(const a of rows)toggle.checked?selected.add(a.id):selected.delete(a.id);draw();});list.append(field("Select all matching equipment",toggle));}
   if(!rows.length){list.append(node("p","small","No equipment matches these filters."));return;}
   const head=node("div","qm2-group-summary qm2-summary-head");for(const t of ["Equipment","Total","Available","Out","Repair","Missing"])head.append(node("span","",t));list.append(head);
   for(const {group:g,assets,counts:c} of M.groupRows(data,rows,sort)){
    const d=node("details","qm2-group"),s=node("summary","qm2-group-summary");d.open=expanded.has(g.id)||Object.values(filters).some(Boolean);
    const name=node("span","qm2-group-name");name.append(node("strong","",g.name),node("small","",data.categories.find(c=>c.id===g.category_id)?.name||""));s.append(name);
    for(const [k,label] of [["total","Total"],["available","Available"],["checked-out","Out"],["needs-repair","Repair"],["missing","Missing"]]){const cell=node("span","qm2-count");cell.append(node("strong","",k==="total"?assets.length:c[k]),node("small","",label));s.append(cell);}
    d.append(s);d.addEventListener("toggle",()=>{if(d.open)expanded.add(g.id);else expanded.delete(g.id);});
    if(manager())d.append(append(node("div","qm2-actions qm2-group-actions"),btn("Add more",()=>addEquipment(g)),btn("Edit group",()=>editGroup(g))));
    for(const a of assets)d.append(assetRow(a,draw));list.append(d);
   }
  }
  order.addEventListener("change",()=>{sort=order.value;draw();});
  content.append(filterBar(draw),actions,selection,list);draw();
 }
 function assetRow(a,draw){
  const row=node("div","qm2-asset");if(manager()){const ck=checkbox(selected.has(a.id));ck.setAttribute("aria-label","Select "+a.asset_id);ck.addEventListener("change",()=>{ck.checked?selected.add(a.id):selected.delete(a.id);draw?.();});row.append(ck);}
  row.append(btn(a.asset_id,()=>detail(a)),badge(a.status),node("span","qm2-asset-condition",conditionText(a.condition)),node("span","qm2-asset-assigned",patrolName(a)));
  const to=node("span","qm2-asset-checkout",a.checkout?a.checkout.recipient_name+(M.overdue(a)?" · Overdue":""):"");row.append(to);
  if(manager()&&a.status!=="retired"){
   const label=a.status==="available"?"Check Out":a.status==="checked-out"?"Return":a.status==="missing"?"Mark Found":"Repair";
   row.append(btn(label,()=>transaction(a.status==="available"?"checkout":a.status==="checked-out"?"return":a.status==="missing"?"found":"complete-repair",[a])));
  }return row;
 }
 function form(title,fields,onSubmit,submitLabel="Save"){
  clearEditor();editor.hidden=false;const f=node("form","qm2-form"),h=node("div","qm2-toolbar"),grid=node("div","qm2-fields"),saveBtn=node("button","",submitLabel);saveBtn.type="submit";
  h.append(node("h3","",title),btn("Cancel",clearEditor));grid.append(...fields);f.append(h,grid,saveBtn);f.addEventListener("submit",e=>{e.preventDefault();if(!busy)onSubmit();});editor.append(f);editor.scrollIntoView({block:"nearest"});return {f,grid,saveBtn};
 }
 function groupFields(g={},suggestion=null){
  const activeCats=data.categories.filter(c=>!c.archived||c.id===g.category_id);
  const name=input("text",g.name||suggestion?.name||"",true),category=select(activeCats.map(c=>[c.id,c.name]),g.category_id||activeCats[0]?.id||""),brand=input("text",g.brand),model=input("text",g.model),description=area(g.description),notes=area(g.notes);
  return {nodes:[field("Equipment name",name),field("Category",category),field("Brand",brand),field("Model",model),field("Description",description),field("Group notes",notes)],values:()=>({name:name.value.trim(),category_id:category.value,brand:brand.value,model:model.value,description:description.value,notes:notes.value})};
 }
 function assetFields(a={},bulk=false){
  const patrol=select([["","Troop"],...data.patrols.map(p=>[p.id,p.name])],a.patrol_id||""),purchase=input("date",a.purchase_date),replacement=input("number",a.replacement_value),notes=area(a.notes),parts=area(a.missing_parts);
  replacement.min="0";replacement.step=".01";
  return {nodes:[field("Permanent assignment",patrol),field("Purchase date (optional)",purchase),field("Replacement value ($, optional)",replacement),field("Equipment notes",notes),field("Missing parts",parts)],values:()=>({patrol_id:patrol.value,purchase_date:purchase.value,replacement_value:replacement.value,notes:notes.value,missing_parts:parts.value})};
 }
 function addEquipment(g=null,suggestion=null){
  if(!manager())return;const existing=select([["","Create new equipment group"],...data.groups.filter(g=>!data.categories.find(c=>c.id===g.category_id)?.archived).map(g=>[g.id,g.name+(g.brand?" · "+g.brand:"")+(g.model?" · "+g.model:"")])],g?.id||"");
  const gf=groupFields(g||{},suggestion),af=assetFields(),quantity=input("number","1",true),condition=select(Object.entries(M.conditions),"good");quantity.min="1";quantity.max="200";quantity.step="1";
  const groupWrap=append(node("div","qm2-fields qm2-wide"),...gf.nodes);
  function toggle(){groupWrap.hidden=!!existing.value;for(const x of groupWrap.querySelectorAll("input,select,textarea"))x.disabled=!!existing.value;}
  existing.addEventListener("change",toggle);toggle();
  form(suggestion?"Verify "+suggestion.name:"Add Equipment",[field("Equipment group",existing),groupWrap,field("Quantity",quantity),field("Initial condition",condition),...af.nodes],()=>{
   const n=Number(quantity.value);if(!Number.isInteger(n)||n<1||n>200)return;
   if(!window.confirm("Add "+n+" individual equipment record"+(n===1?"":"s")+" with permanent asset IDs?"))return;
   void save("add_toolbox_qm_assets",{p_group:existing.value||null,p_group_fields:gf.values(),p_quantity:n,p_fields:{...af.values(),condition:condition.value},p_suggestion:suggestion?.id||null},n+" equipment record"+(n===1?"":"s")+" added.");
  },"Add Equipment");
 }
 function editGroup(g){if(!manager())return;const gf=groupFields(g);form("Edit "+g.name,gf.nodes,()=>{if(window.confirm("Update the shared information for this equipment group?"))void save("save_toolbox_qm_group",{p_group:g.id,p_version:g.version,p_fields:gf.values()},"Equipment group updated.");});}
 function detail(a){
  clearEditor();editor.hidden=false;const h=node("div","qm2-toolbar"),actions=node("div","qm2-actions");h.append(node("h3","",assetLabel(a)),btn("Close",clearEditor));editor.append(h,badge(a.status));
  const dl=node("dl","qm2-detail");const g=group(a);
  const pairs=[["Category",cat(a).name],["Brand",g.brand],["Model",g.model],["Description",g.description],["Group notes",g.notes],["Condition",conditionText(a.condition)],["Permanent assignment",patrolName(a)],["Purchase date",a.purchase_date],["Replacement value",a.replacement_value!=null?"$"+Number(a.replacement_value).toFixed(2):""],["Missing parts",a.missing_parts],["Notes",a.notes],["Last checkout",stamp(a.last_checkout_at)],["Last inspection",stamp(a.last_inspection_at)],["Last maintenance",stamp(a.last_maintenance_at)]];
  if(a.checkout)pairs.push(["Checked out to",a.checkout.recipient_name],["Associated event",a.checkout.event_title],["Checkout date",stamp(a.checkout.checkout_at)],["Expected return",a.checkout.expected_return||"Not recorded (legacy)"]);
  if(a.repair)pairs.push(["Reported issue",a.repair.issue],["Reported",stamp(a.repair.reported_at)],["Reported by",a.repair.reported_by_name||a.repair.reported_by],["Assigned to repair",a.repair.assigned_name],["Repair notes",a.repair.repair_notes],["Repair cost",a.repair.cost]);
  for(const [k,v] of pairs)dl.append(node("dt","",k),node("dd","",v||"—"));editor.append(dl);
  if(manager()){actions.append(btn("History",()=>{historyAsset=a.id;historyFilters={asset:a.id};historyLoaded=false;history=[];historyOffset=0;switchTab("Inventory History");}));if(a.status!=="retired"){
   actions.append(btn("Edit equipment",()=>editAsset(a)));
   if(a.status==="available")actions.append(btn("Check Out",()=>transaction("checkout",[a]),true),btn("Needs Repair",()=>transaction("repair",[a])));
   if(a.status==="checked-out")actions.append(btn("Return",()=>transaction("return",[a]),true));
   if(a.status==="missing")actions.append(btn("Mark Found",()=>transaction("found",[a]),true));
   if(a.status==="needs-repair")actions.append(btn("Update Repair",()=>transaction("repair",[a])),btn("Complete Repair",()=>transaction("complete-repair",[a]),true));
   if(a.status!=="missing")actions.append(btn("Mark Missing",()=>transaction("missing",[a])));
   if(a.status==="available"||a.status==="needs-repair")actions.append(btn("Inspect condition",()=>verifyInventory([a])));
   if(isAdmin()&&a.status!=="checked-out")actions.append(btn("Retire",()=>transaction("retire",[a])));
  }}
  editor.append(actions);editor.scrollIntoView({block:"nearest"});
 }
 function editAsset(a){const af=assetFields(a);form("Edit "+a.asset_id,af.nodes,()=>void save("transact_toolbox_qm_assets",{p_action:"edit",p_items:[{id:a.id,version:a.version}],p_fields:af.values()},"Equipment updated."));}
 function selectedRows(){return data.assets.filter(a=>selected.has(a.id));}
 function selectedAction(action){const rows=selectedRows();if(!rows.length){setStatus("Select equipment first.",true);return;}if(rows.some(a=>action==="checkout"?!M.eligible(a):a.status!=="checked-out")){setStatus("Select only eligible "+(action==="checkout"?"available":"checked-out")+" equipment.",true);return;}transaction(action,rows);}
 function bulkEdit(){
  const rows=selectedRows();if(!rows.length||rows.some(a=>a.status==="retired")){setStatus("Select active equipment first.",true);return;}
  const patrol=select([["","Troop"],...data.patrols.map(x=>[x.id,x.name])]),changePatrol=checkbox(),notes=area(),changeNotes=checkbox(),purchase=input("date"),changePurchase=checkbox(),cost=input("number"),changeCost=checkbox();cost.min="0";cost.step=".01";
  form("Bulk edit "+rows.length+" equipment records",[field("Change permanent assignment",changePatrol),field("New assignment",patrol),field("Replace equipment notes",changeNotes),field("New notes",notes),field("Change purchase date",changePurchase),field("New purchase date",purchase),field("Change replacement value",changeCost),field("New replacement value",cost)],()=>{
   const f={};if(changePatrol.checked)f.patrol_id=patrol.value;if(changeNotes.checked)f.notes=notes.value;if(changePurchase.checked)f.purchase_date=purchase.value;if(changeCost.checked)f.replacement_value=cost.value;
   if(!Object.keys(f).length){setStatus("Choose at least one field to change.",true);return;}
   if(window.confirm("Apply these changes to "+rows.length+" selected records?"))void save("transact_toolbox_qm_assets",{p_action:"edit",p_items:rows.map(a=>({id:a.id,version:a.version})),p_fields:f},"Selected equipment updated.");
  });
 }
 function checkoutView(){
  const rows=data.assets.filter(a=>a.status==="checked-out");content.append(summaryCards());
  if(manager())content.append(append(node("div","qm2-actions"),btn("Select Available Equipment",()=>switchTab("Inventory",{status:"available"}),true),btn("Select Equipment to Return",()=>switchTab("Inventory",{status:"checked-out"})),btn("Overdue Returns",()=>switchTab("Inventory",{status:"checked-out",overdue:true}))));
  content.append(compactList("overdue","Overdue returns",rows.filter(a=>M.overdue(a)),"No overdue returns.",()=>switchTab("Inventory",{status:"checked-out",overdue:true}),200),compactList("checked-out","Currently checked out",rows,"No equipment checked out.",()=>switchTab("Inventory",{status:"checked-out"}),200));
 }
 function maintenance(){
  const rows=data.assets.filter(a=>a.status==="needs-repair");content.append(compactList("needs-repair","Needs Repair",rows,"No equipment needs repair.",null,2000),compactList("missing","Missing Equipment",data.assets.filter(a=>a.status==="missing"),"No missing equipment.",null,2000));
  if(manager())content.append(btn("Report a repair or missing item",()=>switchTab("Inventory")));
 }
 function transaction(action,rows){
  if(!manager()||!rows.length)return;if(rows.length>200){setStatus("Select at most 200 records per transaction.",true);return;}
  const fields=[node("p","qm2-wide",rows.map(assetLabel).join("; "))],f={},per=[];
  const note=area(),event=select([["","No event"],...(data.events||[]).map(e=>[e.key,e.title+" · "+M.easternDate(new Date(e.starts_at))])]),due=input("date","",true);
  if(action==="checkout"){
   const kind=select([["patrol","Patrol"],["scout","Scout"],["leader","Adult leader"],["event","Troop activity or event"]],"patrol"),recipient=select([]);
   function fill(){const k=kind.value;const opts=k==="patrol"?data.patrols.map(x=>[x.id,x.name]):k==="event"?(data.events||[]).map(x=>[x.key,x.title]):data.members.filter(x=>x.type===(k==="scout"?"youth":"adult")).map(x=>[x.id,x.name]);recipient.replaceChildren(opt("","Select recipient"),...opts.map(([v,l])=>opt(v,l)));recipient.required=true;event.disabled=k==="event";}
   kind.addEventListener("change",fill);fill();const checkoutAt=input("datetime-local");fields.push(field("Checked out to type",kind),field("Recipient",recipient),field("Associated event (optional)",event),field("Checkout date/time (local; blank = now)",checkoutAt),field("Expected return date",due));
   Object.assign(f,{kind,recipient,event,due,checkoutAt});
  }
  if(["return","found","complete-repair","checkout"].includes(action)){
   for(const a of rows){const c=select([["","Select condition"],...Object.entries(M.conditions)],action==="checkout"?a.condition:""),parts=area(a.missing_parts),needs=checkbox(),n=area();c.required=true;
    const wrap=append(node("fieldset","qm2-fields qm2-wide"),node("legend","",assetLabel(a)),field("Condition",c));
    if(action!=="checkout"){wrap.append(field("Missing parts",parts),field("Equipment notes for this transaction",n));if(action!=="complete-repair")wrap.append(field("Needs repair",needs));}
    per.push({a,c,parts,needs,n});fields.push(wrap);
   }
  }
  if(action==="return"){f.returnAt=input("datetime-local");fields.push(field("Return date/time (local; blank = now)",f.returnAt));}
  if(action==="repair"){const a=rows[0],issue=area(a.repair?.issue||""),assigned=select([["","Unassigned"],...(data.members||[]).map(m=>[m.id,m.name])],a.repair?.assigned_to||""),cost=input("number",a.repair?.cost);issue.required=true;cost.min="0";cost.step=".01";note.value=a.repair?.repair_notes||"";fields.push(field("Reported issue",issue),field("Assigned to (optional)",assigned),field("Repair cost ($, optional)",cost));Object.assign(f,{issue,assigned,cost});}
  if(action==="complete-repair"){f.cost=input("number",rows[0].repair?.cost);f.cost.min="0";f.cost.step=".01";fields.push(field("Repair cost ($, optional)",f.cost));note.value=rows[0].repair?.repair_notes||"";}
  fields.push(field(action==="repair"||action==="complete-repair"?"Repair notes":"Transaction notes",note));
  const label={checkout:"Check Out",return:"Return",found:"Mark Found",missing:"Mark Missing",repair:"Record Repair", "complete-repair":"Complete Repair",retire:"Retire"}[action];
  form(label+" · "+rows.length+" item"+(rows.length===1?"":"s"),fields,()=>{
   const values={note:note.value};if(action==="checkout"){values.recipient_type=f.kind.value;values.recipient_id=f.recipient.value;values.event_key=f.kind.value==="event"?"":f.event.value;values.expected_return=f.due.value;if(f.checkoutAt.value)values.checkout_at=new Date(f.checkoutAt.value).toISOString();}
   if(f.returnAt?.value)values.return_at=new Date(f.returnAt.value).toISOString();
   if(f.issue){values.issue=f.issue.value;values.assigned_to=f.assigned.value;}if(f.cost)values.cost=f.cost.value;
   const items=rows.map(a=>{const x=per.find(v=>v.a.id===a.id);return {id:a.id,version:a.version,...(x?{condition:x.c.value,...(action==="checkout"?{}:{missing_parts:x.parts.value,needs_repair:x.needs.checked,...(x.n.value?{note:x.n.value}:{})})}:{})};});
   if(!window.confirm(label+" "+rows.length+" equipment record"+(rows.length===1?"":"s")+"?"+(action==="retire"?" Retirement is permanent; history will be kept.":"")))return;
   void save("transact_toolbox_qm_assets",{p_action:action,p_items:items,p_fields:values},label+" completed.");
  },label);
 }
 function verifyInventory(fixed=null){
  if(!manager())return;const category=select(categoryOptions()),scope=node("div","qm2-wide qm2-inspection"),choices=new Map();
  function draw(){scope.replaceChildren();choices.clear();const rows=(fixed||data.assets.filter(a=>a.status!=="retired")).filter(a=>!category.value||group(a).category_id===category.value);for(const a of rows){
   const decision=select([["","Not inspected"],...(a.status==="missing"?[["found","Found"]]:[["accounted","Accounted for"],["missing","Missing"],...(a.status==="checked-out"?[]:[["repair","Needs repair"]])])]),c=select(Object.entries(M.conditions),a.condition),note=area();
   scope.append(append(node("div","qm2-inspection-row"),node("strong","",assetLabel(a)),badge(a.status),field("Result",decision),field("Condition",c),field("Inspection notes",note)));choices.set(a.id,{a,decision,c,note});
  }}
  let priorCategory=category.value;category.addEventListener("change",()=>{if(choices.size&&[...choices.values()].some(x=>x.decision.value)&&!window.confirm("Change category and discard unsaved inspection selections?")){category.value=priorCategory;return;}priorCategory=category.value;draw();});draw();
  form("Inventory Verification",[node("p","qm2-wide small","Only explicitly reviewed items are submitted. Uninspected items stay unchanged."),...(fixed?[]:[field("Inventory category",category)]),scope],()=>{
   const items=[...choices.values()].filter(x=>x.decision.value).map(x=>({id:x.a.id,version:x.a.version,decision:x.decision.value,condition:x.c.value,note:x.note.value}));
   if(!items.length||items.length>200){setStatus("Review 1–200 items per submission.",true);return;}
   form("Review Inventory Verification",[...items.map(x=>node("p","qm2-wide qm2-line",assetLabel(data.assets.find(a=>a.id===x.id))+" · "+pretty(x.decision)+" · "+conditionText(x.condition)+(x.note?" · "+x.note:"")))],()=>{
    if(window.confirm("Submit "+items.length+" verified equipment record"+(items.length===1?"":"s")+"?"))void save("transact_toolbox_qm_assets",{p_action:"inspect",p_items:items,p_fields:{}},"Inventory verification recorded.");
   },"Submit Verification");
  },"Review");
 }
 function suggestions(){
  if(!manager())return;clearEditor();editor.hidden=false;editor.append(append(node("div","qm2-toolbar"),node("h3","","Starter suggestions"),btn("Close",clearEditor)),node("p","small","These are suggestions, not confirmed troop inventory. Verify the actual quantity or dismiss the suggestion."));
  for(const x of data.suggestions||[])editor.append(append(node("div","qm2-line"),node("strong","",x.name),btn("Verify / Add",()=>addEquipment(null,x),true),btn("Dismiss",()=>{if(window.confirm("Dismiss "+x.name+"? No active equipment will be created."))void save("dismiss_toolbox_qm_suggestion",{p_id:x.id},"Suggestion dismissed.");})));
  editor.scrollIntoView({block:"nearest"});
 }
 function categories(){
  if(!isAdmin())return;clearEditor();editor.hidden=false;editor.append(append(node("div","qm2-toolbar"),node("h3","","Equipment Categories"),btn("Add Category",()=>categoryForm(),true),btn("Close",clearEditor)));
  for(const c of data.categories)editor.append(append(node("div","qm2-line"),node("span","",c.name+(c.archived?" · Archived":"")),node("small","",c.sort_order),btn("Edit / Reorder",()=>categoryForm(c)),btn(c.archived?"Restore":"Archive",()=>{if(window.confirm((c.archived?"Restore ":"Archive ")+c.name+"? Associated equipment will be preserved."))void save("save_toolbox_qm_category",{p_id:c.id,p_name:c.name,p_sort:c.sort_order,p_archived:!c.archived},"Category updated.");})));
 }
 function categoryForm(c=null){const name=input("text",c?.name||"",true),order=input("number",String(c?.sort_order??((data.categories.at(-1)?.sort_order||0)+10)),true);name.maxLength=80;order.step="1";form(c?"Edit Category":"Add Category",[field("Name",name),field("Sort order (lower appears first)",order)],()=>void save("save_toolbox_qm_category",{p_id:c?.id||null,p_name:name.value,p_sort:Number(order.value),p_archived:c?.archived||false},"Category saved."));}
 async function loadHistory(more=false){
  if(!manager()||busy)return;const t=token();busy=true;setStatus("Loading history…");const controls=[...shell.querySelectorAll("button,input,select,textarea")].filter(x=>!x.disabled);controls.forEach(x=>x.disabled=true);
  try{const rows=await rpc("get_toolbox_qm_history",t.u,{p_asset:historyAsset||null,p_offset:more?historyOffset:0,p_filters:historyFilters});if(!t.valid())return;if(!Array.isArray(rows))throw Error("Invalid history response");history=more?history.concat(rows):rows;historyOffset=history.length;historyMore=rows.length===200;historyLoaded=true;setStatus("");}
  catch(err){if(t.valid())setStatus("History unavailable.",true);}
  finally{if(t.valid()){busy=false;controls.forEach(x=>x.disabled=false);render();}}
 }
 function historyView(){
  if(!manager())return;
  const bar=node("div","qm2-filters"),list=node("div","qm2-list");function draw(){list.replaceChildren();const rows=history;list.append(node("p","small",rows.length+" matching records loaded"+(historyMore?" · Load more for earlier transactions.":"")));for(const h of rows){
   const a=data.assets.find(a=>a.id===h.asset_uuid),d=h.details||{},before=h.before_state||{},after=h.after_state||{},x=d.checkout,r=d.repair;
   const detail=[before.status&&before.status!==after.status?statusText(before.status)+" → "+statusText(after.status):null,before.condition&&before.condition!==after.condition?conditionText(before.condition)+" → "+conditionText(after.condition):null,before.patrol_name!==after.patrol_name?after.patrol_name:null,x?.recipient_name,x?.event_title,r?.issue,d.note].filter(Boolean).join(" · ");
   list.append(append(node("article","qm2-history-row"),node("strong","",pretty(h.action)+" · "+(a?assetLabel(a):"Equipment")),node("small","",stamp(h.occurred_at)+" · "+h.actor_name),node("p","",detail)));
  }}
  const f=(k,label,options)=>{const s=select(options,historyFilters[k]||"");s.addEventListener("change",()=>{historyFilters[k]=s.value;if(k==="asset")historyAsset=s.value;historyLoaded=false;void loadHistory();});return field(label,s);};
  const from=input("date",historyFilters.from),to=input("date",historyFilters.to);for(const [k,v] of [["from",from],["to",to]])v.addEventListener("change",()=>{historyFilters[k]=v.value;historyLoaded=false;void loadHistory();});
  bar.append(field("From",from),field("Through",to),f("category","Category",categoryOptions()),f("asset","Equipment",[["","All equipment"],...data.assets.map(a=>[a.id,assetLabel(a)])]),f("action","Transaction",[["","All transactions"],...["added","checkout","return","checkin","condition","edit","edited","group-edit","inspect","inspect-missing","inspect-found","inspect-repair","missing","found","repair","complete-repair","retire","archived","restored"].map(v=>[v,pretty(v)])]),f("patrol","Patrol",patrolOptions()),f("event","Event",eventOptions(history)),btn("Clear Filters",()=>{historyFilters={};historyAsset="";historyLoaded=false;void loadHistory();}));
  content.append(bar,list);draw();if(historyMore)content.append(btn("Load Earlier History",()=>void loadHistory(true)));
 }
 function printCurrent(){
  if(!data||busy)return;const report=node("section","qm2-print-report");const title=tab==="Inventory"?"Inventory"+(Object.values(filters).some(Boolean)?" — Filtered":" — Active"):tab==="Inventory History"?"Inventory History":tab==="Maintenance & Repairs"?"Maintenance & Repairs":tab==="Check In / Out"?"Checked-out Equipment":"Active Inventory";
  report.append(node("h1","",data.unit||"Unit"),node("h2","",title),node("p","", "Report date: "+M.easternDate()));
  const table=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");
  const hist=tab==="Inventory History";const cols=hist?["Date/time","Asset","Transaction","Account","Details"]:["Equipment","Asset ID","Category","Status","Condition","Permanent assignment","Checked out to","Event","Due date"];
  for(const c of cols){const th=node("th","",c);th.scope="col";tr.append(th);}head.append(tr);table.append(head,body);
  let rows=tab==="Inventory"?M.filter(data,filters):tab==="Maintenance & Repairs"?data.assets.filter(a=>["needs-repair","missing"].includes(a.status)):tab==="Check In / Out"?data.assets.filter(a=>a.status==="checked-out"):data.assets.filter(M.active);
  if(hist){if(historyMore&&!window.confirm("Print the matching history loaded so far? Load earlier history first to include older transactions."))return;rows=history;}
  for(const a of rows){const row=node("tr");const vals=hist?[stamp(a.occurred_at),data.assets.find(x=>x.id===a.asset_uuid)?.asset_id||"",pretty(a.action),a.actor_name,[a.before_state?.status&&a.before_state.status!==a.after_state?.status?statusText(a.before_state.status)+" → "+statusText(a.after_state.status):"",a.before_state?.condition&&a.before_state.condition!==a.after_state?.condition?conditionText(a.before_state.condition)+" → "+conditionText(a.after_state.condition):"",a.details?.checkout?.recipient_name,a.details?.checkout?.event_title,a.details?.repair?.issue,a.details?.note].filter(Boolean).join(" · ")]:[group(a).name,a.asset_id,cat(a).name,statusText(a.status),conditionText(a.condition),patrolName(a),a.checkout?.recipient_name,a.checkout?.event_title,a.checkout?.expected_return];for(const v of vals)row.append(node("td","",v||"—"));body.append(row);}
  report.append(table);document.body.append(report);document.body.classList.add("qm2-printing");try{window.print();}finally{document.body.classList.remove("qm2-printing");report.remove();}
 }
 return {open,reset,canLeave:()=>!busy,canManageCatalog:()=>manager()&&!busy&&active()};
};
