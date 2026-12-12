"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const model=require("../docs/adult-position-permissions-v5.js");
const roleMatrix={
 "adult-leader":{"reports":"View All","attendance":"Manage","plc-agendas":"View","plc-minutes":"Manage","announcements":"Manage","meeting-plans":"View","quartermaster":"View","committee-minutes":"View"},
 "adult-admin":{"reports":"View All","attendance":"Manage","plc-agendas":"View","plc-minutes":"View","announcements":"Manage","meeting-plans":"View","quartermaster":"Manage","committee-minutes":"View"},
 "parent":{"reports":"Linked Scout","plc-minutes":"View"}
};
const gates={attendance:true,equipment:true,announcements:true,events:true,advancement:true};
assert.equal(model.levelLabel(model.roleLevels("scoutmaster","plc-minutes",undefined,roleMatrix,gates)),"Manage / View");
assert.equal(model.levelLabel(model.roleLevels("treasurer","plc-minutes",undefined,roleMatrix,gates)),"Create");
assert.equal(model.levelLabel(model.roleLevels("equipment","quartermaster","Manage",roleMatrix,gates)),"View / Manage");
assert.equal(model.levelLabel(model.roleLevels("equipment","quartermaster","Manage",roleMatrix,{...gates,equipment:false})),"View");
assert.equal(model.previewLevels({linked:true,roles:["leader","parent"]},["scoutmaster","equipment"],"plc-minutes",{},roleMatrix,gates),"Manage");
assert.equal(model.previewLevels({linked:true,roles:["leader"]},["equipment"],"quartermaster",{"quartermaster:equipment":"Manage"},roleMatrix,gates),"View");
assert.equal(model.previewLevels({linked:false,roles:[]},[],"attendance",{},roleMatrix,gates),"No linked account");
assert.equal(model.normalizeBaseline({enforced:false}),null);
(async()=>{
 const browser=await chromium.launch();
 try{for(const [width,appearance,theme] of [[1280,"light","denim-linen"],[390,"dark","blue-ridge"],[390,"light","riverstone"]]){
  const page=await browser.newPage({viewport:{width,height:800}});await page.route("**/*",r=>r.abort());
  await page.setContent(source);for(const css of ["personal-themes-v2.css","denim-linen-default-v1.css","leadership-permissions-v3.css"])await page.addStyleTag({path:"docs/"+css});
  await page.evaluate(({appearance,theme})=>{document.documentElement.dataset.basecampAppearance=appearance;document.documentElement.dataset.basecampTheme=theme;},{appearance,theme});
  await page.addScriptTag({path:"docs/adult-position-permissions-v5.js"});
  await page.evaluate(async({roleMatrix,gates})=>{
   const el=id=>document.getElementById(id),panel=el("adult-position-permissions");
   for(let p=panel;p&&p!==document.body;p=p.parentElement)p.hidden=false;
   el("permission-existing-view").hidden=true;el("access-loading").hidden=true;
   for(const p of el("leadership-permissions-panel").parentElement.children)if(p!==el("leadership-permissions-panel")&&p.tagName==="SECTION")p.hidden=true;
   window.fixtureScope={unit:"unit",actor:"site"};window.fixtureFail=false;window.fixtureState={revision:0,overrides:{},enforced_features:["plc-minutes","plc-agendas","committee-minutes","meeting-plans","reports","attendance","quartermaster","announcements","events","advancement"]};
   window.fixtureWrites=0;
   const fakeRows={members:[{id:"adult-1",display_name:"Example Adult"},{id:"system",display_name:"System Account"}],member_accounts:[{member_id:"adult-1",profile_id:"profile-1"}],user_roles:[{profile_id:"profile-1",role_code:"leader"},{profile_id:"profile-1",role_code:"parent"}]};
   window.matrix=window.createBasecampAdultPositionPermissions({el,getScope:()=>window.fixtureScope,client:{from:table=>({select(){return this},eq(){return this},order(){return this},limit(){return Promise.resolve({data:fakeRows[table],count:fakeRows[table].length})}}),rpc:async(name,args)=>{
    if(window.fixtureFail)return {error:{message:"denied"}};
    if(name==="get_toolbox_adult_position_permissions")return {data:structuredClone(window.fixtureState)};
    if(name==="get_toolbox_leadership_permission_settings")return {data:{matrix:roleMatrix,enforced:true,revision:5,release_revision:5}};
    if(name==="get_toolbox_unit_admin_permissions")return {data:{site_admin:true,can_edit:true,permissions:gates}};
    if(name==="get_toolbox_system_member")return {data:"system"};
    if(name==="get_toolbox_adult_positions")return {data:{unit_positions:["scoutmaster"],committee_positions:["equipment"]}};
    if(name==="save_toolbox_adult_position_permissions"&&args.p_expected_revision===window.fixtureState.revision){window.fixtureWrites++;window.fixtureState={...window.fixtureState,revision:window.fixtureState.revision+1,overrides:args.p_overrides};return {data:structuredClone(window.fixtureState)};}
    return {error:{message:"denied"}};
   }}});await window.matrix.open();
  },{roleMatrix,gates});
  const grid=page.locator("#adult-position-permissions");
  assert.equal(await grid.locator("tbody tr").count(),model.positions.length);assert.equal(await grid.locator("tbody select[data-position][data-feature]").count(),model.positions.length*10);
  assert.equal(await grid.locator(".adult-permission-unavailable").count(),0);
  const sm=grid.locator('select[data-position="scoutmaster"][data-feature="plc-minutes"]');
  assert.equal(await sm.locator("option:checked").textContent(),"Manage / View");
  assert.match(await sm.locator("..").textContent(),/Default · Adult Leader: Manage · Troop Admin: View/);
  assert.equal(await grid.locator("tbody select").evaluateAll(nodes=>nodes.some(n=>n.selectedOptions[0].textContent.includes("Use existing"))),false);
  await grid.locator("#adult-permission-preview button").click();
  await grid.locator("#adult-permission-preview-select").locator('option[value="adult-1"]').waitFor({state:"attached"});
  assert.equal(await grid.locator('#adult-permission-preview-select option[value="system"]').count(),0);
  await grid.locator("#adult-permission-preview-select").selectOption("adult-1");
  await grid.locator(".adult-permission-preview-grid").waitFor({state:"visible"});
  assert.match(await grid.locator(".adult-permission-preview-results").textContent(),/Scoutmaster, Equipment Coordinator/);
  assert.match(await grid.locator(".adult-permission-preview-results").textContent(),/Parent rule: Linked Scout/);
  await sm.selectOption("None");assert.match(await sm.locator("..").textContent(),/Customized/);
  await sm.locator("..").getByRole("button",{name:"Reset Scoutmaster – PLC Minutes to default"}).click();
  assert.equal(await sm.inputValue(),"Default");assert.equal(await grid.locator("#adult-permission-save").isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.fixtureWrites),0,"Preview and reset without save must not write");

  assert.equal(await grid.locator("#adult-permission-feature option").count(),11);
  const colors=await grid.locator("tbody select").first().evaluate(e=>{const s=getComputedStyle(e);return {fg:s.color,bg:s.backgroundColor,height:parseFloat(s.minHeight)}});
  assert.notEqual(colors.fg,colors.bg);assert.ok(colors.height>=(width<=600?44:34));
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
  assert.equal(await treasurer.inputValue(),"Default");assert.equal(await treasurer.locator("option:checked").textContent(),"Create");await treasurer.selectOption("Create");
  await grid.locator("#adult-permission-search").fill("Treasurer");
  await grid.locator("#adult-permission-feature").selectOption("plc-minutes");
  assert.equal(await grid.locator("tbody tr:visible").count(),1);
  assert.equal(await grid.locator("tbody select:visible").count(),1);
  assert.equal(await treasurer.inputValue(),"Create");
  await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===1);
  await grid.locator("#adult-permission-search").fill("");
  await grid.locator("#adult-permission-feature").selectOption("");
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{"treasurer":"Create","plc-agendas:assistant-scoutmaster":"None","meeting-plans:secretary":"View","committee-minutes:treasurer":"None","reports:assistant-scoutmaster":"None","attendance:secretary":"Edit","quartermaster:equipment":"Manage","announcements:communications":"Edit","events:outdoor-activities":"Edit","advancement:advancement":"Manage"});
  await grid.locator("#adult-permission-reset").click();await grid.locator("#adult-permission-save").click();await page.waitForFunction(()=>window.fixtureState.revision===2);
  assert.deepEqual(await page.evaluate(()=>window.fixtureState.overrides),{});
  for(const cell of [treasurer,agenda,plans,committee,reports,attendance,inventory,announcements,events,advancement])assert.equal(await cell.inputValue(),"Default");
  assert.equal(await grid.locator("thead th").first().evaluate(e=>getComputedStyle(e).position),"sticky");
  await events.selectOption("Edit");
  await page.evaluate(()=>{window.fixtureFail=true;});
  await grid.locator("#adult-permission-save").click();
  await grid.locator("#adult-permission-reload").waitFor({state:"visible"});
  assert.equal(await events.isDisabled(),true);assert.equal(await events.inputValue(),"Edit");
  await page.evaluate(()=>{window.fixtureFail=false;window.confirm=()=>true;});
  await grid.locator("#adult-permission-reload").click();
  await page.waitForFunction(()=>!document.querySelector('select[data-position="outdoor-activities"][data-feature="events"]').disabled);
  assert.equal(await events.inputValue(),"Default");
  await page.evaluate(async()=>{window.matrix.reset();window.fixtureState.enforced_features=["plc-minutes","plc-agendas","committee-minutes","meeting-plans"];await window.matrix.open();});
  for(const cell of [reports,attendance,inventory,announcements,events,advancement])assert.equal(await cell.isDisabled(),true);assert.equal(await agenda.isEnabled(),true);
  await page.close();
 }}finally{await browser.close();}
 console.log("Adult position grid desktop/mobile synthetic checks passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
