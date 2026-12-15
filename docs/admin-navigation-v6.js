"use strict";
// Presentation only. The application supplies already-authorized route buttons.
// Remember the single expanded section per account and unit on this device.
(function(root){
 const groups=[["troop","Troop Management","people"],["communication","Communications","chat"],["activities","Activities & Outings","tent"],["advancement","Advancement","award"],["resources","Resource Management","book"],["system","System Administration","settings"]];
 const groupMap={"google-drive-admin-panel":"troop","merit-badge-library-panel":"advancement","system-accounts-panel":"system","roles-permissions-panel":"system","leadership-permissions-panel":"system","admin-panel":"troop","patrol-admin-panel":"troop","appearance-panel":"troop","my-settings-panel":"troop","announcements-admin-panel":"communication","chat-admin-panel":"communication","photos-panel":"communication","calendar-sources-admin-panel":"activities","band-admin-panel":"activities","google-calendar-admin-panel":"activities","scoutbook-calendar-admin-panel":"activities","trip-drive-admin-panel":"activities","attendance-admin-panel":"activities","quartermaster-admin-panel":"activities","scoutbook-admin-panel":"advancement","eagle-admin-panel":"advancement","eagle-resources-admin-panel":"advancement","resource-admin-panel":"resources","bylaws-panel":"resources","electronic-policy-panel":"resources","parent-handbook-panel":"resources","leadership-reports-panel":"resources","packing-admin-panel":"resources","venmo-panel":"resources","backups-panel":"system","system-health-panel":"system","issue-admin-panel":"system"};
 const valid=new Set(groups.map(g=>g[0]));
 function preferenceKey(actor,unit){return "basecamp:admin-navigation:v1:"+encodeURIComponent(unit)+":"+encodeURIComponent(actor);}
 function read(store,key){
  try{const saved=JSON.parse(store.getItem(key));if(Array.isArray(saved))return new Set(saved.filter(x=>valid.has(x)).slice(0,1));}catch{}
  return new Set(["troop"]);
 }
 function save(store,key,expanded){try{store.setItem(key,JSON.stringify([...expanded].filter(g=>valid.has(g)).slice(0,1)));}catch{}}
 function groupFor(panel,tool){if(panel==="leadership-reports-panel"&&tool==="plc")return "troop";return groupMap[panel]||"system";}
 function calendarRoute(panel){return ["band-admin-panel","google-calendar-admin-panel","scoutbook-calendar-admin-panel"].includes(panel);}
 function selected(button,id,tool,annual){
  if(annual&&calendarRoute(id)){
   const nav=button.closest?.("nav"),sources=nav?.querySelector('[data-panel="calendar-sources-admin-panel"][data-tool="sources"]');
   if(sources)return button===sources;
   if(button.dataset.panel==="calendar-sources-admin-panel")return id!=="google-calendar-admin-panel"||!nav?.querySelector('[data-panel="google-calendar-admin-panel"]');
  }
  return button.dataset.panel===id&&(button.dataset.tool||"")===(typeof tool==="string"?tool:"");
 }
 // Explicit accordion behavior also supports browsers without named details groups.
 function onlyOpen(nav,group){
  for(const d of nav.querySelectorAll("details.admin-nav-group"))if(d!==group)d.open=false;
  if(group)group.open=true;
 }
 function mount(nav,{actor,unit,icon,store}){
  if(!actor||!unit)return;
  const buttons=[...nav.querySelectorAll(":scope > button[data-panel]")];
  const key=preferenceKey(actor,unit),expanded=read(store,key),doc=nav.ownerDocument;
  nav.replaceChildren();
  for(const [group,label,symbol] of groups){
   const children=buttons.filter(b=>groupFor(b.dataset.panel,b.dataset.tool)===group);
   if(!children.length)continue;
   const details=doc.createElement("details"),summary=doc.createElement("summary"),caption=doc.createElement("span"),items=doc.createElement("div");
   details.setAttribute("name","basecamp-admin-category");details.className="admin-nav-group";details.dataset.adminGroup=group;summary.className="admin-nav-heading";caption.textContent=label;items.className="admin-nav-items";
   summary.append(icon(symbol),caption);details.append(summary,items);items.append(...children);
   if(group==="troop"){const pending=doc.createElement("span");pending.className="admin-group-pending pending-nav-count";pending.hidden=true;summary.append(pending);}
   details.open=expanded.has(group);
   summary.addEventListener("click",event=>{event.preventDefault();onlyOpen(nav,details.open?null:details);});
   details.addEventListener("toggle",()=>{
    if(!details.isConnected)return;
    if(details.open)onlyOpen(nav,details);
    save(store,key,new Set([...nav.querySelectorAll("details.admin-nav-group[open]")].map(d=>d.dataset.adminGroup)));
   });
   nav.append(details);
  }
 }
 function reveal(nav){const active=nav.querySelector('button[aria-current="page"]');if(active){const group=active.closest("details.admin-nav-group");if(group)onlyOpen(nav,group);}}
 function pending(nav,count){const badge=nav.querySelector(".admin-group-pending");if(!badge)return;badge.hidden=!(count>0);badge.textContent=count>99?"99+":count>0?String(count):"";badge.setAttribute("aria-label",count>0?count+" pending account requests":"");}
 const api={groups,groupFor,calendarRoute,selected,mount,reveal,pending,preferenceKey,read,save};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampAdminNavigation=api;
})(typeof window!=="undefined"?window:globalThis);
