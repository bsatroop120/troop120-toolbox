"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:800}});await page.route("**/*",r=>r.abort());await page.setContent(source);await page.addScriptTag({path:"docs/attendance-admin-v3.js"});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id),panel=el("attendance-admin-panel");
   for(let p=panel;p&&p!==document.body;p=p.parentElement)p.hidden=false;
   window.fixtureAccess={matrix_enforced:true,can_view:true,can_manage:false};window.fixtureWrites=0;
   window.createBasecampAttendanceHistoryFilters=()=>({controls(){},reset(){},clearCount(){},setCount(){},setTypes(){},filtered(){return false;},query(q){return q;}});
   window.BasecampSubmissionAttribution={paint(){},select:async()=>({data:[{id:"sheet",title:"Meeting",event_date:"2026-12-01",event_type:"meeting",version:1}],count:1})};
   window.fixtureAdmin=window.createBasecampAttendanceAdmin({el,getUnit:()=>"unit",getGeneration:()=>1,message:(id,s)=>{el(id).textContent=s;},client:{rpc:async(name)=>{
    if(name==="get_toolbox_attendance_access")return {data:window.fixtureAccess};
    if(name==="get_toolbox_attendance_types")return {data:[{id:"type",code:"meeting",name:"Meeting",active:true,version:1}]};
    window.fixtureWrites++;return {error:{message:"unexpected write"}};
   }}});
  });
  const open=()=>page.evaluate(()=>window.fixtureAdmin.open());
  const panel=page.locator("#attendance-admin-panel");
  await open();assert.equal(await panel.locator("#attendance-admin-form").isVisible(),false);
  assert.equal(await panel.locator(".attendance-type-row").count(),1);
  assert.equal(await panel.locator(".attendance-actions,.attendance-delete").count(),0);
  assert.equal(await panel.locator(".attendance-archive-row").count(),1);
  await page.evaluate(()=>{window.fixtureAccess={matrix_enforced:true,can_view:true,can_manage:true};});
  await open();assert.equal(await panel.locator("#attendance-admin-form").isVisible(),true);
  assert.equal(await panel.locator(".attendance-delete").count(),1);
  await page.evaluate(()=>{window.fixtureAccess={matrix_enforced:true,can_view:false,can_manage:false};});
  await open();assert.equal(await panel.locator("#attendance-admin-workspace").isVisible(),false);
  assert.equal(await panel.locator(".attendance-delete").count(),0);
  await page.evaluate(()=>{window.fixtureAccess={matrix_enforced:false,can_view:true,can_manage:false};});
  await open();assert.equal(await panel.locator("#attendance-admin-form").isVisible(),true);
  assert.equal(await page.evaluate(()=>window.fixtureWrites),0);
  await page.close();
 }finally{await browser.close();}
 console.log("Attendance administration synthetic access controls passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
