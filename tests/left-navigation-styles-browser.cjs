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
   await page.addStyleTag({content:fs.readFileSync("docs/section-resource-buttons-v1.css","utf8")});
   const results=await page.evaluate(()=>["#resource-center-panel","#leadership-center","#packing-center"].map(id=>{const group=document.querySelector(id+" .troop-desk-group"),grid=group.querySelector(".resource-center-grid"),heading=group.querySelector("h3");return {name:id,display:getComputedStyle(grid).display,buttons:[...grid.children].map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius})),heading:{size:parseFloat(getComputedStyle(heading).fontSize),weight:parseInt(getComputedStyle(heading).fontWeight,10),border:getComputedStyle(heading).borderBottomWidth,accent:getComputedStyle(heading,"::before").width}}}).concat([...document.querySelectorAll(".administration-navigation-page > .administration-group")].map(group=>({name:"custom",display:getComputedStyle(group).display,buttons:[...group.querySelectorAll(".administration-module")].map(button=>({width:button.getBoundingClientRect().width,height:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius})),heading:{size:parseFloat(getComputedStyle(group.querySelector("h3")).fontSize),weight:parseInt(getComputedStyle(group.querySelector("h3")).fontWeight,10),border:getComputedStyle(group.querySelector("h3")).borderBottomWidth,accent:getComputedStyle(group.querySelector("h3"),"::before").width}}))));
   const minHeight=viewport.width<=700?44:36;
   for(const result of results){assert.equal(result.display,"flex",result.name+" wraps compactly");assert.ok(result.buttons.every(button=>button.radius==="999px"&&button.width<240&&button.height>=minHeight),result.name+" has compact oval controls with adequate height");assert.ok(result.heading.size>=18&&result.heading.weight>=700&&result.heading.border==="1px"&&result.heading.accent==="4px",result.name+" has the styled section title");}
   await page.close();
  }
  console.log("PASS left navigation styles: Troop Desk, PLC & Leadership, Packing Lists and custom sections; desktop/mobile sizes and headings.");
 }finally{await browser.close();}
};
