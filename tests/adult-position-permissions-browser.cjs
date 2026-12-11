"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const model=require("../docs/adult-position-permissions-v5.js");
(async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1280,390]){
  const page=await browser.newPage({viewport:{width,height:800}});await page.route("**/*",r=>r.abort());
  await page.setContent(source);await page.addStyleTag({path:"docs/leadership-permissions-v3.css"});
  await page.addScriptTag({path:"docs/adult-position-permissions-v5.js"});
  await page.evaluate(async()=>{
   const el=id=>document.getElementById(id),panel=el("adult-position-permissions");
   for(let p=panel;p&&p!==document.body;p=p.parentElement)p.hidden=false;
   el("permission-existing-view").hidden=true;el("access-loading").hidden=true;
   for(const p of el("leadership-permissions-panel").parentElement.children)if(p!==el("leadership-permissions-panel")&&p.tagName==="SECTION")p.hidden=true;
   window.fixtureScope={unit:"unit",actor:"site"};window.fixtureState={revision:0,overrides:{},enforced_features:["plc-minutes","plc-agendas","committee-minutes","meeting-plans","reports","attendance","quartermaster","announcements","events","advancement"]};
   window.matrix=window.createBasecampAdultPositionPermissions({el,getScope:()=>window.fixtureScope,client:{rpc:async(name,args)=>{
    if(name==="get_toolbox_adult_position_permissions")return {data:structuredClone(window.fixtureState)};
    if(name==="save_toolbox_adult_position_permissions"&&args.p_expected_revision===window.fixtureState.revision){window.fixtureState={...window.fixtureState,revision:window.fixtureState.revision+1,overrides:args.p_overrides};return {data:structuredClone(window.fixtureState)};}
    return {error:{message:"denied"}};
   }}});await window.matrix.open();
  });
  const grid=page.locator("#adult-position-permissions");
  assert.equal(await grid.locator("tbody tr").count(),model.positions.length);assert.equal(await grid.locator("select").count(),model.positions.length*10);
  assert.equal(await grid.locator(".adult-permission-unavailable").count(),0);
  const treasurer=grid.locator('select[data-position="treasurer"][data-feature="plc-minutes"]');
  const agenda=grid.locator('select[data-position="assistant-scoutmaster"][data-feature="plc-agendas"]');
  const plans=grid.locator('select[data-position="secretary"][data-feature="meeting-plans"]');
  const committee=grid.locator('select[data-position="treasurer"][data-feature="committee-minutes"]');
  const reports=grid.locator('select[data-position="assistant-scoutmaster"][data-feature="reports"]');
  const attendance=grid.locator('select[data-position="secretary"][data-feature="attendance"]');
  const inventory=grid.locator('select[data-position="equipment"][data-feature="quartermaster"]');
  const announcements=grid.locator('select[data-position="communications"][data-feature="announcements"]');
  for(const cell of [attendance,inventory,announcements])assert.deepEqual(await cell.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View","Edit","Manage"]);
  const events=grid.locator('select[data-position="outdoor-activities"][data-feature="events"]');
  const advancement=grid.locator('select[data-position="advancement"][data-feature="advancement"]');
  assert.deepEqual(await events.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View","Edit","Manage"]);
  assert.deepEqual(await advancement.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View","Manage"]);
  await events.selectOption("Edit");await advancement.selectOption("Manage");
  await inventory.selectOption("Manage");await announcements.selectOption("Edit");
  await reports.selectOption("None");await attendance.selectOption("Edit");
  for(const cell of [agenda,plans,committee,reports])assert.deepEqual(await cell.locator("option").evaluateAll(els=>els.map(e=>e.value)),["Default","None","View"]);
  await agenda.selectOption("None");await plans.selectOption("View");await committee.selectOption("None");
  assert.equal(await treasurer.inputValue(),"Default");await treasurer.selectOption("Create");
  await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===1);
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{"treasurer":"Create","plc-agendas:assistant-scoutmaster":"None","meeting-plans:secretary":"View","committee-minutes:treasurer":"None","reports:assistant-scoutmaster":"None","attendance:secretary":"Edit","quartermaster:equipment":"Manage","announcements:communications":"Edit","events:outdoor-activities":"Edit","advancement:advancement":"Manage"});
  await grid.locator("#adult-permission-reset").click();await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===2);
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{});
  for(const cell of [treasurer,agenda,plans,committee,reports,attendance,inventory,announcements,events,advancement])assert.equal(await cell.inputValue(),"Default");
  assert.equal(await grid.locator("thead th").first().evaluate(e=>getComputedStyle(e).position),"sticky");
  await page.evaluate(async()=>{window.matrix.reset();window.fixtureState.enforced_features=["plc-minutes","plc-agendas","committee-minutes","meeting-plans"];await window.matrix.open();});
  for(const cell of [reports,attendance,inventory,announcements,events,advancement])assert.equal(await cell.isDisabled(),true);assert.equal(await agenda.isEnabled(),true);
  await page.close();
 }}finally{await browser.close();}
 console.log("Adult position grid desktop/mobile synthetic checks passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
