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
    ["photos","Photos","Pictures & Albums",'#navigation button[data-panel="photos-panel"]',"M3 4h18v16H3zM8 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM3 17l5-5 4 4 4-6 5 6"]
  ];
  const panels={home:["dashboard-panel","overview-panel"],patrol:["patrol-center-panel","meal-planning-panel","patrol-roster-panel"],advancement:["advancement-panel"],leadership:["leadership-reports-panel","quartermaster-admin-panel"],photos:["photos-panel"]};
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
  function patrolChoices(){return [...document.querySelectorAll('#navigation [data-nav-key="menus"] button[data-patrol-id]')];}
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
    b.addEventListener("click",()=>{if(key==="patrol")choosePatrol();else {document.querySelector(selector)?.click();if(key==="photos"&&!$("photos-panel").hidden)window.scrollTo(0,0);}});
    bar.append(b);
  }
  // Use the same mobile-only section disclosure as My Settings for Administration.
  // Move existing role-authorized controls; do not clone or grant routes.
  const adminSidebar=$("troop-sidebar"),adminNav=$("admin-navigation");
  const adminSection=node("aside","leadership-navigation");adminSection.id="mobile-admin-navigation";
  adminSection.setAttribute("aria-label","Administration");adminSection.hidden=true;
  adminSidebar.after(adminSection);adminSection.append(adminNav);
  // Preserve shared sidebar state; Home still returns to troop tools.
  adminSidebar.style.display="none";
  const subnavs=[...$("workspace").querySelectorAll(":scope > .leadership-navigation")];
  const toggles=new Map();
  for(const aside of subnavs){
    const b=node("button","mobile-section-toggle");b.type="button";b.setAttribute("aria-expanded","false");b.hidden=true;
    b.addEventListener("click",()=>{const expanded=aside.classList.toggle("mobile-expanded");b.setAttribute("aria-expanded",String(expanded));});
    if(aside===adminSection)b.setAttribute("aria-controls",adminNav.id);
    aside.prepend(b);toggles.set(aside,b);
    aside.addEventListener("click",e=>{if(screen.matches&&e.target.closest("nav button,nav a")){aside.classList.remove("mobile-expanded");b.setAttribute("aria-expanded","false");}});
  }
  // Mirror authorized existing routes; no new access grants or database calls.
  const troopNav=$("navigation"),accountNav=$("account-navigation");
  const personalPanels=new Set(["profile-panel","my-settings-panel","access-panel","admin-panel"]);
  const cogActions=new Set(["account-whats-new","scoutmaster-message-menu-send","scoutmaster-message-menu-read","account-learning-center"]);
  const removedMenuActions=new Set(["issue-report-menu-item","issue-message-menu-read"]);
  const menuButton=node("button","mobile-troop-menu-toggle");menuButton.id="mobile-troop-menu-toggle";menuButton.type="button";menuButton.hidden=true;
  menuButton.setAttribute("aria-label","Troop menu");menuButton.setAttribute("aria-haspopup","dialog");menuButton.setAttribute("aria-controls","mobile-troop-menu");menuButton.setAttribute("aria-expanded","false");
  menuButton.append(icon("M4 6h16M4 12h16M4 18h16"));$("brand-home").closest(".basecamp-logo-wrap").before(menuButton);
  const menu=node("dialog","mobile-troop-menu");menu.id="mobile-troop-menu";menu.setAttribute("aria-labelledby","mobile-troop-menu-title");
  const menuHeader=node("div","mobile-troop-menu-header"),menuTitle=node("h2","","Troop tools");menuTitle.id="mobile-troop-menu-title";
  const menuClose=node("button","secondary","Close");menuClose.type="button";menuClose.setAttribute("aria-label","Close troop menu");
  menuHeader.append(menuTitle,menuClose);
  const menuList=node("nav","mobile-troop-menu-list");menuList.setAttribute("aria-label","Troop tools");
  const desktop=node("a","mobile-desktop-link","Switch to desktop view");desktop.href="./?mobile=0";
  menu.append(menuHeader,menuList,desktop);document.body.append(menu);
  // Keep message and pending-account indicators on the cogwheel, with their corresponding actions.
  function signedInForMenu(){return !$("workspace").hidden&&!$("troop-sidebar").hidden&&!$("account-control").hidden&&!!troopNav.querySelector('button[data-panel="dashboard-panel"]');}
  function availableWithin(source,root){
    if(!source.isConnected||!root.contains(source))return false;
    for(let n=source;n&&n!==root;n=n.parentElement)if(n.hidden||n.hasAttribute("data-administration-hidden")||n.hasAttribute("data-administration-layout-hidden"))return false;
    return true;
  }
  function getMenuSources(){
    if(!signedInForMenu())return [];
    const troop=[...troopNav.querySelectorAll("button")].filter(b=>availableWithin(b,troopNav));
    const keys=new Set(troop.map(b=>b.dataset.navKey==="resources"?"resource-center-panel":b.dataset.panel));
    const customIds=new Set(troop.map(b=>b.dataset.administrationNavItem).filter(Boolean));
    const accountTools=[...accountNav.querySelectorAll("button")].filter(b=>!customIds.has(b.dataset.administrationNavItem)&&availableWithin(b,accountNav)&&!personalPanels.has(b.dataset.panel)&&!cogActions.has(b.id)&&!removedMenuActions.has(b.id)&&(!b.dataset.panel||!keys.has(b.dataset.panel)));
    const scoutbook=$("scoutbook-plus-link");
    return [...troop,...(scoutbook&&!scoutbook.hidden?[scoutbook]:[]),...accountTools];
  }
  function menuSignature(source){return JSON.stringify([source.textContent.trim(),source.getAttribute("aria-label"),source.getAttribute("aria-current"),source.disabled===true,source.getAttribute("href"),source.getAttribute("aria-expanded"),!!source.closest(".patrol-nav-items")]);}
  let menuEntries=[];
  function refreshMenu(){
    const sources=getMenuSources();
    if(sources.length===menuEntries.length&&sources.every((source,i)=>source===menuEntries[i].source&&menuSignature(source)===menuEntries[i].signature))return;
    const focused=menuEntries.find(e=>e.button===document.activeElement)?.source;
    menuEntries=sources.map(source=>{
      const button=node("button","mobile-troop-menu-item");button.type="button";button.disabled=source.disabled===true;
      const svg=source.querySelector("svg");if(svg){const image=svg.cloneNode(true);image.removeAttribute("id");button.append(image);}
      if(source.dataset.administrationToggle){
        const chevron=node("span","administration-nav-chevron","›");chevron.setAttribute("aria-hidden","true");button.append(chevron);
      }
      button.append(node("span","",source.dataset.administrationToggle?(source.getAttribute("aria-label")||source.textContent.trim()):source.textContent.trim()));
      const label=source.getAttribute("aria-label");if(label)button.setAttribute("aria-label",label);
      if(source.getAttribute("aria-current")==="page")button.setAttribute("aria-current","page");
      if(source.dataset.administrationDepth!==undefined)button.dataset.administrationDepth=source.dataset.administrationDepth;
      if(source.dataset.patrolToggle||source.dataset.administrationToggle)button.setAttribute("aria-expanded",source.getAttribute("aria-expanded"));
      button.addEventListener("click",()=>{if(!getMenuSources().includes(source)||source.disabled)return;if(source.dataset.patrolToggle||source.dataset.administrationToggle){source.click();refreshMenu();return;}menu.close();source.click();});
      return {source,button,signature:menuSignature(source)};
    });
    // Preserve the expanded desktop patrol group in the mobile mirror.
    // Only currently authorized, visible menu sources can enter this panel.
    const content=document.createDocumentFragment();
    let patrolPanel=null;
    for(const entry of menuEntries){
      if(entry.source.closest(".patrol-nav-items")){
        if(!patrolPanel){patrolPanel=node("div","mobile-patrol-nav-items");patrolPanel.setAttribute("role","group");patrolPanel.setAttribute("aria-label","Patrol links");content.append(patrolPanel);}
        patrolPanel.append(entry.button);
      }else{patrolPanel=null;content.append(entry.button);}
    }
    menuList.replaceChildren(content);
    if(focused)menuEntries.find(e=>e.source===focused)?.button.focus();
  }
  menuButton.addEventListener("click",()=>{
    if(!signedInForMenu()||menu.open)return;
    if(!$("account-menu").hidden)account.click();
    refreshMenu();menu.showModal();menuButton.setAttribute("aria-expanded","true");menuClose.focus();
  });
  menuClose.addEventListener("click",()=>menu.close());
  menu.addEventListener("close",()=>{menuButton.setAttribute("aria-expanded","false");if(!menuButton.hidden&&document.activeElement===document.body)menuButton.focus();});
  menu.addEventListener("click",e=>{if(e.target===menu){const r=menu.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)menu.close();}});
  document.body.classList.add("mobile-troop-menu-ready");
  const alpha=node("p","mobile-alpha-label","Mobile Beta");$("dashboard-title").after(alpha);
  let queued=false;
  function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync();});}}
  function sync(){
    const mobile=screen.matches,workspace=$("workspace"),nav=$("navigation"),signedIn=!workspace.hidden&&!adminSidebar.hidden&&!!nav.querySelector('button[data-panel="dashboard-panel"]'),admin=!$("admin-navigation").hidden;
    document.body.classList.toggle("mobile-basecamp",mobile);
    document.body.classList.toggle("mobile-admin",mobile&&admin);
    bar.hidden=!mobile||!signedIn;
    const menuHidden=!mobile||!signedInForMenu();if(menuButton.hidden!==menuHidden)menuButton.hidden=menuHidden;
    if(menuHidden){if(menu.open)menu.close();if(menuEntries.length){menuEntries=[];menuList.replaceChildren();}}
    else if(menu.open)refreshMenu();
    const hideAdmin=!mobile||!signedIn||!admin;if(adminSection.hidden!==hideAdmin)adminSection.hidden=hideAdmin;
    if(!mobile||!signedIn){if(picker.open)picker.close();}
    for(const [key,,,selector] of tabs){
      const b=bar.querySelector('[data-mobile-tab="'+key+'"]');
      b.disabled=key!=="patrol"&&!nav.querySelector(selector.replace("#navigation ",""));
      const patrolPacking=!$("packing-panel").hidden&&!$("packing-panel").querySelector(".patrol-center-back").hidden;
      const active=!admin&&(key==="patrol"&&patrolPacking||panels[key].some(id=>!$(id).hidden));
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
  }
  const observer=new MutationObserver(schedule);
  observer.observe($("workspace"),{subtree:true,attributes:true,attributeFilter:["hidden","aria-current"],childList:false});
  for(const root of [$("navigation"),adminNav,$("dashboard-quick-grid"),$("advancement-imported-badges"),$("packing-list-links"),$("plc-agenda-years")])observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-current"]});
  observer.observe(accountNav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","disabled","aria-current","aria-label"]});
  observer.observe(troopNav,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","disabled","aria-current","aria-label","aria-expanded","data-administration-hidden","data-administration-layout-hidden"]});
  observer.observe(account,{attributes:true,attributeFilter:["aria-label"]});
  observer.observe($("account-control"),{attributes:true,attributeFilter:["hidden"]});
  // These controls' own hidden changes are observed; property updates in sync
  // are guarded by the browser's idempotent boolean attribute behavior.
  sync();
})();
