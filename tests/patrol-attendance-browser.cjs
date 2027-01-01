"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const {activeAsset}=require("./active-assets.cjs");
module.exports=async function(browser){
 const page=await browser.newPage({viewport:{width:1280,height:820}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 const html=fs.readFileSync("docs/index.html","utf8"),start=html.indexOf('<section id="patrol-center-panel"'),end=html.indexOf('<section id="meal-planning-panel"',start);
 await page.setContent('<html data-basecamp-appearance="light"><body><main id="main"><section id="workspace"><div class="panel">'+html.slice(start,end).replace('data-patrol-portfolio hidden','data-patrol-portfolio')+'</div></section></main></body></html>');
 for(const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="\.\/([^"?]+)(?:\?[^"]*)?"/g))await page.addStyleTag({path:"docs/"+m[1]});
 for(const f of ["login-race","annual-calendar-model","annual-calendar-pdf","scout-portfolio-output","scout-portfolio","patrol-attendance-report"])await page.addScriptTag({path:"docs/"+activeAsset(f)});
 await page.evaluate(()=>{
  const today=BasecampPeriods.easternToday(),catalog=BasecampAnnualModel.defaultCatalog(),custom="custom_"+"1".repeat(32);catalog.types.push({key:custom,label:"Unit Hike"});
  const meeting={date:today,title:"Meeting",meeting:true,code:"troop-meeting",name:"Troop Meeting"},activity={date:today,title:"Hike",meeting:false,matched:true,override_type:custom,code:"campout",name:"Hike"};
  const result={types:catalog.types,members:[{id:"a",name:"Alpha"},{id:"b",name:"Beta"}],history:[{...meeting,attended:1,total:3},{...activity,attended:2,total:2}],rows:[{...meeting,member_id:"a",status:"present"},{...meeting,member_id:"b",status:"absent"},{...activity,member_id:"b",status:"present"}]};
  const map=new Map(),svg=()=>document.createElementNS("http://www.w3.org/2000/svg","svg");
  let controller;
  controller=createBasecampPatrolAttendance({client:{rpc:async(name,args)=>{if(name!=="get_toolbox_patrol_attendance_report"||args.p_unit_id!=="unit"||args.p_patrol_id!=="patrol")throw Error("Incorrect scope");window.lastPatrolArgs=args;return {data:structuredClone(result)};}},el:id=>document.getElementById(id),icon:svg,getUnit:()=>"unit",getGeneration:()=>1,go:view=>controller.open("patrol","Test Patrol",view==="home"?null:"attendance:"+view),pageState:map});
  window.patrolController=controller;return controller.open("patrol","Test Patrol",null);
 });
 const home=page.locator("#patrol-home-grid"),report=page.locator("#patrol-attendance-report");
 assert.match(await home.innerText(),/33.3% · 1 of 3/);assert.match(await home.innerText(),/100% · 2 of 2/);
 assert.equal(await home.locator(".av-resource").count(),3);
 for(const width of [1280,768,390,320]){
  await page.setViewportSize({width,height:820});assert.ok(await home.evaluate(n=>n.scrollWidth<=n.clientWidth+2),"Patrol home overflow at "+width);
 }
 await home.getByRole("button",{name:"Troop Activity Attendance"}).click();
 await report.getByText("Individual Event Attendance").waitFor();
 assert.match(await report.innerText(),/Unit Hike/);assert.match(await report.innerText(),/Beta/);
 await report.getByLabel("Sort Scouts").selectOption("high");
 assert.match(await report.innerText(),/Beta/);
 await report.getByLabel("Reporting Period").selectOption("previous-month");
 await report.getByText("Individual Event Attendance").waitFor();
 assert.match(await page.evaluate(()=>window.lastPatrolArgs.p_first),/-01$/);
 await report.getByRole("button",{name:"Full Screen",exact:true}).click();
 assert.equal(await page.locator("#patrol-center-panel").evaluate(n=>n.classList.contains("av-full")),true);
 await report.getByRole("button",{name:"Exit Full Screen"}).click();
 await report.getByRole("button",{name:"← Back"}).click();
 await home.getByRole("button",{name:"Attendance Summary"}).waitFor();
 assert.deepEqual(errors,[]);await page.close();console.log("Patrol attendance reports, scope, responsive cards, filters and full screen passed");
};
