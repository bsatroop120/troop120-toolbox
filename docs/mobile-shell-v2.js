"use strict";
// Mobile presentation only: all navigation invokes the existing authorized
// Basecamp controls. No second Supabase client, database, or authentication flow.
(function(){
  const $=id=>document.getElementById(id);
  if(document.documentElement.dataset.mobilePreview!=="true")return;
  const screen={matches:true};
  const tabs=[
    ["home","Home","Dashboard",'#navigation button[data-panel="dashboard-panel"]',"M3 10l9-7 9 7v10H3zM9 20v-7h6v7"],
    ["patrol","My Patrol","My Patrol",null,"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8M17 4a4 4 0 0 1 0 8m2 3a4 4 0 0 1 3 4v2"],
    ["advancement","Advancement","My Advancement",'#navigation button[data-panel="advancement-panel"]',"M12 2l3 5 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1zM8 18l-1 4 5-2 5 2-1-4"],
    ["leadership","Leadership","PLC & Leadership",'#navigation button[data-panel="leadership-reports-panel"]',"M4 3h16v18H4zM8 7h8M8 11h8M8 15h5"],
    ["packing","Packing","Packing Lists",'#navigation button[data-panel="packing-panel"]',"M7 4h10l3 5v12H4V9zM9 4V2h6v2M4 11h16M9 15h6"]
  ];
  const panels={home:["dashboard-panel","overview-panel"],patrol:["meal-planning-panel","patrol-roster-panel"],advancement:["advancement-panel"],leadership:["leadership-reports-panel","quartermaster-admin-panel"],packing:["packing-panel"]};
  const allowedQuick=/^(BAND|Upcoming Events|Packing Lists|.*Packing List|My Advancement|.*Rank|Merit Badges Overview|Scout Study Guide|Guide to Advancement|Scouter Rob Videos|Trail to Eagle Videos|PLC & Leadership|PLC Minutes|PLC Agendas|Leadership Reports|Attendance|Quartermaster|Themed Modules|Dashboard|My Scouts|.*Patrol.*)$/i;
  const node=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
  function icon(path){
    const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
    s.setAttribute("viewBox","0 0 24 24");s.setAttribute("aria-hidden","true");p.setAttribute("d",path);p.setAttribute("fill","none");p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.7");p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");s.append(p);return s;
  }
  const bar=node("nav","mobile-bottom-nav");bar.id="mobile-bottom-nav";bar.setAttribute("aria-label","Mobile Basecamp navigation");bar.hidden=true;
  const picker=node("dialog","mobile-patrol-picker");picker.id="mobile-patrol-picker";picker.setAttribute("aria-label","Choose your patrol");
  const pickerTitle=node("h2","","My Patrol"),pickerList=node("div","mobile-patrol-options"),close=node("button","secondary","Close");close.type="button";close.addEventListener("click",()=>picker.close());picker.append(pickerTitle,pickerList,close);
  document.body.append(bar,picker);
  const account=$("account-toggle");const gear=icon("M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM10 2h4l.6 3 2.4 1.4 3-1 2 3.4-2.3 2.1v2.2l2.3 2.1-2 3.4-3-1-2.4 1.4-.6 3h-4l-.6-3L7 17.6l-3 1-2-3.4 2.3-2.1v-2.2L2 8.8l2-3.4 3 1L9.4 5z");gear.classList.add("mobile-settings-gear");account.prepend(gear);
  function patrolChoices(){return [...document.querySelectorAll('#navigation [data-nav-key="menus"] button')];}
  function choosePatrol(){
    const choices=patrolChoices();
    if(choices.length===1&&choices[0].dataset.patrolId){choices[0].click();return;}
    pickerList.replaceChildren();
    if(!choices.length)pickerList.append(node("p","","No patrol is available for your account yet. Contact a troop leader if you need access."));
    for(const original of choices){const b=node("button","secondary",original.textContent.trim());b.type="button";b.addEventListener("click",()=>{picker.close();original.click();});pickerList.append(b);}
    picker.showModal();
  }
  for(const [key,label,full,selector,path] of tabs){
    const b=node("button","mobile-tab");b.type="button";b.dataset.mobileTab=key;b.setAttribute("aria-label",full);b.append(icon(path),node("span","",label));
    b.addEventListener("click",()=>{if(key==="patrol")choosePatrol();else document.querySelector(selector)?.click();});
    bar.append(b);
  }
  const subnavs=[...$("workspace").querySelectorAll(":scope > .leadership-navigation")];
  const toggles=new Map();
  for(const aside of subnavs){
    const b=node("button","mobile-section-toggle");b.type="button";b.setAttribute("aria-expanded","false");b.hidden=true;
    b.addEventListener("click",()=>{const expanded=aside.classList.toggle("mobile-expanded");b.setAttribute("aria-expanded",String(expanded));});
    aside.prepend(b);toggles.set(aside,b);
    aside.addEventListener("click",e=>{if(screen.matches&&e.target.closest("nav button,nav a")){aside.classList.remove("mobile-expanded");b.setAttribute("aria-expanded","false");}});
  }
  const adminSidebar=$("troop-sidebar"),adminToggle=node("button","mobile-section-toggle","Administration tools");adminToggle.type="button";adminToggle.hidden=true;adminToggle.setAttribute("aria-expanded","false");
  adminToggle.addEventListener("click",()=>{adminToggle.setAttribute("aria-expanded",String(adminSidebar.classList.toggle("mobile-expanded")));});adminSidebar.prepend(adminToggle);
  $("admin-navigation").addEventListener("click",e=>{if(e.target.closest("button")){adminSidebar.classList.remove("mobile-expanded");adminToggle.setAttribute("aria-expanded","false");}});
  const band=node("a","mobile-band-link","Open BAND ↗");band.href="https://band.us/band/89924015";band.target="_blank";band.rel="noopener noreferrer";$("dashboard-events").before(band);
  const desktopOnlyNote=node("p","mobile-shortcut-note","No mobile shortcuts selected. Use Customize to choose shortcuts. Desktop-only shortcuts remain saved.");$("dashboard-quick-grid").after(desktopOnlyNote);
  const desktop=node("a","mobile-desktop-link","Switch to desktop view");desktop.href="./?mobile=0";$("account-navigation").after(desktop);
  const alpha=node("p","mobile-alpha-label","Mobile preview");$("dashboard-title").after(alpha);
  const settingsNote=node("p","small","Your shortcuts are shared with desktop. Desktop-only shortcuts are hidden on this mobile dashboard.");$("quick-access-reorder-hint").after(settingsNote);
  let queued=false;
  function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync();});}}
  function sync(){
    const mobile=screen.matches,workspace=$("workspace"),nav=$("navigation"),signedIn=!workspace.hidden&&!adminSidebar.hidden&&!!nav.querySelector('button[data-panel="dashboard-panel"]'),admin=!$("admin-navigation").hidden;
    document.body.classList.toggle("mobile-basecamp",mobile);
    document.body.classList.toggle("mobile-admin",mobile&&admin);
    bar.hidden=!mobile||!signedIn;
    const hideAdmin=!mobile||!signedIn||!admin;if(adminToggle.hidden!==hideAdmin)adminToggle.hidden=hideAdmin;
    if(!mobile||!signedIn){if(picker.open)picker.close();}
    for(const [key,,,selector] of tabs){
      const b=bar.querySelector('[data-mobile-tab="'+key+'"]');
      b.disabled=key!=="patrol"&&!nav.querySelector(selector.replace("#navigation ",""));
      const active=!admin&&(key==="patrol"&&!$("patrol-navigation").hidden||panels[key].some(id=>!$(id).hidden)&&(key!=="packing"||$("patrol-navigation").hidden));
      if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
    }
    for(const [aside,b] of toggles){
      const hideToggle=!mobile||aside.hidden;if(b.hidden!==hideToggle)b.hidden=hideToggle;
      if(aside.hidden){aside.classList.remove("mobile-expanded");b.setAttribute("aria-expanded","false");}
      const title=aside.querySelector(".eyebrow")?.textContent.trim()||aside.getAttribute("aria-label")||"Sections";
      const selected=aside.querySelector('nav [aria-current="page"]')?.textContent.trim();
      const label=title+(selected&&selected!==title?" · "+selected:"");
      if(b.textContent!==label)b.textContent=label;
    }
    for(const tile of $("dashboard-quick-grid").querySelectorAll(".dashboard-quick-tile")){
      const show=allowedQuick.test(tile.querySelector("strong")?.textContent.trim()||"");
      tile.classList.toggle("mobile-excluded-shortcut",!show);
    }
    const any=[...$("dashboard-quick-grid").querySelectorAll(".dashboard-quick-tile")].some(t=>!t.classList.contains("mobile-excluded-shortcut"));
    if(desktopOnlyNote.hidden!==any)desktopOnlyNote.hidden=any;
  }
  const observer=new MutationObserver(schedule);
  observer.observe($("workspace"),{subtree:true,attributes:true,attributeFilter:["hidden","aria-current"],childList:false});
  for(const root of [$("navigation"),$("dashboard-quick-grid"),$("advancement-imported-badges"),$("packing-list-links"),$("plc-agenda-years")])observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-current"]});
  // These controls' own hidden changes are observed; property updates in sync
  // are guarded by the browser's idempotent boolean attribute behavior.
  sync();
})();
