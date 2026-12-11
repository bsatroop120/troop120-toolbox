"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const model=require("../docs/adult-position-permissions-v3.js");
(async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:800}});await page.route("**/*",r=>r.abort());
  await page.setContent(source);await page.addStyleTag({path:"docs/leadership-permissions-v3.css"});
  await page.addScriptTag({path:"docs/adult-position-permissions-v3.js"});
  await page.evaluate(async()=>{
   const el=id=>document.getElementById(id),panel=el("adult-position-permissions");
   for(let p=panel;p&&p!==document.body;p=p.parentElement)p.hidden=false;
   el("permission-existing-view").hidden=true;el("access-loading").hidden=true;
   for(const p of el("leadership-permissions-panel").parentElement.children)if(p!==el("leadership-permissions-panel")&&p.tagName==="SECTION")p.hidden=true;
   window.fixtureScope={unit:"unit",actor:"site"};window.fixtureState={revision:0,overrides:{},enforced_features:["plc-minutes","plc-agendas","committee-minutes","meeting-plans","reports","attendance"]};
   window.matrix=window.createBasecampAdultPositionPermissions({el,getScope:()=>window.fixtureScope,client:{rpc:async(name,args)=>{
    if(name==="get_toolbox_adult_position_permissions")return {data:structuredClone(window.fixtureState)};
    if(name==="save_toolbox_adult_position_permissions"&&args.p_expected_revision===window.fixtureState.revision){window.fixtureState={...window.fixtureState,revision:window.fixtureState.revision+1,overrides:args.p_overrides};return {data:structuredClone(window.fixtureState)};}
    return {error:{message:"denied"}};
   }}});await window.matrix.open();
  });
  const grid=page.locator("#adult-position-permissions");
  assert.equal(await grid.locator("tbody tr").count(),model.positions.length);assert.equal(await grid.locator("select").count(),model.positions.length*6);
  assert.equal(await grid.locator(".adult-permission-unavailable").count(),model.positions.length*4);
  const treasurer=grid.locator('select[data-position="treasurer"][data-feature="plc-minutes"]');
  const agenda=grid.locator('select[data-position="assistant-scoutmaster"][data-feature="plc-agendas"]');
  const plans=grid.locator('select[data-position="secretary"][data-feature="meeting-plans"]');
  const committee=grid.locator('select[data-position="treasurer"][data-feature="committee-minutes"]');
  const reports=grid.locator('select[data-position="assistant-scoutmaster"][data-feature="reports"]');
  const attendance=grid.locator('select[data-position="secretary"][data-feature="attendance"]');
  assert.deepEqual(await attendance.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View","Edit","Manage"]);
  await reports.selectOption("None");await attendance.selectOption("Edit");
  for(const cell of [agenda,plans,committee,reports])assert.deepEqual(await cell.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View"]);
  await agenda.selectOption("None");await plans.selectOption("View");await committee.selectOption("None");
  assert.equal(await treasurer.inputValue(),"Default");await treasurer.selectOption("Create");
  await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===1);
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{"treasurer":"Create","plc-agendas:assistant-scoutmaster":"None","meeting-plans:secretary":"View","committee-minutes:treasurer":"None","reports:assistant-scoutmaster":"None","attendance:secretary":"Edit"});
  await grid.locator("#adult-permission-reset").click();await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===2);
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{});
  for(const cell of [treasurer,agenda,plans,committee,reports,attendance])assert.equal(await cell.inputValue(),"Default");
  assert.equal(await grid.locator("thead th").first().evaluate(e=>getComputedStyle(e).position),"sticky");
  await page.evaluate(async()=>{window.matrix.reset();window.fixtureState.enforced_features=["plc-minutes","plc-agendas","committee-minutes","meeting-plans"];await window.matrix.open();});
  assert.equal(await reports.isDisabled(),true);assert.equal(await attendance.isDisabled(),true);assert.equal(await agenda.isEnabled(),true);
  await page.close();
 }}finally{await browser.close();}
 console.log("Adult position grid desktop/mobile synthetic checks passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
