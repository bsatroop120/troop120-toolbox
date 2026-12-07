"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const start=app.indexOf("  function patrolNavLabel("),end=app.indexOf("  async function loadPatrolNavigation(",start);
const overviewStart=app.indexOf("  let allPatrolsRenderSeq="),overviewEnd=app.indexOf("  for(const card of el(\"patrol-center-panel\")",overviewStart);
assert.ok(start>=0&&end>start&&overviewStart>=0&&overviewEnd>overviewStart);
const component=app.slice(start,end)+app.slice(overviewStart,overviewEnd);
const css=["styles-v149.css",activeAsset("patrol-navigation","css")].map(f=>fs.readFileSync("docs/"+f,"utf8")).join("\n");
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe"});
 try{
  for(const [width,height,mobile] of [[1440,900,false],[390,844,true]]){
   const page=await browser.newPage({viewport:{width,height}});
   await page.route("http://fixture.test/",route=>route.fulfill({status:200,contentType:"text/html",body:"<!doctype html><title>Patrol fixture</title>"}));
   await page.goto("http://fixture.test/");
   await page.setContent('<main style="display:grid;width:100%;max-width:none;grid-template-columns:'+(mobile?'1fr':'260px minmax(0,1fr)')+';gap:20px"><aside class="sidebar"><nav id="navigation"><div class="patrol-nav-group" data-nav-key="menus"></div></nav></aside><section style="min-width:0"><div id="all-patrols-panel"><h2>All Patrols</h2><p id="all-patrols-summary"></p><div id="all-patrols-grid" class="all-patrols-grid"></div></div><div id="packing-panel" hidden></div><div id="patrol-center-panel" hidden></div><div id="patrol-navigation-title"></div></section></main>');
   await page.addStyleTag({content:css});
   await page.addScriptTag({content:fs.readFileSync("docs/patrol-navigation-v1.js","utf8")});
   await page.addScriptTag({content:`let mealUnit="fixture-unit",generation=1,currentUser="fixture-user",activePatrolId=null,patrolNavRows=[],patrolNavLoad=0,patrolNavRoles=["admin"],patrolNavMemberType="adult",ownPatrolId=null;
     const el=id=>document.getElementById(id),icon=()=>document.createElement("i"),applyAppearanceOrder=()=>{},quickAccess={setPatrols(){}},openPanel=()=>{};
     const client={rpc:async (_name,{p_patrol_id})=>({data:{patrol_id:p_patrol_id,members:[{display_name:"Alex",position:"patrol-leader"},{display_name:"Sam",position:"assistant-patrol-leader"}]}})};
     ${component}
     window.fixture={setPatrolNavigation,renderAllPatrols,setRole:(roles,type,own=null)=>{patrolNavRoles=roles;patrolNavMemberType=type;ownPatrolId=own}};`});
   const rows=Array.from({length:20},(_,i)=>({id:String(i),name:"Trail "+(i+1),active:true}));
   for(const count of [0,1,2,6,12,20]){
    await page.evaluate(rows=>{document.getElementById("all-patrols-panel").hidden=true;fixture.setRole(["admin"],"adult");fixture.setPatrolNavigation(rows);},rows.slice(0,count));
    assert.equal(await page.locator("[data-patrol-id]").count(),count);
   }
   await page.evaluate(()=>{localStorage.clear();document.getElementById("all-patrols-panel").hidden=false;});
   await page.evaluate(rows=>{fixture.setPatrolNavigation(rows);return fixture.renderAllPatrols()},rows.slice(0,12));
   assert.equal(await page.locator("#all-patrols-grid button").count(),12);
   assert.match(await page.locator("#all-patrols-summary").innerText(),/12 active patrols · 24 active scouts/);
   const toggle=page.locator(".patrol-nav-toggle");assert.equal(await toggle.getAttribute("aria-expanded"),"false");
   await toggle.click();assert.equal(await toggle.getAttribute("aria-expanded"),"true");
   await page.evaluate(rows=>fixture.setPatrolNavigation(rows),rows.slice(0,12));
   assert.equal(await page.locator(".patrol-nav-toggle").getAttribute("aria-expanded"),"true");
   assert.equal(await page.locator(".patrol-nav-items").count(),1);
   assert.equal(await page.locator(".patrol-nav-items>button").count(),13,"Overview and every patrol share one panel");
   assert.ok(await page.locator(".patrol-nav-items").evaluate(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius)>0));
   assert.equal(await page.locator(".patrol-nav-items>button").nth(1).evaluate(el=>getComputedStyle(el).borderTopWidth),"1px");
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(process.env.PATROL_SCREENSHOTS){fs.mkdirSync(process.env.PATROL_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PATROL_SCREENSHOTS,mobile?"patrol-mobile.png":"patrol-desktop.png"),fullPage:true});}
   await page.evaluate(rows=>{fixture.setRole(["parent"],"adult");fixture.setPatrolNavigation([rows[0],rows[0]]);},rows);
   assert.equal(await page.locator("[data-patrol-id]").count(),1);assert.equal(await page.locator(".patrol-nav-toggle").count(),0);
   await page.evaluate(rows=>{fixture.setRole(["scout"],"youth",rows[1].id);fixture.setPatrolNavigation(rows.slice(0,3));},rows);
   assert.match(await page.locator('[data-patrol-id="1"]').innerText(),/^My Patrol:/);
   assert.equal(await page.locator(".patrol-nav-toggle span").first().innerText(),"Other Patrols (2)");
   await page.close();
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
