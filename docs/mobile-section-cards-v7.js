"use strict";
// Phone-only landing menus. Existing buttons still enforce all Basecamp access,
// unsaved-change checks and module navigation; no new data or auth paths.
(function(){
  if(document.documentElement.dataset.mobilePreview!=="true")return;
  const $=id=>document.getElementById(id);
  const workspace=$("workspace"),bar=$("mobile-bottom-nav");
  if(!workspace||!bar)return;
  const defs=[
    ["advancement-navigation","advancement","My Advancement"],
    ["packing-navigation","packing","Packing Lists"]
  ];
  const paths={
    reports:"M4 3h16v18H4zM8 7h8M8 11h8M8 15h5",
    attendance:"M3 5h18v15H3zM7 2v6m10-6v6M3 10h18m-12 5 2 2 4-4",
    quartermaster:"M3 7h18v14H3zM3 7l3-4h12l3 4M9 7v5h6V7",
    plc:"M8 3h8v4H8zM8 5H4v16h16V5h-4M8 11h8m-8 4h8",
    minutes:"M4 3h13l3 3v15H4zM8 9h8m-8 4h8m-8 4h5",
    meetings:"M3 5h18v16H3zM7 2v6m10-6v6M3 10h18m-13 4h2m4 0h2",
    book:"M12 6C8 3 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-6-1-10 2zm0 0v15",
    rank:"M12 2l3 5 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z",
    badge:"M8 3h8l3 5-7 7-7-7zM8 12l-2 9 6-3 6 3-2-9",
    menu:"M4 3h16v18H4zM8 7h8m-8 5h8m-8 5h5",
    roster:"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8M17 4a4 4 0 0 1 0 8m2 3a4 4 0 0 1 3 4v2",
    pack:"M7 4h10l3 5v12H4V9zM9 4V2h6v2M4 11h16M9 15h6",
    back:"M19 12H5m7-7-7 7 7 7"
  };
  const make=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
  function icon(key){
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");svg.classList.add("mobile-card-icon");
    p.setAttribute("d",paths[key]||paths.book);p.setAttribute("fill","none");p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.7");p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");svg.append(p);return svg;
  }
  const groups=[["rank","Rank Advancement","rank"],["badges","Merit Badges","badge"],["resources","Sites & Resources","book"]];
  const states=new Map();
  const groupTitle=k=>(k==="resources"?$("advancement-resource-links")?.getAttribute("aria-label"):null)||groups.find(g=>g[0]===k)?.[1]||Array.from($("advancement-navigation").querySelectorAll("nav[data-custom-advancement-section]")).find(n=>n.dataset.customAdvancementSection===k)?.getAttribute("aria-label")||"My Advancement";
  const packingLists=$("packing-list-navigation");
  function packingListTitle(){return $("packing-list-navigation-title")?.textContent.trim()||"Packing Lists";}
  function packingStageBack(s){
    return s.stage==="detail"&&!packingLists.hidden?"choose":"home";
  }
  function setStage(s,stage,focus=false){
    if(s.tab==="packing"){
      s.stage=stage;
      s.aside.dataset.mobileCardStage=stage;
      s.aside.classList.toggle("mobile-cards-open",stage==="home");
      s.heading.hidden=stage!=="home";
      s.back.hidden=stage==="home";
      s.backLabel.textContent="Back to "+(packingStageBack(s)==="choose"?packingListTitle():s.title);
      if(focus){window.scrollTo(0,0);(stage==="home"?s.heading:s.back).focus({preventScroll:true});}
      return;
    }
    if(stage!=="detail"&&stage!=="home")s.group=stage;
    if(stage==="home")s.group=null;
    s.stage=stage;
    s.aside.dataset.mobileCardStage=stage;
    for(const nav of s.aside.querySelectorAll("nav[data-custom-advancement-section]"))nav.toggleAttribute("data-mobile-current",nav.dataset.customAdvancementSection===stage);
    s.aside.classList.toggle("mobile-cards-open",stage!=="detail");
    s.heading.textContent=stage==="home"?s.title:stage==="detail"?"":groupTitle(stage);
    s.heading.hidden=stage==="detail";
    const backTarget=stage==="detail"&&s.group?s.group:"home";
    s.back.hidden=stage==="home";
    s.backLabel.textContent="Back to "+(backTarget==="home"?s.title:groupTitle(backTarget));
    if(focus){
      window.scrollTo(0,0);
      (stage==="detail"?s.back:s.heading).focus({preventScroll:true});
    }
  }
  const rankEmblems=Object.freeze({Scout:"scout",Tenderfoot:"tenderfoot","Second Class":"second-class","First Class":"first-class",Star:"star",Life:"life",Eagle:"eagle"});
  function rankIcon(rank){
    if(!Object.hasOwn(rankEmblems,rank))return icon("rank");
    const img=make("img","mobile-card-icon mobile-rank-emblem");
    img.alt="";img.setAttribute("aria-hidden","true");img.width=48;img.height=60;img.decoding="async";
    img.addEventListener("error",()=>img.replaceWith(icon("rank")),{once:true});
    img.src="./rank-emblems/"+rankEmblems[rank]+".webp";
    return img;
  }
  // Only the two My Advancement landing cards use these section emblems.
  const advancementGroupEmblems=Object.freeze({rank:"rank-advancement",badge:"merit-badges"});
  function advancementGroupIcon(symbol){
    if(!Object.hasOwn(advancementGroupEmblems,symbol))return icon(symbol);
    const img=make("img","mobile-card-icon mobile-advancement-group-emblem");
    img.alt="";img.setAttribute("aria-hidden","true");img.width=60;img.height=60;img.decoding="async";
    img.addEventListener("error",()=>img.replaceWith(icon(symbol)),{once:true});
    img.src="./rank-emblems/"+advancementGroupEmblems[symbol]+".webp";
    return img;
  }
  function decorate(s){
    for(const item of s.aside.querySelectorAll("nav button,nav a")){
      if(item.closest("#advancement-configured-resources")||item.querySelector(":scope > .mobile-card-icon"))continue;
      const key=item.dataset.section||(item.dataset.packingCategory?"pack":item.dataset.listId?"menu":item.dataset.rank?"rank":item.dataset.mbView?"badge":({
        "patrol-menu-planning":"menu","patrol-roster-nav":"roster","patrol-chuck-box-nav":"quartermaster"
      }[item.id]||"book"));
      item.prepend(item.dataset.rank?rankIcon(item.dataset.rank):icon(key));
    }
  }
  for(const [id,tab,title] of defs){
    const aside=$(id);if(!aside)continue;
    const heading=make("h2","mobile-card-heading",title);heading.tabIndex=-1;
    const back=make("button","mobile-card-back");back.type="button";
    const backLabel=make("span","","Back to "+title);back.append(icon("back"),backLabel);
    const s={aside,tab,title,heading,back,backLabel,group:null,stage:"home"};
    states.set(tab,s);aside.classList.add("mobile-card-nav");
    aside.prepend(heading);aside.prepend(back);
    back.addEventListener("click",()=>setStage(s,s.tab==="packing"?packingStageBack(s):s.stage==="detail"&&s.group?s.group:"home",true));
    if(tab==="advancement"){
      const grid=make("div","mobile-card-groups");
      // Reuse the server-scoped selector, including its existing change and save guards.
      // Keep it above the menu and visible on detail pages; the desktop DOM is untouched.
      const reviewChoice=$("advancement-review-choice");
      if(reviewChoice){reviewChoice.querySelector("label").textContent="Select Scout";heading.after(reviewChoice);}
      for(const [key,label,symbol] of groups){
        const b=make("button","mobile-card-group");b.type="button";b.dataset.mobileBuiltinGroup=key;b.append(advancementGroupIcon(symbol),make("span","",label));
        if(key!=="resources")b.dataset.mobileScoutRequired="true";
        b.addEventListener("click",()=>{if(!b.disabled)setStage(s,key,true);});grid.append(b);
      }
      (reviewChoice||heading).after(grid);
    }
    decorate(s);setStage(s,"home");
    // Capture eligibility before the original module handler starts loading and
    // disables its buttons. Reveal the real panel afterward, including its
    // saving/error status if an existing navigation guard blocks a transition.
    const eligibleClicks=new WeakSet();
    aside.addEventListener("click",e=>{
      const target=e.target.closest("nav button,nav a");
      if(!target||target.closest("#advancement-configured-resources")||target.disabled||target.hidden||target.getAttribute("aria-disabled")==="true")return;
      if(target.tagName==="A"&&target.target==="_blank")return;
      eligibleClicks.add(e);
    },true);
    aside.addEventListener("click",e=>{
      if(!eligibleClicks.has(e)||aside.hidden)return;
      if(s.tab==="packing"){
        const button=e.target.closest("[data-packing-category]");
        if(button?.getAttribute("aria-current")==="page")setStage(s,"choose",true);
      }else setStage(s,"detail",true);
    });
    new MutationObserver(records=>{if(!aside.hidden&&records.some(r=>r.oldValue!==null))setStage(s,"home");}).observe(aside,{attributes:true,attributeFilter:["hidden"],attributeOldValue:true});
  }
  // Packing categories are a compact landing menu. Multiple published lists
  // become a second menu; single lists open directly, retaining their checkboxes.
  if(packingLists&&states.has("packing")){
    const s=states.get("packing"),links=$("packing-list-links");
    packingLists.classList.add("mobile-packing-document-nav");
    function syncPackingLists(){
      decorate({aside:packingLists});
      if(!s.aside.hidden&&s.stage!=="home"){
        s.backLabel.textContent="Back to "+(packingStageBack(s)==="choose"?packingListTitle():s.title);
      }
    }
    new MutationObserver(syncPackingLists).observe(packingLists,{attributes:true,attributeFilter:["hidden"],childList:true,subtree:true});
    links.addEventListener("click",e=>{
      const b=e.target.closest("button[data-list-id]");
      if(!b||b.disabled||b.getAttribute("aria-current")!=="page"||s.aside.hidden)return;
      setStage(s,"detail",true);
    });
    syncPackingLists();
  }
  // Authorized dashboard shortcuts have already selected a real module.
  // Keep generic section shortcuts as landing menus, but reveal specific pages.
  document.addEventListener("basecamp:dashboard-destination",e=>{
    const {panel,tool,key,patrolId}=e.detail||{};
    queueMicrotask(()=>{
      const target=$(panel);
      if(!target||target.hidden)return;
      let s;
      if(patrolId){
        s=states.get("patrol");
        if(s&&!s.aside.hidden)setStage(s,"detail",true);
        return;
      }
      if(panel==="leadership-reports-panel"){
        s=states.get("leadership");
        if(s&&!s.aside.hidden)setStage(s,key==="leadership"||!tool?"home":"detail",true);
      }else if(panel==="advancement-panel"){
        s=states.get("advancement");
        if(s&&!s.aside.hidden){
          if(tool){s.group=tool==="mb-overview"?"badges":"rank";setStage(s,"detail",true);}
          else setStage(s,"home",true);
        }
      }else if(panel==="packing-panel"){
        s=states.get("packing");
        if(s&&!s.aside.hidden)setStage(s,tool?"detail":"home",true);
      }else window.scrollTo(0,0);
    });
  });
  const advancementState=states.get("advancement");
  if(advancementState){
    const s=advancementState,grid=s.aside.querySelector(".mobile-card-groups");
    function syncCustomGroups(){
      for(const b of grid.querySelectorAll("[data-custom-mobile-group]"))b.remove();
      const custom=Array.from(s.aside.querySelectorAll("nav[data-custom-advancement-section]"));
      for(const nav of custom){
        const key=nav.dataset.customAdvancementSection,b=make("button","mobile-card-group");b.type="button";b.dataset.customMobileGroup=key;
        b.append(icon("book"),make("span","",nav.getAttribute("aria-label")));b.addEventListener("click",()=>setStage(s,key,true));grid.append(b);
      }
      decorate(s);
      if(s.stage.startsWith("custom-")){if(!custom.some(n=>n.dataset.customAdvancementSection===s.stage))setStage(s,"home");else setStage(s,s.stage);}
    }
    new MutationObserver(syncCustomGroups).observe(s.aside,{childList:true});syncCustomGroups();
  }
  const resources=$("advancement-resource-links");
  if(resources&&states.has("advancement")){
    new MutationObserver(()=>decorate(states.get("advancement"))).observe(resources,{childList:true,subtree:true});
    const syncResourcesTitle=()=>{
      const s=states.get("advancement"),title=groupTitle("resources"),label=s.aside.querySelector('[data-mobile-builtin-group="resources"] span');
      if(label){label.textContent=title;label.parentElement.hidden=resources.hidden;}
      if(resources.hidden&&(s.stage==="resources"||s.group==="resources"))setStage(s,"home");
      if(s.stage==="resources")s.heading.textContent=title;
      if(s.stage==="detail"&&s.group==="resources")s.backLabel.textContent="Back to "+title;
    };
    new MutationObserver(syncResourcesTitle).observe(resources,{attributes:true,attributeFilter:["aria-label","hidden"]});syncResourcesTitle();
  }
  const badges=$("advancement-imported-badges");
  if(badges&&states.has("advancement"))new MutationObserver(()=>decorate(states.get("advancement"))).observe(badges,{childList:true,subtree:true});
  // Re-tapping an already-open bottom tab returns to its menu without resetting
  // work in progress. Keep the existing multi-patrol chooser available.
  bar.addEventListener("click",e=>{
    const button=e.target.closest("[data-mobile-tab]"),s=states.get(button?.dataset.mobileTab);
    if(!s||s.aside.hidden||button.disabled)return;
    if(s.tab==="patrol"&&document.querySelectorAll('#navigation [data-nav-key="menus"] button').length>1)return;
    e.stopImmediatePropagation();setStage(s,"home",true);
  },true);
  const picker=$("mobile-patrol-picker");
  if(picker)picker.addEventListener("click",e=>{
    if(!e.target.closest(".mobile-patrol-options button"))return;
    const s=states.get("patrol");if(s&&!s.aside.hidden)setStage(s,"home",true);
  });
})();
