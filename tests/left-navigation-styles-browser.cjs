"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
module.exports=async function run(){
 const browser=await chromium.launch({headless:true});
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport,hasTouch:viewport.width<=700,isMobile:viewport.width<=700});
   await page.setContent("<html><head><meta name='viewport' content='width=device-width, initial-scale=1'></head><body><main id='main' class='workspace'><div class='panel'><section id='resource-center-panel'><section class='troop-desk-group'><h3 class='troop-desk-group-title'>Troop Desk Section</h3><div class='resource-center-grid'><button class='resource-center-card'>Short</button><button class='resource-center-card'>A Longer Destination</button></div></section></section><section id='leadership-center'><section class='troop-desk-group'><h3 class='troop-desk-group-title'>PLC Section</h3><div class='resource-center-grid'><button class='resource-center-card'>PLC</button><button class='resource-center-card'>PLC Agenda</button></div></section></section><section id='packing-center'><section class='troop-desk-group'><h3 class='troop-desk-group-title'>Packing Section</h3><div class='resource-center-grid'><button class='resource-center-card'>List A</button><button class='resource-center-card'>A Longer Packing List</button></div></section></section><section class='administration-navigation-page'><section class='administration-group'><h3>New Custom Section</h3><button class='administration-module'>New Custom Destination</button></section></section></div></main></body></html>");
   if(viewport.width<=700)await page.evaluate(()=>document.body.classList.add("mobile-basecamp"));
   const {activeAsset}=require("./active-assets.cjs");
   await page.evaluate(()=>{
    const panel=document.createElement("section");panel.id="packing-panel";const packing=document.getElementById("packing-center");packing.before(panel);panel.append(packing);
    document.querySelectorAll("#resource-center-panel .resource-center-card,#leadership-center .resource-center-card,#packing-center .resource-center-card").forEach(b=>{
     const label=document.createElement("span");label.className="resource-center-name";label.textContent=b.parentElement.firstElementChild===b?"Same destination":b.textContent;b.textContent="";const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");icon.setAttribute("width","30");icon.setAttribute("height","30");icon.setAttribute("aria-hidden","true");b.append(icon,label);
    });
    document.querySelector(".panel").insertAdjacentHTML("beforeend",'<div id="back-fixture"><button class="resource-back-button"><span aria-hidden="true">←</span><span>Back to Troop Desk</span></button><button id="event-detail-back" class="secondary">← Back to Upcoming Events</button><button class="basecamp-back-button secondary">Back to folder</button><button id="meal-back" class="secondary">Saved Meal Plans</button><button id="ordinary" class="secondary">Save</button><button class="resource-back-button" hidden>Back to hidden page</button></div>');
    window.backClicks=0;document.querySelector("#back-fixture .resource-back-button").addEventListener("click",()=>window.backClicks++);
   });
   for(const family of ["styles","resource-center","event-information","personal-button-colors","section-resource-buttons"])await page.addStyleTag({content:fs.readFileSync("docs/"+activeAsset(family,"css"),"utf8")});
   await page.evaluate(()=>{
    for(const group of document.querySelectorAll(".troop-desk-group,.administration-group"))group.dataset.resourceTone="0";
    const custom=document.querySelector(".administration-navigation-page");custom.classList.add("resource-page-grid");
    const desk=document.querySelector("#resource-center-panel"),original=desk.firstElementChild;
    for(let i=1;i<4;i++){const group=original.cloneNode(true);group.dataset.resourceTone=String(i);if(i!==1)group.querySelector("button:last-child").remove();desk.append(group);}
    desk.querySelector("button").addEventListener("click",()=>window.resourceClicks=(window.resourceClicks||0)+1);
   });
   const results=await page.evaluate(()=>["#resource-center-panel","#leadership-center","#packing-center"].map(id=>{const group=document.querySelector(id+" .troop-desk-group"),grid=group.querySelector(".resource-center-grid"),heading=group.querySelector("h3");return {name:id,display:getComputedStyle(grid).display,buttons:[...grid.children].map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius})),heading:{size:parseFloat(getComputedStyle(heading).fontSize),weight:parseInt(getComputedStyle(heading).fontWeight,10),border:getComputedStyle(heading).borderBottomWidth,accent:getComputedStyle(heading,"::before").width}}}).concat([...document.querySelectorAll(".administration-navigation-page > .administration-group")].map(group=>({name:"custom",display:getComputedStyle(group).display,buttons:[...group.querySelectorAll(".administration-module")].map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius})),heading:{size:parseFloat(getComputedStyle(group.querySelector("h3")).fontSize),weight:parseInt(getComputedStyle(group.querySelector("h3")).fontWeight,10),border:getComputedStyle(group.querySelector("h3")).borderBottomWidth,accent:getComputedStyle(group.querySelector("h3"),"::before").width}}))));
   const minHeight=viewport.width<=700?44:36;
   for(const result of results){assert.equal(result.display,"flex",result.name+" vertically stacks destinations");assert.ok(result.buttons.every(button=>button.radius==="8px"&&button.height>=52),result.name+" has 52px rounded buttons");assert.ok(result.heading.size>=16&&result.heading.weight>=700,result.name+" has bold section title");}
   const layout=await page.locator("#resource-center-panel").evaluate(panel=>{
    const cards=[...panel.querySelectorAll(":scope > .troop-desk-group")];
    return {columns:getComputedStyle(panel).gridTemplateColumns.split(" ").filter(track=>parseFloat(track)>0).length,rowGap:getComputedStyle(panel).rowGap,columnGap:getComputedStyle(panel).columnGap,
      cards:cards.map(card=>{const rect=card.getBoundingClientRect(),button=card.querySelector("button"),grid=card.querySelector(".resource-center-grid");return {width:rect.width,top:rect.top,height:rect.height,background:getComputedStyle(card).backgroundColor,buttonWidth:button.offsetWidth,gridWidth:grid.clientWidth,buttonColor:getComputedStyle(button).backgroundColor,iconColor:getComputedStyle(button.querySelector("svg")).backgroundColor};})};
   });
   assert.equal(layout.rowGap,"28px");assert.equal(layout.columnGap,"16px");
   assert.equal(layout.columns,viewport.width<=700?1:4);
   assert.equal(new Set(layout.cards.map(c=>c.background)).size,4);
   if(viewport.width>700){assert.equal(new Set(layout.cards.map(c=>c.height)).size,1);assert.equal(new Set(layout.cards.map(c=>c.top)).size,1);}
   for(const card of layout.cards){assert.ok(card.width>=250);assert.ok(Math.abs(card.gridWidth-20-card.buttonWidth)<=2);assert.notEqual(card.iconColor,card.buttonColor);}
   // Actual navigation shows one page at a time; inactive panels must not intercept clicks.
   await page.evaluate(()=>document.querySelectorAll("#leadership-center,#packing-panel,.administration-navigation-page,#back-fixture").forEach(n=>n.hidden=true));
   await page.locator("#resource-center-panel button").first().click();assert.equal(await page.evaluate(()=>window.resourceClicks),1);
   const light=layout.cards[0].background;
   await page.evaluate(()=>{document.documentElement.dataset.basecampAppearance="dark";document.documentElement.dataset.basecampSectionBackground="sage-green";});
   const dark=await page.locator("#resource-center-panel .troop-desk-group").first().evaluate(n=>getComputedStyle(n).backgroundColor);
   assert.notEqual(dark,light);
   await page.evaluate(()=>document.documentElement.dataset.basecampSectionBackground="none");
   assert.equal(await page.locator("#resource-center-panel .troop-desk-group").first().evaluate(n=>getComputedStyle(n).backgroundColor),dark);
   await page.evaluate(()=>{document.querySelector("#resource-center-panel").hidden=true;document.querySelector("#back-fixture").hidden=false;});
   const backButtons=page.locator("#back-fixture button:not([hidden]):not(#ordinary)");
   for(const button of await backButtons.all()){const shape=await button.evaluate(n=>({height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width,radius:getComputedStyle(n).borderRadius,label:getComputedStyle(n,"::after").content}));assert.equal(shape.height,minHeight);assert.equal(shape.radius,"999px");assert.ok(shape.width<130&&shape.label.includes("Back"),"Visible compact arrow/Back label");}
   const accessibleBack=page.getByRole("button",{name:"Back to Troop Desk",exact:true});await accessibleBack.click();assert.equal(await page.evaluate(()=>window.backClicks),1,"Original Back handler and accessible destination are preserved");
   assert.equal(await page.locator("#back-fixture button[hidden]").isVisible(),false);
   assert.equal(await page.locator("#ordinary").evaluate(n=>getComputedStyle(n,"::after").content),"none","Ordinary action buttons are unchanged");
   await page.close();
   await checkLiveResourcePages(browser,viewport);
  }
  console.log("PASS left navigation styles: Troop Desk, PLC & Leadership, Packing Lists and custom sections; desktop/mobile sizes and headings.");
 }finally{await browser.close();}
};

