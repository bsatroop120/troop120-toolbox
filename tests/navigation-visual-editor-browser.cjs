"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.setContent('<main id="main"><nav id="navigation"></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout"></div></section><section id="custom-navigation-panel" hidden></section></main>');
  await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/administration-layout-v3.js","utf8")});
  await page.evaluate(async()=>{
   const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
   let serial=100;
   if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>id(serial++)});
   const button=(n,label)=>({id:id(n),label,icon:"file",kind:"website",target:"https://example.invalid/"+n,hidden:false,roles:["everyone"],display:"page"});
   const section=(n,label,buttons)=>({id:id(n),label,hidden:false,roles:["everyone"],display:"page",buttons});
   const nav=(n,label,sections)=>({id:id(n),label,icon:"book",hidden:false,roles:["everyone"],sections});
   let layout={revision:1,items:[nav(1,"Training",[section(2,"First section",[button(3,"First button"),button(4,"Second button")]),section(5,"Second section",[])])]};
   window.writes=[];
   const client={async rpc(name,args){
     if(name==="get_toolbox_admin_navigation_layout")return {data:structuredClone(layout)};
     if(name==="save_toolbox_admin_navigation_layout"){window.writes.push(structuredClone(args));layout={revision:layout.revision+1,items:structuredClone(args.p_items)};return {data:structuredClone(layout)};}
     throw Error("Unexpected RPC "+name);
   }};
   const el=id=>document.getElementById(id);
   const editor=window.createBasecampAdministrationLayout({client,getUnit:()=>"fictional",getAdminUnit:()=>"fictional",getGeneration:()=>1,getActor:()=>"fixture-admin",tools:{},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false});
   await editor.load();
  });
  await page.locator(".administration-layout-list").getByRole("button",{name:/^Training/}).click();
  const first=page.getByRole("region",{name:"Section: First section"});
  const second=page.getByRole("region",{name:"Section: Second section"});
  const save=page.getByRole("button",{name:"Save layout",exact:true});
  assert.equal(await save.isDisabled(),true);
  const rows=region=>region.locator(".administration-button-row .administration-entry-title").allTextContents();
  assert.deepEqual(await rows(first),["First button","Second button"]);
  assert.equal(await first.locator(".administration-section-buttons").evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),4);
  await first.locator(".administration-button-row").first().dragTo(second.getByRole("button",{name:"Add Button"}));
  assert.deepEqual(await rows(first),["Second button"]);
  assert.deepEqual(await rows(second),["First button"]);
  assert.equal(await save.isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await second.locator(".administration-button-row").first().dragTo(first.locator(".administration-button-row").first());
  assert.deepEqual(await rows(first),["First button","Second button"]);
  assert.equal(await save.isDisabled(),true);
  await first.getByRole("button",{name:"First button",exact:true}).click();
  assert.equal(await page.locator("dialog.administration-editor-flyout").isVisible(),true);
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  // A config save must not persist an unrelated unsaved drag.
  await first.locator(".administration-button-row").first().dragTo(second.getByRole("button",{name:"Add Button"}));
  await second.getByRole("button",{name:"First button",exact:true}).click();
  await page.getByRole("textbox",{name:"Button label"}).fill("Renamed first");
  await page.getByRole("button",{name:"Save Button",exact:true}).click();
  await page.locator("dialog").waitFor({state:"hidden"});
  assert.deepEqual(await rows(second),["Renamed first"]);
  assert.equal(await save.isEnabled(),true);
  const writes=await page.evaluate(()=>window.writes);
  assert.equal(writes.length,1);
  assert.equal(writes[0].p_items.find(p=>p.label==="Training").sections[0].buttons[0].label,"Renamed first");
  assert.equal(writes[0].p_items.find(p=>p.label==="Training").sections[1].buttons.length,0);
  await page.getByRole("button",{name:"Discard layout changes",exact:true}).click();
  assert.deepEqual(await rows(first),["Renamed first","Second button"]);
  assert.equal(await save.isDisabled(),true);
  await page.setViewportSize({width:390,height:844});
  assert.equal(await first.locator(".administration-section-buttons").evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),2);
  assert.deepEqual(errors,[]);
  console.log("PASS: compact configured grid, desktop drag between sections, original-order dirty reset, flyout, mobile column count.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
