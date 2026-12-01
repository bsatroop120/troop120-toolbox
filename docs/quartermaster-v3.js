"use strict";
window.createBasecampQuartermaster=function({client,el,message,getUnit,getGeneration,admin,manage}){
 const p=admin?"qma":"qm",e=id=>el(p+"-"+id);
 const categories=["Tents & Shelter","Chuck Boxes","Cooking","Water & Cleanup","Lighting","Tools","Safety","Storage & Transport","Camping Gear","Other"];
 const conditions={good:"Good",fair:"Fair",repair:"Needs repair",unusable:"Unusable",unverified:"Not verified"};
 const actions={checkout:"Check Out",checkin:"Check In",condition:"Update Condition",missing:"Mark Missing",found:"Mark Found"};
 const labels={added:"Added",edited:"Edited",archived:"Archived",restored:"Restored",checkout:"Checked out",checkin:"Checked in",condition:"Condition updated",missing:"Marked missing",found:"Found"};
 let seq=0,busy=false,ready=false,items=[],patrols=[],canEdit=false,canAdmin=false,editing=null,action=null;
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
 function controls(){e("refresh").disabled=busy;e("print").disabled=busy||!ready;e("save").disabled=busy||!ready;e("cancel").disabled=busy;if(admin)e("add").disabled=busy||!ready;}
 function hideForm(){editing=null;action=null;e("form").hidden=true;e("form").reset();}
 function reset(){seq++;busy=false;ready=false;items=[];patrols=[];canEdit=false;canAdmin=false;hideForm();e("workspace").hidden=true;e("history").hidden=true;e("history-list").replaceChildren();e("list").replaceChildren();e("stats").replaceChildren();e("search").value="";e("filter").value="";if(admin)e("add").hidden=true;else e("manage").hidden=true;status("");controls();}
 function filtered(){
  const q=e("search").value.trim().toLowerCase(),f=e("filter").value;
  return items.filter(i=> (i.active||f==="archived")&&(f!=="archived"||!i.active)&&(!f||f==="archived"||f==="ready"&&available(i)||f==="checked-out"&&i.status==="checked-out"||f==="attention"&&attention(i)||f==="unverified"&&i.condition==="unverified")&&(!q||[i.name,i.category,i.asset_tag,i.storage_location,i.assigned_to].join(" ").toLowerCase().includes(q)));
 }
 function render(){
  const all=items.filter(i=>i.active),stats=[["Total records",all.length],["Available",all.filter(available).length],["Checked out",all.filter(i=>i.status==="checked-out").length],["Needs attention",all.filter(attention).length]];
  e("stats").replaceChildren(...stats.map(([label,count])=>{const box=node("div","qm-stat");box.append(node("strong","",String(count)),node("span","",label));return box;}));
  const list=e("list"),rows=filtered();list.replaceChildren();
  if(!rows.length){list.append(node("p","small",items.length?"No equipment matches this filter.":admin?"No equipment added yet. Select Add Equipment to get started.":canAdmin?"No equipment added yet. Select Manage Inventory to get started.":"No equipment added yet. The Quartermaster or an administrator can add equipment."));controls();return;}
  const table=node("table","qm-table"),head=node("thead"),tr=node("tr");
  for(const name of ["Equipment","Condition","Status","Assigned to",...(admin||canEdit?["Actions"]:[])])tr.append(node("th","",name));
  head.append(tr);table.append(head);const body=node("tbody");
  for(const i of rows){
   const row=node("tr"),name=node("td","qm-item-name");name.append(node("strong","",i.name),node("small","",[i.category,i.asset_tag,i.storage_location].filter(Boolean).join(" · ")));row.append(name);
   const c=node("td");c.append(node("span","qm-state"+(attention(i)?" qm-warning":""),conditions[i.condition]||i.condition));row.append(c);
   const s=node("td");s.append(node("span","qm-state"+(attention(i)?" qm-warning":available(i)?" qm-ready":""),state(i)));row.append(s);
   const assigned=node("td","",i.assigned_to||"—");if(i.checked_out_at)assigned.append(node("small","",stamp(i.checked_out_at)));row.append(assigned);
   if(admin||canEdit){
    const td=node("td","qm-row-actions");
    if(admin){td.append(button(i.condition==="unverified"?"Verify / Edit":"Edit",()=>catalog(i),true));td.append(button(i.active?"Archive":"Restore",()=>void archive(i)));if(canEdit)td.append(button("History",()=>void history(i)));}
    else if(i.active&&canEdit){
     if(available(i))td.append(button("Check Out",()=>transaction(i,"checkout"),true));
     if(i.status==="checked-out")td.append(button("Check In",()=>transaction(i,"checkin"),true));
     if(i.status==="missing")td.append(button("Mark Found",()=>transaction(i,"found"),true));
     td.append(button(i.condition==="unverified"?"Verify":"Condition",()=>transaction(i,"condition"),i.condition==="unverified"));
     if(i.status!=="missing"&&i.condition!=="unverified")td.append(button("Missing",()=>transaction(i,"missing")));
     td.append(button("History",()=>void history(i)));
    }row.append(td);
   }body.append(row);
  }table.append(body);list.append(table);controls();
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
 e("refresh").addEventListener("click",()=>{if(!busy)void open();});e("search").addEventListener("input",()=>{if(ready)render();});e("filter").addEventListener("change",()=>{if(ready)render();});e("cancel").addEventListener("click",hideForm);e("history-close").addEventListener("click",()=>{e("history").hidden=true;e("history-list").replaceChildren();});
 if(admin)e("add").addEventListener("click",()=>catalog());else e("manage").addEventListener("click",()=>{if(canAdmin&&!busy)manage?.();});
 e("print").addEventListener("click",()=>{if(!ready||busy)return;document.body.classList.add("qm-printing");e("shell").classList.add("qm-print-target");try{window.print();}finally{document.body.classList.remove("qm-printing");e("shell").classList.remove("qm-print-target");}});
 return {open,reset,canLeave:()=>!busy,canManageCatalog:()=>ready&&!busy&&canAdmin&&active()};
};