async function checkLiveResourcePages(browser,viewport){
 const {activeAsset,linkedAssets}=require("./active-assets.cjs");
 const html=fs.readFileSync("docs/index.html","utf8");
 const page=await browser.newPage({viewport,hasTouch:viewport.width<=700,isMobile:viewport.width<=700});
 try{
  await page.setContent('<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="main" class="workspace"><section id="workspace" class="workspace-grid"><aside class="sidebar" id="troop-sidebar"><nav id="navigation"></nav></aside><div class="panel"><div id="administration-layout" hidden></div><section id="custom-navigation-panel" hidden></section></div></section></main></body></html>');
  await page.evaluate(({html,mobile})=>{
   const production=new DOMParser().parseFromString(html,"text/html");
   const panel=document.querySelector("#workspace > .panel");
   for(const id of ["resource-center-panel","leadership-center"])panel.append(production.getElementById(id));
   document.body.classList.toggle("mobile-basecamp",mobile);
  },{html,mobile:viewport.width<=700});
  // Match the linked stylesheet order and the actual #workspace/.panel scope
  // that previously allowed legacy styles to override resource cards.
  const families=["styles","personal-themes","administration-workspace","resource-center","personal-button-colors","section-resource-buttons","mobile-shell","mobile-section-cards","mobile-home-colors","personal-appearance","stationary-navigation","event-information"];
  const assets=new Set(families.map(f=>activeAsset(f,"css")));
  for(const file of linkedAssets(html).filter(f=>assets.has(f)))await page.addStyleTag({content:fs.readFileSync("docs/"+file,"utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/"+activeAsset("administration-layout"),"utf8")});
  await page.evaluate(async()=>{
   const id=n=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
   const button=(n,label,extra={})=>({id:id(n),label,icon:"file",kind:"website",target:"https://example.invalid/"+n,hidden:false,roles:["everyone"],display:"page",...extra});
   const section=(n,label,buttons,extra={})=>({id:id(n),label,hidden:false,roles:["everyone"],display:"page",buttons,...extra});
   const nav=(n,label,sections,extra={})=>({id:id(n),label,icon:"book",hidden:false,roles:["everyone"],sections,...extra});
   const items=[
    nav(1,"Troop Desk",[section(2,"Troop Information",[button(3,"Trip Details Archive",{kind:"tool",target:"trip-archive",native:"trip-archive"})],{builtin:"information"})],{anchor:"desk"}),
    nav(4,"PLC & Leadership",[section(5,"Patrol Leaders' Council",[button(6,"PLC Minutes",{kind:"tool",target:"plc-minutes",native:"plc-minutes"})],{builtin:"plc"})],{anchor:"leadership"}),
    nav(7,"Scouting Resources",Array.from({length:6},(_,i)=>section(20+i,"Section "+(i+1),Array.from({length:i===0?6:i%3+1},(_,j)=>button(100+i*10+j,j===0?"A longer resource title that should remain inside the section card":"Destination "+(j+1))))))
   ];
   const client={rpc:async()=>({data:{revision:1,items,managedNative:["trip-archive","plc-minutes"]}})};
   const icon=()=>{const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("aria-hidden","true");return svg;};
   window.fixtureOpens=[];
   const tool=target=>({allowed:()=>true,open:()=>{window.fixtureOpens.push(target);return true;}});
   const editor=window.createBasecampAdministrationLayout({client,getUnit:()=>"fixture",getAdminUnit:()=>null,getGeneration:()=>1,getActor:()=>"fixture-member",tools:{"trip-archive":tool("trip-archive"),"plc-minutes":tool("plc-minutes")},icon,editor:document.getElementById("administration-layout"),nav:document.getElementById("navigation"),panel:document.getElementById("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false});
   window.resourceEditor=editor;window.customResourceId=id(7);
   await editor.load();
  });
  for(const [id,route,native,title,fallback] of [
   ["resource-center-panel","resource-center-panel","#trip-archive-open","Trip Details Archive","Eagles Nest"],
   ["leadership-center","leadership-reports-panel",'[data-leadership-card="minutes"]',"PLC Minutes","Reports"]
  ]){
   await page.evaluate(({id,route})=>{
    for(const name of ["resource-center-panel","leadership-center","custom-navigation-panel"])document.getElementById(name).hidden=name!==id;
    window.resourceEditor.renderExtension(route,"home");
   },{id,route});
   const panel=page.locator("#"+id),original=panel.locator(native);
   assert.equal(await original.getAttribute("data-administration-native-managed"),"","Native resource is managed by navigation");
   assert.equal(await original.isVisible(),false,"Native card must stay suppressed");
   const configured=panel.getByRole("button",{name:title,exact:true});
   assert.equal(await configured.count(),1,"Only the configured destination is visible");
   assert.equal(await panel.getByRole("button",{name:fallback}).isVisible(),true,"Unmanaged native destinations remain visible");
   // Each visibility marker independently suppresses a full-size destination.
   for(const marker of ["data-administration-hidden","data-administration-generic-suppressed","data-resource-suppressed","hidden"]){
    await configured.evaluate((n,a)=>n.setAttribute(a,""),marker);
    assert.equal(await panel.locator("[data-administration-destination]").first().isVisible(),false,marker);
    await panel.locator("[data-administration-destination]").first().evaluate((n,a)=>n.removeAttribute(a),marker);
   }
   await configured.click();
   assert.equal(await page.evaluate(()=>window.fixtureOpens.at(-1)),route==="resource-center-panel"?"trip-archive":"plc-minutes");
  }
  await page.evaluate(()=>{
   document.getElementById("resource-center-panel").hidden=true;
   document.getElementById("leadership-center").hidden=true;
   window.resourceEditor.showMemberPage(window.customResourceId);
  });
  // The native click may leave the pointer over a newly rendered custom card.
  await page.mouse.move(0,0);
  const custom=page.locator("#custom-navigation-panel .resource-page-grid");
  for(const mode of ["light","dark"]){
   await page.evaluate(mode=>{document.documentElement.dataset.basecampAppearance=mode;},mode);
   const geometry=await custom.evaluate(grid=>{
    const bounds=el=>{const r=el.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height,width:r.width};};
    return {width:grid.clientWidth,scrollWidth:grid.scrollWidth,columns:getComputedStyle(grid).gridTemplateColumns.split(" ").length,rowGap:getComputedStyle(grid).rowGap,columnGap:getComputedStyle(grid).columnGap,cards:[...grid.querySelectorAll(":scope > .administration-group")].map(card=>{
     const h=card.querySelector("h3");
     return {bounds:bounds(card),wrap:getComputedStyle(card).flexWrap,header:{bounds:bounds(h),color:getComputedStyle(h).backgroundColor},tint:getComputedStyle(card).backgroundColor,buttons:[...card.querySelectorAll(":scope > .administration-module")].map(button=>({bounds:bounds(button),background:getComputedStyle(button).backgroundColor,radius:getComputedStyle(button).borderRadius,icon:getComputedStyle(button.querySelector("svg")).backgroundColor}))};
    })};
   });
   assert.equal(geometry.cards.length,6);
   assert.equal(geometry.rowGap,"28px");assert.equal(geometry.columnGap,"16px");
   assert.ok(geometry.scrollWidth<=geometry.width+1,"Custom resource page has no horizontal overflow");
   assert.ok(viewport.width<=700?geometry.columns===1:geometry.columns>1,"Sections wrap responsively");
   assert.equal(new Set(geometry.cards.map(c=>c.tint)).size,6,"Each section has its own tint");
   const rowHeights=new Map();
   for(const card of geometry.cards){
    const r=card.bounds;
    assert.equal(card.wrap,"nowrap");
    assert.notEqual(card.header.color,card.tint);
    assert.ok(card.header.bounds.bottom<r.bottom,"Header does not consume the card");
    const previous=rowHeights.get(r.top);
    if(previous!==undefined)assert.ok(Math.abs(previous-r.height)<=1,"Equal height within a row");
    rowHeights.set(r.top,r.height);
    let y=card.header.bounds.bottom;
    for(const b of card.buttons){
     assert.ok(b.bounds.top>=y-1&&b.bounds.bottom<=r.bottom+1&&b.bounds.left>=r.left-1&&b.bounds.right<=r.right+1,"Button remains inside its section in vertical order");
     assert.ok(b.bounds.height>=52&&b.bounds.width>=r.width-24&&b.radius==="8px","Full-width resource button geometry");
     assert.equal(b.background,mode==="light"?"rgb(255, 255, 255)":"rgb(32, 40, 50)","Neutral resource button background");
     assert.equal(b.icon,card.header.color,"Icon tint matches the header");
     y=b.bounds.bottom;
    }
   }
  }
 }finally{await page.close();}
}
