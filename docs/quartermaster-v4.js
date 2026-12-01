"use strict";
window.createBasecampQuartermaster=function({client,el,message,getUnit,getGeneration,admin,manage}){
 const p=admin?"qma":"qm",e=id=>el(p+"-"+id);
 const categories=["Tents & Shelter","Chuck Boxes","Cooking","Water & Cleanup","Lighting","Tools","Safety","Storage & Transport","Camping Gear","Other"];
 const conditions={good:"Good",fair:"Fair",repair:"Needs repair",unusable:"Unusable",unverified:"Not verified"};
 const actions={checkout:"Check Out",checkin:"Check In",condition:"Update Condition",missing:"Mark Missing",found:"Mark Found"};
 const labels={added:"Added",edited:"Edited",archived:"Archived",restored:"Restored",checkout:"Checked out",checkin:"Checked in",condition:"Condition updated",missing:"Marked missing",found:"Found"};
 let seq=0,busy=false,ready=false,items=[],patrols=[],canEdit=false,canAdmin=false,editing=null,action=null;
 const expanded=new Set();
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const button=(text,fn,primary=false)=>{const b=node("button",primary?"":"secondary",text);b.type="button";b.disabled=busy;b.addEventListener("click",fn);return b;};
 const status=(s,err=false)=>message(p+"-status",s,err);
 const active=()=>!!getUnit()&&!e("shell").closest("section").hidden;
 const attention=i=>i.active&&(i.status==="missing"||["repair","unusable","unverified"].includes(i.condition));
 const available=i=>i.active&&i.status==="available"&&!attention(i);
 const state=i=>!i.active?"Archived":i.condition==="unverified"?"Needs verification":i.status==="checked-out"?"Checked out":i.status==="missing"?"Missing":attention(i)?"Needs attention":"Available";
 function stamp(v){const d=new Date(v);return v&&!Number.isNaN(d.getTime())?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(d):"";}
 function ticket(){const u=getUnit(),g=getGeneration(),s=++seq;return {u,valid:()=>s===seq&&g===getGeneration()&&u===getUnit()&&active()};}
 async function rpc(name,u,args={}){const {data,error}=await client.rpc(name,{p_unit_id:u,...args});if(error)throw error;return data;}
 function fail(err,fallback){const allowed=["Quartermaster access required","Quartermaster administration access required","Quartermaster management access required","Equipment changed; refresh before saving","Equipment ID is already in use","Check in equipment before archiving","Equipment is not available for checkout","Equipment is not checked out","Select an active patrol","Equipment is already missing","Equipment is not missing","Invalid equipment fields","Invalid equipment action","Inventory capacity reached","Verify equipment before recording transactions","Check in equipment or resolve missing status before marking unverified"];status(allowed.includes(err?.message)?err.message+".":fallback,true);}
 function controls(){e("refresh").disabled=busy;e("print").disabled=busy||!ready;e("save").disabled=busy||!ready;e("cancel").disabled=busy;if(admin)e("add").disabled=busy||!ready;else e("manage").disabled=busy||!ready;groupControls();}
 function hideForm(){editing=null;action=null;e("form").hidden=true;e("form").reset();}
 function reset(){seq++;expanded.clear();busy=false;ready=false;items=[];patrols=[];canEdit=false;canAdmin=false;hideForm();e("workspace").hidden=true;e("history").hidden=true;e("history-list").replaceChildren();e("list").replaceChildren();e("stats").replaceChildren();e("search").value="";e("filter").value="";if(admin)e("add").hidden=true;else e("manage").hidden=true;status("");controls();}
 function filtered(){
  const q=e("search").value.trim().toLowerCase(),f=e("filter").value;
  return items.filter(i=> (i.active||f==="archived")&&(f!=="archived"||!i.active)&&(!f||f==="archived"||f==="ready"&&available(i)||f==="checked-out"&&i.status==="checked-out"||f==="attention"&&attention(i)||f==="unverified"&&i.condition==="unverified")&&(!q||[i.name,i.category,i.asset_tag,i.storage_location,i.assigned_to].join(" ").toLowerCase().includes(q)));
 }

 function grouped(rows){
  const groups=new Map();
  for(const item of rows){const category=item.category?.trim()||"Other";if(!groups.has(category))groups.set(category,[]);groups.get(category).push(item);}
  const order=name=>{const i=categories.indexOf(name);return i<0?categories.length:i;};
  return [...groups].sort(([a],[b])=>order(a)-order(b)||a.localeCompare(b));
 }
 function groupControls(){
  const names=grouped(filtered()).map(([name])=>name);
  e("expand-all").disabled=busy||!ready||!names.some(name=>!expanded.has(name));
  e("collapse-all").disabled=busy||!ready||!names.some(name=>expanded.has(name));
 }
 function setGroups(open){
  for(const group of e("list").querySelectorAll(".qm-group")){group.open=open;if(open)expanded.add(group.dataset.category);else expanded.delete(group.dataset.category);}
  if(!open)for(const menu of e("list").querySelectorAll(".qm-more[open]"))menu.open=false;
  groupControls();
 }
 function filterChanged(){
  if(!ready)return;
  expanded.clear();
  if(e("search").value.trim()||e("filter").value)for(const [name] of grouped(filtered()))expanded.add(name);
  render();
 }
 function moreMenu(item,choices){
  if(!choices.length)return null;
  const menu=node("details","qm-more"),summary=node("summary","qm-more-toggle","\u22ef");
  summary.setAttribute("aria-label","More actions for "+item.name);summary.title="More actions";
  const panel=node("div","qm-menu-panel");
  for(const [label,handler] of choices)panel.append(button(label,()=>{menu.open=false;handler();}));
  summary.addEventListener("click",event=>{
   event.preventDefault();if(busy)return;
   const next=!menu.open;
   for(const other of e("list").querySelectorAll(".qm-more[open]"))other.open=false;
   menu.open=next;
  });
  menu.addEventListener("keydown",event=>{if(event.key==="Escape"&&menu.open){event.preventDefault();menu.open=false;summary.focus();}});
  menu.append(summary,panel);return menu;
 }
 function makeTable(rows){
  const table=node("table","qm-table"),head=node("thead"),tr=node("tr");
  const showActions=admin&&canAdmin||!admin&&canEdit;
  for(const [label,cls] of [["Equipment","qm-name-column"],["Condition","qm-condition-column"],["Status","qm-status-column"],["Assigned to","qm-assigned-column"],...(showActions?[["Actions","qm-action-column"]]:[])]){
   const th=node("th",cls,label);th.scope="col";tr.append(th);
  }
  head.append(tr);table.append(head);const body=node("tbody");
  for(const i of rows){
   const row=node("tr"),name=node("td","qm-item-name");
   name.append(node("strong","",i.name));
   const meta=[i.asset_tag,i.storage_location].filter(Boolean).join(" · ");if(meta)name.append(node("small","",meta));row.append(name);
   const c=node("td");c.append(node("span","qm-state"+(attention(i)?" qm-warning":""),conditions[i.condition]||i.condition));row.append(c);
   const s=node("td");s.append(node("span","qm-state"+(attention(i)?" qm-warning":available(i)?" qm-ready":""),state(i)));row.append(s);
   const assigned=node("td","",i.assigned_to||"—");if(i.checked_out_at)assigned.append(node("small","",stamp(i.checked_out_at)));row.append(assigned);
   if(showActions){
    const td=node("td","qm-row-actions qm-action-column"),tools=node("div","qm-row-tools"),secondary=[];
    if(admin){
     tools.append(button(i.condition==="unverified"?"Verify / Edit":"Edit",()=>catalog(i),true));
     secondary.push([i.active?"Archive":"Restore",()=>void archive(i)]);
     if(canEdit)secondary.push(["History",()=>void history(i)]);
    }else if(i.active&&canEdit){
     if(available(i))tools.append(button("Check Out",()=>transaction(i,"checkout"),true));
     else if(i.status==="checked-out")tools.append(button("Check In",()=>transaction(i,"checkin"),true));
     else if(i.status==="missing")tools.append(button("Mark Found",()=>transaction(i,"found"),true));
     else tools.append(button(i.condition==="unverified"?"Verify":"Condition",()=>transaction(i,"condition"),true));
     if(i.condition!=="unverified"&&(available(i)||i.status==="checked-out"||i.status==="missing"))secondary.push(["Condition",()=>transaction(i,"condition")]);
     if(i.status!=="missing"&&i.condition!=="unverified")secondary.push(["Missing",()=>transaction(i,"missing")]);
     secondary.push(["History",()=>void history(i)]);
    }
    const more=moreMenu(i,secondary);if(more)tools.append(more);td.append(tools);row.append(td);
   }body.append(row);
  }
  table.append(body);return table;
 }
 function render(){
  const all=items.filter(i=>i.active),stats=[["Total records",all.length],["Available",all.filter(available).length],["Checked out",all.filter(i=>i.status==="checked-out").length],["Needs attention",all.filter(attention).length]];
  e("stats").replaceChildren(...stats.map(([label,count])=>{const box=node("div","qm-stat");box.append(node("strong","",String(count)),node("span","",label));return box;}));
  const list=e("list"),rows=filtered();list.replaceChildren();
  if(!rows.length){list.append(node("p","small",items.length?"No equipment matches this filter.":admin?"No equipment added yet. Select Add Equipment to get started.":canAdmin?"No equipment added yet. Select Manage Inventory to get started.":"No equipment added yet. The Quartermaster or an administrator can add equipment."));controls();return;}
  for(const [name,groupItems] of grouped(rows)){
   const group=node("details","qm-group");group.dataset.category=name;group.open=expanded.has(name);
   const summary=node("summary","qm-group-heading");summary.append(node("strong","qm-group-name",name),node("span","qm-group-count",groupItems.length+" item"+(groupItems.length===1?"":"s")));
   const wrap=node("div","qm-table-wrap");wrap.append(makeTable(groupItems));
   summary.addEventListener("click",event=>{
    event.preventDefault();group.open=!group.open;
    if(group.open)expanded.add(name);else{expanded.delete(name);for(const menu of group.querySelectorAll(".qm-more[open]"))menu.open=false;}
    groupControls();
   });
   group.append(summary,wrap);list.append(group);
  }
  controls();
 }
 async function open(){
  if(!getUnit())return;const {u,valid}=ticket();busy=true;ready=false;e("workspace").hidden=true;if(admin)e("add").hidden=true;else e("manage").hidden=true;hideForm();e("history").hidden=true;status("Loading inventory…");controls();
  try{
   const data=await rpc("get_toolbox_quartermaster",u,{p_admin:admin});if(!valid())return;
   if(!data||!Array.isArray(data.items)||!Array.isArray(data.patrols)||typeof data.can_edit!=="boolean"||typeof data.can_admin!=="boolean")throw Error("Invalid response");
   items=data.items;patrols=data.patrols;canEdit=data.can_edit;canAdmin=data.can_admin;ready=true;e("workspace").hidden=false;if(admin)e("add").hidden=!canAdmin;else e("manage").hidden=!canAdmin;
   e("categories").replaceChildren(...[...new Set([...categories,...items.map(i=>i.category)])].sort().map(v=>{const o=node("option");o.value=v;return o;}));
   status("");
  }catch(err){if(valid())fail(err,"Inventory unavailable. Refresh after the database update.");}
  finally{if(valid()){busy=false;if(ready)render();else controls();}}
 }
 function begin(i,act,title){if(!ready||busy)return false;editing=i;action=act;e("form").reset();e("history").hidden=true;e("form-title").textContent=title;e("form").hidden=false;e("condition").value=i?.condition||"good";return true;}
 function focus(target){e("form").scrollIntoView({block:"nearest"});target.focus();}
 function catalog(i=null){
  if(!admin||!canAdmin||!begin(i,"catalog",i?"Edit "+i.name:"Add Equipment"))return;
  e("catalog").hidden=false;e("assignment").hidden=true;e("note-field").hidden=true;e("name").required=true;e("category").required=true;e("name").value=i?.name||"";e("category").value=i?.category||"";e("tag").value=i?.asset_tag||"";e("location").value=i?.storage_location||"";e("save").textContent=i?"Save Changes":"Add Equipment";focus(e("name"));
 }
 function transaction(i,act){
  if(admin||!canEdit||!begin(i,act,(i.condition==="unverified"?"Verify Equipment":actions[act])+" — "+i.name))return;
  e("catalog").hidden=true;e("name").required=false;e("category").required=false;e("note-field").hidden=false;e("assignment").hidden=act!=="checkout";e("patrol").replaceChildren(new Option("Troop",""),...patrols.map(x=>new Option(x.name,x.id)));e("save").textContent=i.condition==="unverified"?"Confirm Condition":actions[act];if(i.condition==="unverified")e("condition").value="";focus(act==="checkout"?e("patrol"):e("condition"));
 }
 async function save(rpcName,args,success){
  const {u,valid}=ticket();busy=true;render();status("Saving…");
  try{
   const updated=await rpc(rpcName,u,args);if(!valid())return;
   if(!updated?.id||!Number.isInteger(updated.version))throw Error("Unconfirmed save");
   items=items.filter(i=>i.id!==updated.id).concat(updated).sort((a,b)=>a.category.localeCompare(b.category)||a.name.localeCompare(b.name)||a.asset_tag.localeCompare(b.asset_tag));
   hideForm();status(success);
  }catch(err){if(valid())fail(err,"Unable to confirm the update. Refresh before retrying.");}
  finally{if(valid()){busy=false;render();}}
 }
 const catalogArgs=(i,activeValue)=>({p_id:i?.id??null,p_name:i?.name??e("name").value.trim(),p_category:i?.category??e("category").value.trim(),p_asset_tag:i?.asset_tag??e("tag").value.trim(),p_storage_location:i?.storage_location??e("location").value.trim(),p_condition:i?.condition??e("condition").value,p_active:activeValue,p_expected_version:i?.version??0});
 e("form").addEventListener("submit",event=>{
  event.preventDefault();if(!ready||busy||!action)return;
  if(action==="catalog"&&admin&&canAdmin){
   const args=catalogArgs(null,editing?.active??true);args.p_id=editing?.id??null;args.p_expected_version=editing?.version??0;
   void save("save_toolbox_quartermaster_item",args,editing?"Equipment updated.":"Equipment added.");
  }else if(!admin&&canEdit&&editing&&actions[action]){
   if(!e("condition").value||e("condition").value==="unverified"){status("Confirm that the equipment exists and choose its actual condition.",true);return;}
   void save("update_toolbox_quartermaster_item",{p_id:editing.id,p_action:action,p_patrol_id:action==="checkout"?e("patrol").value||null:null,p_condition:e("condition").value,p_note:e("note").value,p_expected_version:editing.version},actions[action]+" saved.");
  }
 });
 async function archive(i){if(!admin||!canAdmin||busy)return;if(i.active&&i.status==="checked-out"){status("Check in equipment before archiving.",true);return;}if(!window.confirm((i.active?"Archive ":"Restore ")+i.name+"? Equipment history will be kept."))return;await save("save_toolbox_quartermaster_item",catalogArgs(i,!i.active),i.active?"Equipment archived. Select Archived to view it.":"Equipment restored.");}
 async function history(i){if(!canEdit||busy)return;const {u,valid}=ticket();busy=true;hideForm();e("history").hidden=false;e("history-title").textContent=i.name+" — History";e("history-list").replaceChildren(node("p","small","Loading…"));render();
  try{const data=await rpc("get_toolbox_quartermaster_history",u,{p_id:i.id});if(!valid())return;if(!Array.isArray(data))throw Error();e("history-list").replaceChildren(...data.map(x=>{const b=node("div","qm-history-row");b.append(node("strong","",labels[x.action]||x.action),node("small","",stamp(x.occurred_at)+" · "+x.actor_name));const detail=[x.after_state?.assigned_to,conditions[x.after_state?.condition],x.note].filter(Boolean).join(" · ");if(detail)b.append(node("p","",detail));return b;}));if(!data.length)e("history-list").append(node("p","small","No history."));
  }catch(err){if(valid()){e("history-list").replaceChildren(node("p","small","History unavailable."));fail(err,"Unable to load history.");}}
  finally{if(valid()){busy=false;render();e("history").scrollIntoView({block:"nearest"});}}
 }
 e("refresh").addEventListener("click",()=>{if(!busy)void open();});e("search").addEventListener("input",filterChanged);e("filter").addEventListener("change",filterChanged);
 e("expand-all").addEventListener("click",()=>{if(ready&&!busy)setGroups(true);});e("collapse-all").addEventListener("click",()=>{if(ready&&!busy)setGroups(false);});e("cancel").addEventListener("click",hideForm);e("history-close").addEventListener("click",()=>{e("history").hidden=true;e("history-list").replaceChildren();});
 if(admin)e("add").addEventListener("click",()=>catalog());else e("manage").addEventListener("click",()=>{if(canAdmin&&!busy)manage?.();});
 e("print").addEventListener("click",()=>{
  if(!ready||busy)return;
  const groups=[...e("list").querySelectorAll(".qm-group")],prior=groups.map(group=>group.open);
  // Print all matching records, even when their categories are collapsed.
  for(const group of groups)group.open=true;
  document.body.classList.add("qm-printing");e("shell").classList.add("qm-print-target");
  try{window.print();}
  finally{groups.forEach((group,i)=>{group.open=prior[i];});document.body.classList.remove("qm-printing");e("shell").classList.remove("qm-print-target");}
 });
 return {open,reset,canLeave:()=>!busy,canManageCatalog:()=>ready&&!busy&&canAdmin&&active()};
};
