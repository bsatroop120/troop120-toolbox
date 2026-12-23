"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},hasTouch:true});
  const page=await context.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setContent('<main id="main"><nav id="navigation"></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout"></div></section><section id="custom-navigation-panel" hidden></section></main>');
  await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/administration-layout-v3.js","utf8")});
  const app=fs.readFileSync("docs/app-email-auth-v198.js","utf8");
  const normalize=app.slice(app.indexOf("function normalizeNavigationOrder("),app.indexOf("function moveNavigationItem("));
  const apply=app.slice(app.indexOf("  function applyAppearanceOrder()"),app.indexOf("  async function loadAppearance("));
  await page.addScriptTag({content:normalize+"\n"+apply});
  await page.evaluate(async()=>{
   const el=window.el=id=>document.getElementById(id); let serial=100; if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>"10000000-0000-4000-8000-"+String(serial++).padStart(12,"0")});
   const keys=["overview-panel","pictures","menus","packing","leadership-reports","advancement","resources","new-scouts-parents","my-scouts-panel"];
   window.order=keys.slice();window.appearanceSaved=keys.slice();window.writes=[];
   for(const key of ["dashboard-panel",...keys,"posts-chats-panel"]){const b=document.createElement("button");b.dataset.navKey=key;b.textContent=key;el("navigation").append(b);}
   const client={async rpc(name){if(name==="get_toolbox_admin_navigation_layout")return {data:{revision:1,items:[]}};throw Error(name);}};
   window.administrationLayout=window.createBasecampAdministrationLayout({client,getUnit:()=>"unit",getAdminUnit:()=>"unit",getGeneration:()=>1,getActor:()=>"admin",tools:{},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false,readNavOrder:async()=>window.order.slice(),writeNavOrder:async order=>{window.writes.push(order.slice());window.order=order.slice();window.appearanceSaved=order.slice();window.applyAppearanceOrder();}});
   await window.administrationLayout.load();
  });
  const rows=page.locator(".administration-nav-order-row");
  const order=()=>rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.navOrderKey));
  const actual=()=>page.locator("#navigation > [data-nav-key]").evaluateAll(nodes=>nodes.map(n=>n.dataset.navKey));
  const save=page.getByRole("button",{name:"Save Nav Order",exact:true}),cancel=page.locator(".administration-nav-order-controls").getByRole("button",{name:"Cancel"});
  const before=await order();assert.equal(before[0],"overview-panel");assert.equal(await save.isDisabled(),true);
  assert.equal(await rows.locator('button[data-layout-focus^="up-"],button[data-layout-focus^="down-"]').count(),0);
  async function drag(from,to,touch=false){
   const start=rows.nth(from).locator(".administration-nav-order-grip"),target=rows.nth(to);await start.scrollIntoViewIfNeeded();await target.scrollIntoViewIfNeeded();
   const a=await start.boundingBox(),b=await target.boundingBox(),x=a.x+a.width/2,y=a.y+a.height/2,X=b.x+b.width/2,Y=b.y+b.height/2;
   if(touch){const c=await context.newCDPSession(page);await c.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});await c.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:X,y:Y}]});await c.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await c.detach();}
   else{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(X,Y,{steps:10});await page.mouse.up();}
  }
  await drag(0,1);assert.deepEqual((await order()).slice(0,2),[before[1],before[0]]);assert.deepEqual((await actual()).slice(1,-1),before);
  await cancel.click();assert.deepEqual(await order(),before);assert.equal(await save.isDisabled(),true);
  await drag(0,1);const changed=await order();await save.click();await page.waitForFunction(()=>window.writes.length===1);
  assert.deepEqual(await actual(),["dashboard-panel",...changed,"posts-chats-panel"]);
  await page.evaluate(()=>window.administrationLayout.load());assert.deepEqual(await order(),changed);
  await page.setViewportSize({width:390,height:844});await drag(0,1,true);assert.deepEqual(await order(),before);await save.click();await page.waitForFunction(()=>window.writes.length===2);
  assert.deepEqual(await actual(),["dashboard-panel",...before,"posts-chats-panel"]);
  const dimensions=await save.boundingBox();assert.ok(dimensions.width<200 && dimensions.height<=44,JSON.stringify(dimensions));
  assert.deepEqual(errors,[]);
  console.log("PASS: mouse and touch navigation drag, Cancel, Save updates sidebar, reload, pinned items, compact controls.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
