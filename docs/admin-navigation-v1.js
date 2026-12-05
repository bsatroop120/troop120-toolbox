"use strict";
// Presentation only. The application supplies already-authorized route buttons.
// Remember only expanded section names, per account and unit on this device.
(function(root){
 const groups=[["troop","Troop Management","people"],["communication","Communications","chat"],["activities","Activities & Outings","tent"],["advancement","Advancement","award"],["resources","Resource Management","book"],["system","System Administration","settings"]];
 const groupMap={"admin-panel":"troop","patrol-admin-panel":"troop","appearance-panel":"troop","announcements-admin-panel":"communication","chat-admin-panel":"communication","photos-panel":"communication","calendar-sources-admin-panel":"activities","band-admin-panel":"activities","google-calendar-admin-panel":"activities","scoutbook-calendar-admin-panel":"activities","trip-drive-admin-panel":"activities","attendance-admin-panel":"activities","quartermaster-admin-panel":"activities","scoutbook-admin-panel":"advancement","eagle-admin-panel":"advancement","eagle-resources-admin-panel":"advancement","resource-admin-panel":"resources","bylaws-panel":"resources","electronic-policy-panel":"resources","parent-handbook-panel":"resources","leadership-reports-panel":"resources","packing-admin-panel":"resources","venmo-panel":"resources","backups-panel":"system","issue-admin-panel":"system"};
 const valid=new Set(groups.map(g=>g[0]));
 function preferenceKey(actor,unit){return "basecamp:admin-navigation:v1:"+encodeURIComponent(unit)+":"+encodeURIComponent(actor);}
 function read(store,key){
  try{const saved=JSON.parse(store.getItem(key));if(Array.isArray(saved))return new Set(saved.filter(x=>valid.has(x)));}catch{}
  return new Set(["troop"]);
 }
 function save(store,key,expanded){try{store.setItem(key,JSON.stringify(groups.map(g=>g[0]).filter(g=>expanded.has(g))));}catch{}}
 function groupFor(panel){return groupMap[panel]||"system";}
 function calendarRoute(panel){return ["band-admin-panel","google-calendar-admin-panel","scoutbook-calendar-admin-panel"].includes(panel);}
 function selected(button,id,tool,annual){
  if(button.dataset.panel==="calendar-sources-admin-panel"&&annual&&calendarRoute(id))return true;
  return button.dataset.panel===id&&(button.dataset.tool||"")===(typeof tool==="string"?tool:"");
 }
 function mount(nav,{actor,unit,icon,store}){
  if(!actor||!unit)return;
  const buttons=[...nav.querySelectorAll(":scope > button[data-panel]")];
  const key=preferenceKey(actor,unit),expanded=read(store,key),doc=nav.ownerDocument;
  nav.replaceChildren();
  for(const [group,label,symbol] of groups){
   const children=buttons.filter(b=>groupFor(b.dataset.panel)===group);
   if(!children.length)continue;
   const details=doc.createElement("details"),summary=doc.createElement("summary"),caption=doc.createElement("span"),items=doc.createElement("div");
   details.className="admin-nav-group";details.dataset.adminGroup=group;summary.className="admin-nav-heading";caption.textContent=label;items.className="admin-nav-items";
   summary.append(icon(symbol),caption);details.append(summary,items);items.append(...children);
   if(group==="troop"){const pending=doc.createElement("span");pending.className="admin-group-pending pending-nav-count";pending.hidden=true;summary.append(pending);}
   details.open=expanded.has(group);
   details.addEventListener("toggle",()=>{if(!details.isConnected)return;details.open?expanded.add(group):expanded.delete(group);save(store,key,expanded);});
   nav.append(details);
  }
 }
 function reveal(nav){const active=nav.querySelector('button[aria-current="page"]');if(active){const group=active.closest("details.admin-nav-group");if(group)group.open=true;}}
 function pending(nav,count){const badge=nav.querySelector(".admin-group-pending");if(!badge)return;badge.hidden=!(count>0);badge.textContent=count>99?"99+":count>0?String(count):"";badge.setAttribute("aria-label",count>0?count+" pending account requests":"");}
 const api={groups,groupFor,calendarRoute,selected,mount,reveal,pending,preferenceKey,read,save};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.BasecampAdminNavigation=api;
})(typeof window!=="undefined"?window:globalThis);
