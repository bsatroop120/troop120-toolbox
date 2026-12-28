"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{chromium}=require("playwright"),{activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{
 const browser=await chromium.launch(process.env.LOCAL_CHROME?{channel:"chrome"}:{});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 await page.route("**/*",r=>r.abort());await page.setContent(source);
 await page.addStyleTag({path:"docs/"+activeAsset("attendance","css")});await page.addScriptTag({path:"docs/"+activeAsset("attendance","js")});
 await page.evaluate(()=>{
  const el=id=>document.getElementById(id);for(let p=el("leadership-attendance-content");p&&p!==document.body;p=p.parentElement)p.hidden=false;
  window.createBasecampAttendanceHistoryFilters=()=>({controls(){},reset(){},clearCount(){},setCount(){},setTypes(){},filtered(){return false;},criteria(){return {sort:"newest"};}});
  window.BasecampSubmissionAttribution={paint(){}};
  window.scouts=[{member_id:"s1",display_name:"Scout One",patrol_name:"Patrol",status:"unmarked",can_edit:true},{member_id:"s2",display_name:"Scout Two",patrol_name:"Patrol",status:"excused",can_edit:true},{member_id:"s3",display_name:"Locked Scout",patrol_name:"Patrol",status:"unmarked",can_edit:false}];
  window.adults=Array.from({length:7},(_,i)=>({member_id:"a"+i,display_name:"Adult "+i,status:"unmarked"}));
  window.saved=null;window.submitted=null;window.adultAllowed=true;window.savedCallback=0;
  window.editor=window.createBasecampAttendance({el,getUnit:()=>"unit",getGeneration:()=>1,todayKey:()=>"2026-12-28",message:(id,s)=>{el(id).textContent=s},onSaved:()=>window.savedCallback++,client:{rpc:async(name,args)=>{
   if(name==="get_toolbox_attendance_access")return {data:{matrix_enforced:true,can_view:true,can_edit:true,unit_edit:true,can_manage:false}};
   if(name==="get_toolbox_attendance_types")return {data:[{code:"troop-meeting",name:"Troop Meeting",active:true}]};
   if(name==="list_toolbox_attendance_records")return {data:{records:window.saved?[{...window.saved,scout_counts:{present:0,absent:1,excused:1,unmarked:1},adult_recorded:true,guest_count:1,adult_counts:{present:1,absent:6,excused:0,unmarked:0}}]:[],count:window.saved?1:0}};
   if(name==="get_toolbox_attendance_roster")return {data:window.scouts};
   if(name==="get_toolbox_attendance_adults")return window.adultAllowed?{data:window.saved?.adult_attendance||{recorded:false,can_edit:true,roster:window.adults,guests:[]}}:{error:{message:"denied"}};
   if(name==="get_toolbox_attendance_record")return {data:window.saved};
   if(name==="save_toolbox_attendance_with_guests"){window.submitted=args;window.saved={id:"record",event_date:args.p_event_date,event_type:args.p_event_type,title:args.p_title,version:1,roster:window.scouts.map(r=>({...r,status:args.p_statuses[r.member_id]||r.status})),adult_attendance:{recorded:true,can_edit:true,guests:args.p_guests,roster:window.adults.map(r=>({...r,status:args.p_adult_statuses[r.member_id]}))}};return {data:window.saved};}
   throw Error("Unexpected RPC "+name);
  }}});
 });
 await page.evaluate(()=>window.editor.open());await page.locator("#attendance-new").click();
 const toggle=page.locator("#attendance-adult-section input");assert.equal(await toggle.isChecked(),false);await toggle.check();
 assert.equal(await page.locator(".attendance-adult-grid>.attendance-patrol").count(),3);
 const columns=()=>page.locator(".attendance-adult-grid").evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length);
 assert.equal(await columns(),3);await page.setViewportSize({width:390,height:800});assert.equal(await columns(),1);
 await page.locator("#attendance-adult-a0").selectOption("present");assert.match(await page.locator("#attendance-combined").innerText(),/Total present: 1/);
 await page.getByRole("button",{name:"Add guest"}).click();await page.getByRole("textbox",{name:"Guest 1"}).fill("Fictional Guest");await page.getByRole("button",{name:"Add guest"}).click();await page.getByRole("textbox",{name:"Guest 2"}).fill("Remove me");await page.getByRole("button",{name:"Remove guest 2"}).click();assert.match(await page.locator("#attendance-combined").innerText(),/Total present: 2/);await page.locator("#attendance-save-top").click();await page.waitForFunction(()=>window.savedCallback===1);
 const sent=await page.evaluate(()=>window.submitted);assert.equal(sent.p_statuses.s1,"absent");assert.equal(sent.p_statuses.s2,"excused");assert.equal(sent.p_statuses.s3,undefined);assert.equal(sent.p_adult_statuses.a1,"absent");assert.equal(sent.p_adult_statuses.a0,"present");assert.deepEqual(sent.p_guests,["Fictional Guest"]);assert.equal(await page.locator("#attendance-save").isDisabled(),true);assert.equal(await page.locator("#attendance-save-top").isDisabled(),true);assert.equal(await toggle.isDisabled(),true);
 assert.equal(await page.locator("#attendance-back").count(),0);assert.equal(await page.locator("#attendance-print").isVisible(),true);
 await page.evaluate(()=>{window.print=()=>{window.printed=document.querySelector(".attendance-print-sheet").textContent;};});await page.locator("#attendance-print").click();assert.match(await page.evaluate(()=>window.printed),/Adult 0 — Present/);assert.match(await page.evaluate(()=>window.printed),/Fictional Guest — Present/);
 await page.evaluate(()=>window.editor.handleBack());await page.locator("#attendance-list button").waitFor();assert.match(await page.locator("#attendance-list").innerText(),/Adults: 1 present/);
 assert.match(await page.locator("#attendance-list").innerText(),/Guests: 1/);await page.evaluate(()=>{window.saved.roster.push({member_id:"s4",display_name:"New Scout",patrol_name:"Unassigned",status:"unmarked",can_edit:true});window.saved.roster_expanded=true;window.saved.adult_attendance.roster.push({member_id:"a7",display_name:"New Adult",status:"unmarked"});window.saved.adult_attendance.roster_expanded=true;});await page.locator("#attendance-list button").click();assert.equal(await page.locator("#attendance-status-s4").inputValue(),"unmarked");assert.equal(await page.locator("#attendance-adult-a7").inputValue(),"unmarked");assert.equal(await page.getByRole("textbox",{name:"Guest 1"}).inputValue(),"Fictional Guest");assert.equal(await page.locator("#attendance-save-top").isEnabled(),true);await page.evaluate(()=>window.editor.handleBack());await page.locator("#attendance-list button").waitFor();await page.evaluate(()=>{window.adultAllowed=false;});await page.locator("#attendance-list button").click();assert.equal(await page.locator("#attendance-adult-section").isVisible(),false);assert.equal(await page.locator("#attendance-guests").isVisible(),false);
 }finally{await browser.close();}
 console.log("Attendance editor layout, scoped saves, historical adults, print and history passed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
