"use strict";
window.createBasecampQuartermaster=function({client,el,message,getUnit,getGeneration,admin,manage}){
 const M=window.BasecampQuartermasterModel,p=admin?"qma":"qm",shell=el(p+"-shell");
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
 const append=(parent,...nodes)=>{parent.append(...nodes);return parent;};
 const opt=(value,label)=>new Option(label,value);
 const statusText=s=>M.statuses[s]||s,conditionText=s=>M.conditions[s]||s;
 const stamp=x=>x?new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeStyle:"short",timeZone:"America/New_York"}).format(new Date(x)):"—";
 const dateOnly=x=>x||"—";
 function mobileMode(){return document.body.classList.contains("mobile-basecamp")||document.documentElement.dataset.mobilePreview==="true";}
 const pretty=x=>String(x||"").replaceAll("-"," ").replace(/^./,s=>s.toUpperCase());
 let seq=0,busy=false,data=null,tab=admin&&!mobileMode()?"Inventory":"Overview",filters={},sort="name",historyFilters={},history=[],historyLoaded=false,historyMore=false,historyAsset="",historyOffset=0;
 const expanded=new Set(),selected=new Set();
 let editorTrail=[],editorLabel="",historyOrigin=null;
 const toolbar=node("div","qm2-toolbar"),heading=node("h2","",admin?"Quartermaster Inventory":"Quartermaster");
 const buttons=node("div","qm2-actions"),nav=node("nav","qm2-tabs"),status=node("p","status"),content=node("div","qm2-content"),editor=node("section","qm2-editor");
 status.id=p+"-status";status.setAttribute("role","status");status.setAttribute("aria-live","polite");
 nav.setAttribute("aria-label","Quartermaster sections");editor.hidden=true;
 function btn(text,fn,primary=false){const b=node("button",primary?"":"secondary",text);b.type="button";if(text==="Print"){b.className+=" output-print-icon";b.title=text;b.setAttribute("aria-label",text);}b.disabled=busy;b.addEventListener("click",()=>{if(!busy)fn();});return b;}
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
 function rootTab(){return admin&&!mobileMode()?"Inventory":"Overview";}
 function parentTab(){return mobileMode()&&["Mobile Bulk Edit","Print Reports","Inventory History"].includes(tab)?"More":rootTab();}
 function pageLabel(t){return ({"Overview":"Quartermaster","Mobile Checkout":"Check Out","Mobile Return":"Return","Mobile Problem":"Report a Problem","Mobile Bulk Edit":"Bulk Edit","Maintenance & Repairs":"Repairs & Missing"})[t]||t;}
 function backTarget(){return !editor.hidden?(editorTrail.at(-1)?.label||pageLabel(tab)):tab==="Inventory History"&&historyOrigin?historyOrigin.label:tab!==rootTab()?pageLabel(parentTab()):null;}
 function syncBack(){if(!admin&&!active())return;const label=backTarget();const b=admin?backButton:el("leadership-center-back-label");if(b)b.textContent="Back to "+(label||(admin?"Quartermaster":"PLC & Leadership"));}
 // Consume the section header's Back before the app leaves Quartermaster.
 // Keep nested editor context; cancelling never submits a transaction.
 function handleBack(){
  if(busy)return true;if(!data)return false;
  if(!editor.hidden){backEditor();return true;}
  if(tab==="Inventory History"&&historyOrigin){const origin=historyOrigin;switchTab(origin.tab,origin.filters);const asset=data.assets.find(a=>a.id===origin.assetId);if(asset)detail(asset);return true;}
  if(tab!==rootTab()){switchTab(parentTab(),{});return true;}return false;
 }
 function clearEditor(){editorTrail=[];editorLabel="";editor.hidden=true;editor.replaceChildren();syncBack();}
 function backEditor(){if(busy)return;const parent=editorTrail.pop();if(!parent){clearEditor();return;}editorLabel=parent.label;editor.replaceChildren(...parent.nodes);editor.hidden=false;syncBack();editor.scrollIntoView({block:"nearest"});}
 function openEditor(label){if(!editor.hidden)editorTrail.push({label:editorLabel,nodes:[...editor.childNodes]});editor.replaceChildren();editorLabel=label;editor.hidden=false;syncBack();}
 function assetHistory(a){historyAsset=a.id;historyFilters={asset:a.id};historyLoaded=false;history=[];historyOffset=0;switchTab("Inventory History",undefined,{tab,filters:{...filters},assetId:a.id,label:a.asset_id+" Details"});}
 function reset(){seq++;busy=false;data=null;tab=admin&&!mobileMode()?"Inventory":"Overview";filters={};historyFilters={};history=[];historyLoaded=false;historyAsset="";historyOffset=0;historyMore=false;historyOrigin=null;selected.clear();expanded.clear();clearEditor();content.replaceChildren();nav.replaceChildren();setStatus("");renderToolbar();}
 function renderToolbar(){
  buttons.replaceChildren();
  if(admin){const b=btn("Back to Quartermaster",()=>{});b.id="qma-back";
   // The existing app attaches its navigation listener after construction. Keep the same node.
   if(backButton){buttons.append(backButton);backButton.disabled=busy;}else{backButton=b;buttons.append(b);}
  }
  if(!mobileMode()){if(data){if(manager()&&tab==="Inventory")buttons.append(btn("Add Equipment",()=>addEquipment(),true));buttons.append(btn("Print",()=>printCurrent()));}buttons.append(btn("Refresh",()=>void open(true)));}else if(!data)buttons.append(btn("Refresh",()=>void open(true)));
  syncBack();
 }
 let backButton=null;
 shell.classList.add("qm2-shell");shell.replaceChildren(append(toolbar,heading,buttons),status,nav,editor,content);
 renderToolbar();
 function refreshTabs(){
  nav.replaceChildren();
  if(mobileMode()){
   if(tab!=="Overview"){const back=btn("Back",()=>handleBack());back.classList.add("qm2-mobile-back");nav.append(back,node("h3","qm2-mobile-page-title",({"Mobile Checkout":"Check Out","Mobile Return":"Return","Mobile Problem":"Report a Problem","Mobile Bulk Edit":"Bulk Edit","Maintenance & Repairs":"Repairs & Missing","Inventory History":"Inventory History"})[tab]||tab));}
   return;
  }
  const tabs=["Overview","Inventory","Check In / Out","Maintenance & Repairs",...(manager()?["Inventory History"]:[])];
  for(const t of tabs){const b=btn(t,()=>switchTab(t));b.setAttribute("aria-current",t===tab?"page":"false");nav.append(b);}
 }
 function switchTab(t,override,origin=null){
  if(!data||busy)return;historyOrigin=origin;clearEditor();selected.clear();if(override)filters=override;tab=t;render();
  if(t==="Inventory History"&&!historyLoaded)void loadHistory();
 }
 async function open(preserve=false){
  if(!getUnit()||busy)return;const t=token();busy=true;clearEditor();data=null;content.replaceChildren();nav.replaceChildren();setStatus("Loading inventory…");renderToolbar();
  try{const d=await rpc("get_toolbox_quartermaster_v2",t.u);if(!t.valid())return;
   if(!d||!Array.isArray(d.assets)||!Array.isArray(d.groups)||!Array.isArray(d.categories)||!["admin","manager","reader"].includes(d.access))throw Error("Unexpected inventory response");
   data=d;if(!preserve||d.summary_only===true){tab=admin&&!mobileMode()?"Inventory":"Overview";filters={};historyOrigin=null;}historyLoaded=false;history=[];historyOffset=0;selected.clear();setStatus(d.summary_only===true?"Read-only inventory summary. Private checkout and repair details are restricted.":"");
  }catch(err){if(t.valid())setStatus(err?.message==="Quartermaster access required"?"You do not have Quartermaster inventory access.":"Inventory is unavailable. Refresh after the database update.",true);}
  finally{if(t.valid()){busy=false;render();if(data&&tab==="Inventory History")void loadHistory();}}
 }
 async function save(name,args,success){
  if(!manager()||busy)return;const t=token();busy=true;setStatus("Saving…");const form=editor.querySelector("form");const controls=[...shell.querySelectorAll("button,input,select,textarea")].filter(x=>!x.disabled);controls.forEach(x=>x.disabled=true);
  try{
   await rpc(name,t.u,args);if(!t.valid())return;
   const d=await rpc("get_toolbox_quartermaster_v2",t.u);if(!t.valid())return;data=d;selected.clear();history=[];historyLoaded=false;historyOffset=0;clearEditor();if(mobileMode()&&["Mobile Checkout","Mobile Return","Mobile Problem","Mobile Bulk Edit"].includes(tab))tab="Overview";setStatus(success);
  }catch(err){if(t.valid())setStatus((err?.message||"Unable to confirm the update")+". Refresh before retrying if equipment changed.",true);}
  finally{if(t.valid()){busy=false;controls.forEach(x=>x.disabled=false);render();if(tab==="Inventory History")void loadHistory();}}
 }
 function render(){
  const mobile=mobileMode();shell.classList.toggle("qm2-mobile",mobile);
  if(data&&(!mobile&&["More","Print Reports","Mobile Checkout","Mobile Return","Mobile Problem","Mobile Bulk Edit"].includes(tab)||!manager()&&["Mobile Checkout","Mobile Return","Mobile Problem","Mobile Bulk Edit","Inventory History"].includes(tab))){tab="Overview";historyOrigin=null;clearEditor();selected.clear();filters={};}
  renderToolbar();if(!data){nav.replaceChildren();return;}refreshTabs();content.replaceChildren();
  if(mobile){
   if(tab==="Overview")mobileHome();else if(tab==="Inventory")mobileInventory();else if(tab==="More")mobileMore();else if(tab==="Print Reports")mobileReports();else if(tab==="Mobile Checkout")mobilePick("checkout");else if(tab==="Mobile Return")mobilePick("return");else if(tab==="Mobile Problem")mobilePick("problem");else if(tab==="Mobile Bulk Edit")mobilePick("bulk");else if(tab==="Maintenance & Repairs")maintenance();else if(tab==="Check In / Out")checkoutView();else historyView();
   return;
  }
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
 // Mobile uses task-based screens, not the desktop's simultaneous management controls.
 function mobileIcon(name){
  const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),path=document.createElementNS(ns,"path");
  const d={inventory:"M4 4h16v16H4z M4 9h16 M9 4v5 M9 14h6",checkout:"M3 12h13 M11 7l5 5-5 5 M19 4v16",return:"M21 12H8 M13 7l-5 5 5 5 M5 4v16",problem:"M12 3 2 20h20L12 3z M12 9v5 M12 17h.01",more:"M5 12h.01 M12 12h.01 M19 12h.01"};
  svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width",name==="more"?"4":"1.8");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");path.setAttribute("d",d[name]||d.more);svg.append(path);return svg;
 }
 function mobileTile(title,description,tone,icon,fn){
  const b=btn("",fn);b.classList.add("qm2-mobile-tile","qm2-tone-"+tone);b.setAttribute("aria-label",title);
  b.append(mobileIcon(icon),append(node("span","qm2-mobile-tile-copy"),node("strong","",title),node("small","",description)),node("span","qm2-chevron","›"));return b;
 }
 function mobileMenuButton(title,description,fn){
  const b=btn("",fn);b.classList.add("qm2-mobile-menu-button");b.setAttribute("aria-label",title);b.append(append(node("span","qm2-mobile-tile-copy"),node("strong","",title),node("small","",description)),node("span","qm2-chevron","›"));return b;
 }
 function mobileAttention(title,count,tone,fn){
  const b=btn("",fn);b.classList.add("qm2-mobile-attention","qm2-tone-"+tone);b.setAttribute("aria-label",title+": "+count);b.append(node("span","",title),node("strong","qm2-attention-count",count),node("span","qm2-chevron","›"));return b;
 }
 function mobileHome(){
  const c=M.totals(data.assets),stats=node("div","qm2-stats qm2-mobile-stats");
  for(const [key,title] of [["total","Total Equipment"],["available","Available"],["checked-out","Checked Out"],["needs-repair","Needs Repair"]]){
   const b=btn("",()=>switchTab("Inventory",key==="total"?{}:{status:key}));b.classList.add("qm2-stat","qm2-tone-"+key);b.append(node("strong","",c[key]),node("span","",title));stats.append(b);
  }
  const tasks=node("div","qm2-mobile-tasks"),browse=mobileTile("View Inventory","Browse and search gear","activity","inventory",()=>switchTab("Inventory",{}));browse.classList.add("qm2-mobile-inventory-tile");tasks.append(browse);
  if(manager())tasks.append(mobileTile("Check Out","Select gear to issue","checked-out","checkout",()=>switchTab("Mobile Checkout",{})),mobileTile("Return","Receive gear back","available","return",()=>switchTab("Mobile Return",{})),mobileTile("Report a Problem","Damage or missing gear","needs-repair","problem",()=>switchTab("Mobile Problem",{})));
  tasks.append(mobileTile("More","Reports and inventory tools","activity","more",()=>switchTab("More",{})));
  const attention=node("section","qm2-mobile-attention-card");attention.append(node("h3","","Needs attention"),
   mobileAttention("Overdue returns",data.assets.filter(a=>M.overdue(a)).length,"overdue",()=>switchTab("Inventory",{status:"checked-out",overdue:true})),
   mobileAttention("Equipment needing repair",c["needs-repair"],"needs-repair",()=>switchTab("Inventory",{status:"needs-repair"})),
   mobileAttention("Missing equipment",c.missing,"missing",()=>switchTab("Inventory",{status:"missing"})));
  content.append(stats,tasks,attention);
 }
 function mobileMore(){
  const list=node("div","qm2-mobile-menu");
  if(manager()){
   list.append(mobileMenuButton("Add Equipment","Add individual items or several identical items",()=>addEquipment()),mobileMenuButton("Bulk Edit","Select equipment and update shared fields",()=>switchTab("Mobile Bulk Edit",{})),mobileMenuButton("Verify Inventory","Review physical equipment and condition",()=>verifyInventory()),mobileMenuButton("Inventory History","View previous inventory transactions",()=>switchTab("Inventory History",{})));
   if(data.suggestions?.length)list.append(mobileMenuButton("Verify Starter Suggestions","Review "+data.suggestions.length+" unconfirmed suggestions",suggestions));
  }
  if(isAdmin())list.append(mobileMenuButton("Manage Categories","Add, reorder or archive categories",categories));
  list.append(mobileMenuButton("Print Reports","Inventory, loans, repairs and history",()=>switchTab("Print Reports",{})),mobileMenuButton("Refresh Inventory","Reload the current inventory",()=>void open(true)));content.append(list);
 }
 function mobileReports(){
  const list=node("div","qm2-mobile-menu");
  list.append(mobileMenuButton("Active Inventory","Print all active equipment",()=>printCurrent("Overview",{})),mobileMenuButton("Checked-out Equipment","Print outstanding loans",()=>printCurrent("Check In / Out",{})),mobileMenuButton("Maintenance & Repairs","Print repairs and missing items",()=>printCurrent("Maintenance & Repairs",{})));
  if(manager())list.append(mobileMenuButton("Inventory History","Filter history and print matching records",()=>{historyAsset="";historyFilters={};historyLoaded=false;history=[];historyOffset=0;switchTab("Inventory History",{},{tab,filters:{...filters},label:"Print Reports"});}));
  content.append(list);
 }
 function mobileSearch(value,onChange){
  const q=input("search",value);q.placeholder="Equipment name or asset ID";q.addEventListener("input",()=>onChange(q.value));return field("Search",q);
 }
 function mobileGroup(g,rows,body,open=true){
  const d=node("details","qm2-mobile-group"),s=node("summary","qm2-mobile-group-title");
  s.append(append(node("span","qm2-mobile-tile-copy"),node("strong","",g.name),node("small","",data.categories.find(c=>c.id===g.category_id)?.name||"")),node("span","qm2-mobile-group-count",rows.length+" item"+(rows.length===1?"":"s")));d.open=open;d.append(s,body);return d;
 }
 function mobileAssetLink(a){
  const b=btn("",()=>detail(a));b.classList.add("qm2-mobile-asset-link");b.setAttribute("aria-label",assetLabel(a));
  const meta=[conditionText(a.condition),a.checkout?.recipient_name,M.overdue(a)?"Overdue":""].filter(Boolean).join(" · ");
  b.append(append(node("span","qm2-mobile-tile-copy"),node("strong","",a.asset_id),node("small","",meta)),badge(a.status),node("span","qm2-chevron","›"));return b;
 }
 function mobileInventory(){
  const list=node("div","qm2-mobile-groups"),count=node("p","small qm2-mobile-result-count");
  const filterGrid=node("div","qm2-fields"),extra=node("details","qm2-mobile-extra");
  const f=(key,label,options)=>{const n=select(options,filters[key]||"");n.addEventListener("change",()=>{filters[key]=n.value;draw();});return field(label,n);};
  const q=mobileSearch(filters.q||"",v=>{filters.q=v;draw();});
  const statusField=f("status","Status",[["","All Active Equipment"],...Object.entries(M.statuses)]);
  const order=select([["name","Equipment A–Z"],["-name","Equipment Z–A"],["-total","Total: high to low"],["-available","Available: high to low"],["-checked-out","Checked out: high to low"],["-needs-repair","Repair: high to low"],["-missing","Missing: high to low"]],sort);order.addEventListener("change",()=>{sort=order.value;draw();});
  const overdue=checkbox(!!filters.overdue);overdue.addEventListener("change",()=>{filters.overdue=overdue.checked;draw();});
  filterGrid.append(f("category","Category",categoryOptions()),f("condition","Condition",[["","All conditions"],...Object.entries(M.conditions)]),f("patrol","Patrol assignment",patrolOptions()),f("recipient","Checked out to",recipientOptions()),f("event","Associated event",eventOptions()),field("Overdue returns only",overdue),field("Sort",order));
  extra.open=Object.keys(filters).some(k=>!["q","status"].includes(k)&&filters[k]);
  extra.append(node("summary","","Filters & sorting"),filterGrid,append(node("div","qm2-actions"),btn("Clear Filters",()=>switchTab("Inventory",{})),btn("Print",()=>printCurrent())));
  function draw(){
   const rows=M.filter(data,filters);count.textContent=rows.length+" matching equipment records";list.replaceChildren();
   for(const {group:g,assets} of M.groupRows(data,rows,sort)){
    const body=node("div","qm2-mobile-group-body");for(const a of assets)body.append(mobileAssetLink(a));
    if(manager()){const tools=node("details","qm2-mobile-extra qm2-mobile-group-tools");tools.append(node("summary","","Group tools"),append(node("div","qm2-actions"),btn("Add more",()=>addEquipment(g)),btn("Edit group",()=>editGroup(g))));body.append(tools);}
    const d=mobileGroup(g,assets,body,expanded.has(g.id)||!!filters.q||!!filters.status||rows.length<=8);d.addEventListener("toggle",()=>{if(d.open)expanded.add(g.id);else expanded.delete(g.id);});list.append(d);
   }
   if(!rows.length)list.append(node("p","qm2-section-empty small","No equipment matches these filters."));
  }
  content.append(q,statusField,extra,count,list);draw();
 }
 function mobilePick(action){
  if(!manager())return;
  const info={checkout:["Select available equipment","Choose the items you want to issue.","Continue to checkout","No available equipment matches."],return:["Select checked-out equipment","Choose the items being returned.","Continue to return","No checked-out equipment matches."],problem:["Select equipment","Choose one item to report damage or loss.",null,"No equipment matches."],bulk:["Select equipment","Choose the records to update together.","Continue to bulk edit","No active equipment matches."]}[action];
  const list=node("div","qm2-mobile-groups"),count=node("p","small qm2-mobile-result-count"),footer=node("div","qm2-mobile-selection-bar"),selection=node("strong",""),next=info[2]?btn(info[2],()=>{const rows=data.assets.filter(a=>selected.has(a.id)&&eligible(a));if(action==="bulk")bulkEdit();else transaction(action,rows);},true):null;
  const eligible=a=>action==="checkout"?M.eligible(a):action==="return"?a.status==="checked-out":action==="problem"?M.active(a)&&a.status!=="missing":M.active(a);
  let search="";
  function update(){selection.textContent=selected.size+" selected";if(next){next.disabled=busy||selected.size===0||selected.size>200;}}
  function draw(){
   const rows=M.filter(data,{q:search}).filter(eligible);count.textContent=rows.length+" matching equipment records";list.replaceChildren();
   for(const {group:g,assets} of M.groupRows(data,rows)){
    const body=node("div","qm2-mobile-group-body");
    for(const a of assets){
     const meta=[conditionText(a.condition),a.checkout?.recipient_name,M.overdue(a)?"Overdue":""].filter(Boolean).join(" · ");
     if(action==="problem"){const b=btn("",()=>mobileProblemChoices(a));b.classList.add("qm2-mobile-asset-link");b.setAttribute("aria-label",assetLabel(a));b.append(append(node("span","qm2-mobile-tile-copy"),node("strong","",a.asset_id),node("small","",meta)),badge(a.status),node("span","qm2-chevron","›"));body.append(b);continue;}
     const ck=checkbox(selected.has(a.id));ck.setAttribute("aria-label","Select "+a.asset_id);
     ck.addEventListener("change",()=>{if(ck.checked&&selected.size>=200){ck.checked=false;setStatus("Select at most 200 records per transaction.",true);return;}if(ck.checked)selected.add(a.id);else selected.delete(a.id);setStatus("");update();});
     body.append(append(node("label","qm2-mobile-choice"),ck,append(node("span","qm2-mobile-tile-copy"),node("strong","",a.asset_id),node("small","",meta)),badge(a.status)));
    }
    list.append(mobileGroup(g,assets,body,!!search||rows.length<=20||assets.some(a=>selected.has(a.id))));
   }
   if(!rows.length)list.append(node("p","qm2-section-empty small",info[3]));update();
  }
  const q=mobileSearch("",v=>{search=v;draw();});
  content.append(node("h3","",info[0]),node("p","small",info[1]),q,count,list);
  if(next){footer.append(selection,btn("Clear selection",()=>{selected.clear();draw();}),next);content.append(footer);}
  draw();
 }
 function mobileProblemChoices(a){
  if(!manager()||!M.active(a))return;openEditor("Problem Options");
  editor.append(append(node("div","qm2-toolbar"),node("h3","","Report a Problem"),btn("Cancel",backEditor)),node("p","",assetLabel(a)),badge(a.status));
  const list=node("div","qm2-mobile-menu");
  if(a.status==="checked-out")list.append(mobileMenuButton("Return damaged equipment","Record its condition and send it to repair",()=>transaction("return",[a],{needsRepair:true})));
  if(["available","needs-repair"].includes(a.status))list.append(mobileMenuButton(a.status==="needs-repair"?"Update repair":"Needs repair","Describe the damage or fault",()=>transaction("repair",[a])));
  if(a.status!=="missing")list.append(mobileMenuButton("Mark Missing","Record equipment that cannot be located",()=>transaction("missing",[a])));
  if(a.status==="missing")list.append(mobileMenuButton("Mark Found","Record the recovered equipment condition",()=>transaction("found",[a])));
  editor.append(list);editor.scrollIntoView({block:"nearest"});
 }
 function mobileAssetDetail(a,pairs){
  const actions=node("div","qm2-mobile-menu"),extra=node("details","qm2-mobile-extra"),tools=node("div","qm2-mobile-menu");
  if(manager()&&M.active(a)){
   if(a.status==="available"&&M.eligible(a))actions.append(mobileMenuButton("Check Out","Issue this equipment",()=>transaction("checkout",[a])));
   if(a.status==="checked-out")actions.append(mobileMenuButton("Return","Record condition on return",()=>transaction("return",[a])));
   if(a.status==="missing")actions.append(mobileMenuButton("Mark Found","Record recovered equipment",()=>transaction("found",[a])));
   if(a.status==="needs-repair")actions.append(mobileMenuButton("Complete Repair","Record the repaired condition",()=>transaction("complete-repair",[a])));
   if(a.status!=="missing")actions.append(mobileMenuButton("Report a Problem","Damage or loss",()=>mobileProblemChoices(a)));
   tools.append(mobileMenuButton("Edit equipment","Update equipment information",()=>editAsset(a)));
   if(a.status==="available"||a.status==="needs-repair")tools.append(mobileMenuButton("Inspect condition","Record a physical inspection",()=>verifyInventory([a])));
   if(isAdmin()&&a.status!=="checked-out")tools.append(mobileMenuButton("Retire","Permanently retire this equipment",()=>transaction("retire",[a])));
  }
  if(manager())tools.append(mobileMenuButton("History","View this item's history",()=>assetHistory(a)));
  const main=new Set(["Condition","Permanent assignment","Checked out to","Expected return","Reported issue","Assigned to repair"]),dl=node("dl","qm2-detail"),more=node("dl","qm2-detail");
  for(const [k,v] of pairs)(main.has(k)?dl:more).append(node("dt","",k),node("dd","",v||"—"));
  extra.append(node("summary","","Equipment details & more"),more,tools);editor.append(dl,actions,extra);editor.scrollIntoView({block:"nearest"});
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
  openEditor(title);const f=node("form","qm2-form"),h=node("div","qm2-toolbar"),grid=node("div","qm2-fields"),saveBtn=node("button","",submitLabel);saveBtn.type="submit";
  h.append(node("h3","",title),btn("Cancel",backEditor));grid.append(...fields);f.append(h,grid,saveBtn);f.addEventListener("submit",e=>{e.preventDefault();if(!busy)onSubmit();});editor.append(f);editor.scrollIntoView({block:"nearest"});return {f,grid,saveBtn};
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
  clearEditor();openEditor(a.asset_id+" Details");const h=node("div","qm2-toolbar"),actions=node("div","qm2-actions");h.append(node("h3","",assetLabel(a)),btn("Close",backEditor));editor.append(h,badge(a.status));
  const dl=node("dl","qm2-detail");const g=group(a);
  const pairs=[["Category",cat(a).name],["Brand",g.brand],["Model",g.model],["Description",g.description],["Group notes",g.notes],["Condition",conditionText(a.condition)],["Permanent assignment",patrolName(a)],["Purchase date",a.purchase_date],["Replacement value",a.replacement_value!=null?"$"+Number(a.replacement_value).toFixed(2):""],["Missing parts",a.missing_parts],["Notes",a.notes],["Last checkout",stamp(a.last_checkout_at)],["Last inspection",stamp(a.last_inspection_at)],["Last maintenance",stamp(a.last_maintenance_at)]];
  if(a.checkout)pairs.push(["Checked out to",a.checkout.recipient_name],["Associated event",a.checkout.event_title],["Checkout date",stamp(a.checkout.checkout_at)],["Expected return",a.checkout.expected_return||"Not recorded (legacy)"]);
  if(a.repair)pairs.push(["Reported issue",a.repair.issue],["Reported",stamp(a.repair.reported_at)],["Reported by",a.repair.reported_by_name||a.repair.reported_by],["Assigned to repair",a.repair.assigned_name],["Repair notes",a.repair.repair_notes],["Repair cost",a.repair.cost]);
  if(mobileMode()){mobileAssetDetail(a,pairs);return;}
  for(const [k,v] of pairs)dl.append(node("dt","",k),node("dd","",v||"—"));editor.append(dl);
  if(manager()){actions.append(btn("History",()=>assetHistory(a)));if(a.status!=="retired"){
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
 function transaction(action,rows,options={}){
  if(!manager()||!rows.length)return;if(rows.length>200){setStatus("Select at most 200 records per transaction.",true);return;}
  const mobile=mobileMode(),fields=[node("p","qm2-wide",rows.map(assetLabel).join("; "))],f={},per=[],optional=[],conditionFields=[];
  const note=area(),event=select([["","No event"],...(data.events||[]).map(e=>[e.key,e.title+" · "+M.easternDate(new Date(e.starts_at))])]),due=input("date","",true);
  if(action==="checkout"){
   const kind=select([["patrol","Patrol"],["scout","Scout"],["leader","Adult leader"],["event","Troop activity or event"]],"patrol"),recipient=select([]);
   function fill(){const k=kind.value;const opts=k==="patrol"?data.patrols.map(x=>[x.id,x.name]):k==="event"?(data.events||[]).map(x=>[x.key,x.title]):data.members.filter(x=>x.type===(k==="scout"?"youth":"adult")).map(x=>[x.id,x.name]);recipient.replaceChildren(opt("","Select recipient"),...opts.map(([v,l])=>opt(v,l)));recipient.required=true;event.disabled=k==="event";}
   kind.addEventListener("change",fill);fill();const checkoutAt=input("datetime-local");if(mobile){fields.push(field("Checked out to type",kind),field("Recipient",recipient),field("Expected return date",due));optional.push(field("Associated event (optional)",event),field("Checkout date/time (local; blank = now)",checkoutAt));}else fields.push(field("Checked out to type",kind),field("Recipient",recipient),field("Associated event (optional)",event),field("Checkout date/time (local; blank = now)",checkoutAt),field("Expected return date",due));
   Object.assign(f,{kind,recipient,event,due,checkoutAt});
  }
  if(["return","found","complete-repair","checkout"].includes(action)){
   for(const a of rows){const c=select([["","Select condition"],...Object.entries(M.conditions)],action==="checkout"?a.condition:""),parts=area(a.missing_parts),needs=checkbox(!!options.needsRepair),n=area();c.required=true;
    const wrap=append(node("fieldset","qm2-fields qm2-wide"),node("legend","",assetLabel(a)),field("Condition",c));
    if(action!=="checkout"){
     if(mobile){if(action!=="complete-repair")wrap.append(field("Needs repair",needs));const details=node("details","qm2-mobile-extra qm2-wide");details.append(node("summary","","Missing parts & notes"),field("Missing parts",parts),field("Equipment notes for this transaction",n));wrap.append(details);}
     else{wrap.append(field("Missing parts",parts),field("Equipment notes for this transaction",n));if(action!=="complete-repair")wrap.append(field("Needs repair",needs));}
    }
    per.push({a,c,parts,needs,n});if(mobile&&action==="checkout")conditionFields.push(wrap);else fields.push(wrap);
   }
  }
  if(action==="return"){f.returnAt=input("datetime-local");(mobile?optional:fields).push(field("Return date/time (local; blank = now)",f.returnAt));}
  if(action==="repair"){const a=rows[0],issue=area(a.repair?.issue||""),assigned=select([["","Unassigned"],...(data.members||[]).map(m=>[m.id,m.name])],a.repair?.assigned_to||""),cost=input("number",a.repair?.cost);issue.required=true;cost.min="0";cost.step=".01";note.value=a.repair?.repair_notes||"";fields.push(field("Reported issue",issue));(mobile?optional:fields).push(field("Assigned to (optional)",assigned),field("Repair cost ($, optional)",cost));Object.assign(f,{issue,assigned,cost});}
  if(action==="complete-repair"){f.cost=input("number",rows[0].repair?.cost);f.cost.min="0";f.cost.step=".01";fields.push(field("Repair cost ($, optional)",f.cost));note.value=rows[0].repair?.repair_notes||"";}
  const noteField=field(action==="repair"||action==="complete-repair"?"Repair notes":"Transaction notes",note);if(mobile){if(conditionFields.length){const c=node("details","qm2-mobile-extra qm2-wide");c.append(node("summary","","Review checkout conditions"),...conditionFields);fields.push(c);}if(action==="missing")fields.push(noteField);else optional.push(noteField);if(optional.length){const extra=node("details","qm2-mobile-extra qm2-wide");extra.append(node("summary","","Optional details"),...optional);fields.push(extra);}}else fields.push(noteField);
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
  if(!manager())return;openEditor("Starter Suggestions");editor.append(append(node("div","qm2-toolbar"),node("h3","","Starter suggestions"),btn("Close",backEditor)),node("p","small","These are suggestions, not confirmed troop inventory. Verify the actual quantity or dismiss the suggestion."));
  for(const x of data.suggestions||[])editor.append(append(node("div","qm2-line"),node("strong","",x.name),btn("Verify / Add",()=>addEquipment(null,x),true),btn("Dismiss",()=>{if(window.confirm("Dismiss "+x.name+"? No active equipment will be created."))void save("dismiss_toolbox_qm_suggestion",{p_id:x.id},"Suggestion dismissed.");})));
  editor.scrollIntoView({block:"nearest"});
 }
 function categories(){
  if(!isAdmin())return;openEditor("Equipment Categories");editor.append(append(node("div","qm2-toolbar"),node("h3","","Equipment Categories"),btn("Add Category",()=>categoryForm(),true),btn("Close",backEditor)));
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
  if(mobileMode()){const extra=node("details","qm2-mobile-extra");extra.append(node("summary","","History filters"),bar);content.append(extra,btn("Print",()=>printCurrent()),list);}else content.append(bar,list);draw();if(historyMore)content.append(btn("Load Earlier History",()=>void loadHistory(true)));
 }
 function printCurrent(reportTab=tab,reportFilters=filters){
  const tab=reportTab,filters=reportFilters;if(!data||busy)return;const report=node("section","qm2-print-report");const title=tab==="Inventory"?"Inventory"+(Object.values(filters).some(Boolean)?" — Filtered":" — Active"):tab==="Inventory History"?"Inventory History":tab==="Maintenance & Repairs"?"Maintenance & Repairs":tab==="Check In / Out"?"Checked-out Equipment":"Active Inventory";
  report.append(node("h1","",data.unit||"Unit"),node("h2","",title),node("p","", "Report date: "+M.easternDate()));
  const table=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");
  const hist=tab==="Inventory History";const cols=hist?["Date/time","Asset","Transaction","Account","Details"]:["Equipment","Asset ID","Category","Status","Condition","Permanent assignment","Checked out to","Event","Due date"];
  for(const c of cols){const th=node("th","",c);th.scope="col";tr.append(th);}head.append(tr);table.append(head,body);
  let rows=tab==="Inventory"?M.filter(data,filters):tab==="Maintenance & Repairs"?data.assets.filter(a=>["needs-repair","missing"].includes(a.status)):tab==="Check In / Out"?data.assets.filter(a=>a.status==="checked-out"):data.assets.filter(M.active);
  if(hist){if(historyMore&&!window.confirm("Print the matching history loaded so far? Load earlier history first to include older transactions."))return;rows=history;}
  for(const a of rows){const row=node("tr");const vals=hist?[stamp(a.occurred_at),data.assets.find(x=>x.id===a.asset_uuid)?.asset_id||"",pretty(a.action),a.actor_name,[a.before_state?.status&&a.before_state.status!==a.after_state?.status?statusText(a.before_state.status)+" → "+statusText(a.after_state.status):"",a.before_state?.condition&&a.before_state.condition!==a.after_state?.condition?conditionText(a.before_state.condition)+" → "+conditionText(a.after_state.condition):"",a.details?.checkout?.recipient_name,a.details?.checkout?.event_title,a.details?.repair?.issue,a.details?.note].filter(Boolean).join(" · ")]:[group(a).name,a.asset_id,cat(a).name,statusText(a.status),conditionText(a.condition),patrolName(a),a.checkout?.recipient_name,a.checkout?.event_title,a.checkout?.expected_return];for(const v of vals)row.append(node("td","",v||"—"));body.append(row);}
  report.append(table);document.body.append(report);document.body.classList.add("qm2-printing");try{window.print();}finally{document.body.classList.remove("qm2-printing");report.remove();}
 }
 return {open,reset,handleBack,canLeave:()=>!busy,canManageCatalog:()=>manager()&&!busy&&active()};
};
