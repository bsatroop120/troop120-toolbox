"use strict";
// Phone-only landing menus. Existing buttons still enforce all Basecamp access,
// unsaved-change checks and module navigation; no new data or auth paths.
(function(){
  if(document.documentElement.dataset.mobilePreview!=="true")return;
  const $=id=>document.getElementById(id);
  const workspace=$("workspace"),bar=$("mobile-bottom-nav");
  if(!workspace||!bar)return;
  const defs=[
    ["leadership-navigation","leadership","PLC & Leadership"],
    ["advancement-navigation","advancement","My Advancement"],
    ["patrol-navigation","patrol","My Patrol"]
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
    back:"M19 12H5m7-7-7 7 7 7"
  };
  const make=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n;};
  function icon(key){
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");svg.classList.add("mobile-card-icon");
    p.setAttribute("d",paths[key]||paths.book);p.setAttribute("fill","none");p.setAttribute("stroke","currentColor");p.setAttribute("stroke-width","1.7");p.setAttribute("stroke-linecap","round");p.setAttribute("stroke-linejoin","round");svg.append(p);return svg;
  }
  const groups=[["rank","Rank Advancement","rank"],["badges","Merit Badges","badge"],["playbook","Playbook","book"]];
  const states=new Map();
  const groupTitle=k=>groups.find(g=>g[0]===k)?.[1]||"My Advancement";
  function setStage(s,stage,focus=false){
    if(stage!=="detail"&&stage!=="home")s.group=stage;
    if(stage==="home")s.group=null;
    s.stage=stage;
    s.aside.dataset.mobileCardStage=stage;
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
  function decorate(s){
    for(const item of s.aside.querySelectorAll("nav button,nav a")){
      if(item.querySelector(":scope > .mobile-card-icon"))continue;
      const key=item.dataset.section||(item.dataset.rank?"rank":item.dataset.mbView?"badge":({
        "patrol-menu-planning":"menu","patrol-roster-nav":"roster","patrol-chuck-box-nav":"quartermaster"
      }[item.id]||"book"));
      item.prepend(icon(key));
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
    back.addEventListener("click",()=>setStage(s,s.stage==="detail"&&s.group?s.group:"home",true));
    if(tab==="advancement"){
      const grid=make("div","mobile-card-groups");
      for(const [key,label,symbol] of groups){
        const b=make("button","mobile-card-group");b.type="button";b.append(icon(symbol),make("span","",label));
        b.addEventListener("click",()=>setStage(s,key,true));grid.append(b);
      }
      heading.after(grid);
    }
    decorate(s);setStage(s,"home");
    // Capture eligibility before the original module handler starts loading and
    // disables its buttons. Reveal the real panel afterward, including its
    // saving/error status if an existing navigation guard blocks a transition.
    const eligibleClicks=new WeakSet();
    aside.addEventListener("click",e=>{
      const target=e.target.closest("nav button,nav a");
      if(!target||target.disabled||target.hidden||target.getAttribute("aria-disabled")==="true")return;
      if(target.tagName==="A"&&target.target==="_blank")return;
      eligibleClicks.add(e);
    },true);
    aside.addEventListener("click",e=>{
      if(eligibleClicks.has(e)&&!aside.hidden)setStage(s,"detail",true);
    });
    new MutationObserver(()=>{if(!aside.hidden)setStage(s,"home");}).observe(aside,{attributes:true,attributeFilter:["hidden"]});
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
