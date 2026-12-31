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
  }
  console.log("PASS left navigation styles: Troop Desk, PLC & Leadership, Packing Lists and custom sections; desktop/mobile sizes and headings.");
 }finally{await browser.close();}
};
