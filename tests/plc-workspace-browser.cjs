"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT||"playwright");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.BASECAMP_CHROME,headless:true,args:["--disable-background-networking"]});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.clock.install();
   await page.route("**/*",route=>route.abort());
   await page.setContent('<div id="banner-unit-type">Troop</div><div id="banner-unit-number">120</div><section id="leadership-minutes-content"><div class="minutes-main-heading"></div><div id="minutes-archive"></div><div id="minutes-document"></div></section>');
   await page.addStyleTag({content:fs.readFileSync("docs/styles-v149.css","utf8")});
   await page.addStyleTag({content:fs.readFileSync("docs/plc-workspace-v1.css","utf8")});
   await page.evaluate(()=>{
    if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>"77777777-7777-4777-8777-777777777777"});
    window.createBasecampPlcMinutes=()=>({open(){},close(){},canLeave(){return true;}});
    const id="11111111-1111-4111-8111-111111111111";let row=null,report=null,extra=[];
    window.setExtraReports=reports=>{extra=reports;};
    const client={rpc:async(name,args)=>{
     if(name==='get_toolbox_plc_role_access')return {data:{member_id:id,can_view:true,can_create:true,can_edit_shared:true,can_review:true,can_reopen:true}};
     if(name==='get_structured_plc_minutes')return {data:row?[row]:[]};
     if(name==='list_plc_report_meetings')return {data:row?[{...row,due_on:"2026-10-31",reminder_days:2,missing_expected:report?.submitted?[]:["scribe"],templates:{general:["Performance & Progress","Custom report concern","Plans & Recommendations"]}}]:[]};
     if(name==='get_plc_report_checklist')return {data:{due_on:"2026-10-31",positions:[{owner_name:"Fictional Scout",position_code:"scribe",submitted:report?.submitted||false}]}};

     if(name==='get_toolbox_leadership_report_access')return {data:{assignments:[{owner_member_id:id,owner_name:'Fictional Scout',position_code:'scribe',patrol_id:null,can_submit:true}]}};
     if(name==='get_structured_plc_reports'||name==='get_structured_plc_report_snapshots')return {data:[...(report?[report]:[]),...extra]};
     if(name==='get_plc_meeting_attendance_data')return {data:{available:true,present:1,absent:0,percentage:100,roster:[]}};
     if(name==='get_plc_equipment_data')return {data:{current_exceptions:[],changes_available:true,changes:[]}};
     if(name==='get_plc_participation_data')return {data:{individuals:[],prior_meeting_date:"2026-10-01",year_start:"2026-08-01"}};
     if(name==='save_structured_plc_report'){report={id:'22222222-2222-4222-8222-222222222222',owner_member_id:id,owner_name:'Fictional Scout',position_code:'scribe',patrol_id:null,answers:args.p_answers,submitted:args.p_submit||report?.submitted||false,late:false,version:(report?.version||0)+1};return {data:report};}
     if(name==='save_structured_plc_minutes'){row={id,unit_id:args.p_unit_id,creator_member_id:id,agenda_id:args.p_agenda_id,meeting_date:args.p_meeting_date,content:args.p_content,status:'draft',version:(row?.version||0)+1};return {data:row};}
     if(name==='transition_structured_plc_minutes'){row={...row,status:args.p_action==='submit'?'submitted':'approved',version:row.version+1};return {data:row};}
     throw Error(name);
    },functions:{invoke:async(_name,{body})=>({data:body.action==='years'?{configured:true,years:['2026']}:body.action==='list'?{configured:true,documents:[{id:'document123456',title:'11 PLC Agenda 2026',month:11}]}:{configured:true,document:{warnings:[]},grouped:{warnings:[],sections:[{key:'events',blocks:[{text:'Fictional event',nestingLevel:1}]}]}}})}};
    window.plcFixture={client,el:id=>document.getElementById(id),getUnit:()=>id,getGeneration:()=>1,todayKey:()=>"2026-11-01"};
   });
   for(const path of ["docs/plc-autosave-v1.js","docs/plc-report-model-v1.js","docs/plc-minutes-editor-v1.js","docs/plc-workspace-v1.js"])await page.addScriptTag({content:fs.readFileSync(path,"utf8")});
   await page.evaluate(()=>{window.fixtureController=window.createBasecampPlcMinutes(window.plcFixture);window.fixtureController.open();});
   await page.evaluate(()=>window.setExtraReports([{id:"qm-fixture",position_code:"quartermaster",owner_name:"Fictional QM",submitted:true,late:false,version:1,answers:[{text:"Original inventory note",nothingToReport:false}]}]));
   await page.getByRole("button",{name:"Create Minutes"}).click();
   await page.getByRole("button",{name:"Continue"}).click();
   try { await page.getByText("Fictional event").waitFor({timeout:5000}); }
   catch(e) { console.error("Workspace state:",await page.locator(".plc-workspace").innerText());throw e; }
   const qm=page.locator('[data-report-group="quartermaster"]');
   await qm.getByRole("button",{name:"View Report"}).click();
   await qm.getByText("Original inventory note").waitFor();
   await qm.getByLabel("quartermaster additional notes").fill("Scribe notes survive refresh");
   await page.evaluate(()=>window.setExtraReports([
    {id:"qm-fixture",position_code:"quartermaster",owner_name:"Fictional QM",submitted:true,late:false,version:2,answers:[{text:"Updated inventory note",nothingToReport:false}]},
    {id:"aspl-fixture",position_code:"assistant-senior-patrol-leader",owner_name:"Fictional ASPL",submitted:true,late:false,version:1,answers:[{text:"Fictional ASPL update",nothingToReport:false}]}
   ]));
   await page.clock.fastForward(61000);
   await page.locator('[data-report-group="aspl"]').getByText("Fictional ASPL — assistant senior patrol leader",{exact:true}).waitFor();
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   await page.getByRole("button",{name:"Add New Business Item"}).click();
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   await page.getByLabel("New Business item").fill("Fictional topic");
   await page.getByLabel("Event Planning / Upcoming Events notes").fill("Fictional notes");
   await page.getByRole("button",{name:"Submit for SPL Approval"}).click();
   await page.getByRole("button",{name:"Approve",exact:true}).waitFor();
   assert.equal(await page.locator(".plc-structured-section").count(),9);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px horizontal fit`);
   if(process.env.PLC_SCREENSHOT_DIR){fs.mkdirSync(process.env.PLC_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:`${process.env.PLC_SCREENSHOT_DIR}/plc-${width}.png`,fullPage:true});}
   await page.getByRole("button",{name:"Back",exact:true}).click();
   await page.getByRole("button",{name:"My Leadership Reports"}).click();
   await page.getByRole("button",{name:"Continue"}).click();
   await page.getByText("Overdue report:",{exact:false}).waitFor();
   await page.getByLabel("Custom report concern").fill("Fictional concern");
   await page.getByRole("button",{name:"Submit Report"}).click();
   await page.getByText("Submitted",{exact:true}).waitFor();
   await page.getByRole("button",{name:"Back",exact:true}).click();
   await page.getByRole("button",{name:"Back",exact:true}).click();
   await page.getByRole("button",{name:"Open",exact:true}).click();
   await page.locator('[data-report-group="general"]').getByRole("button",{name:"View Report"}).click();
   await page.getByText("Fictional concern").waitFor();
   await page.close();
  }
  console.log("PLC workspace create, autosave and submit verified at desktop and mobile widths.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
