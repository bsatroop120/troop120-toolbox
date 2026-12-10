"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT||"playwright");

async function verifySettings(browser,width){
 const page=await browser.newPage({viewport:{width,height:900}});
 try{
  await page.route("**/*",route=>route.abort());
  const html=fs.readFileSync("docs/index.html","utf8");
  const start=html.indexOf('<section id="leadership-plc-content"'),end=html.indexOf('<section id="leadership-minutes-content"',start);
  assert.ok(start>=0&&end>start);
  const nav=html.match(/<aside id="plc-agenda-navigation"[\s\S]*?<\/aside>/)[0];
  await page.setContent('<main id="main"><div id="workspace">'+nav+'<section class="panel" id="leadership-reports-panel">'+html.slice(start,end).replace('id="leadership-plc-content" hidden','id="leadership-plc-content"')+'</section></div></main>');
  for(const path of ["docs/styles-v149.css","docs/plc-workspace-v1.css","docs/personal-themes-v2.css","docs/personal-appearance-v2.css"])await page.addStyleTag({content:fs.readFileSync(path,"utf8")});
  await page.evaluate(()=>{
   const positions=["senior-patrol-leader","assistant-senior-patrol-leader","troop-guide","quartermaster","scribe","historian","librarian","chaplain-aide","instructor","den-chief","outdoor-ethics","webmaster","bugler","oa-representative","junior-assistant-scoutmaster","patrol-leader","assistant-patrol-leader"];
   const id="11111111-1111-4111-8111-111111111111",el=id=>document.getElementById(id);
   let admin=true,drive={folder_id:"fixtureFolder123",enabled:true,version:1,heartbeat:null,last_success:null},reports={version:1,config:{deadline_days:3,reminder_days:2,expected_positions:positions.slice(),templates:{troop:["One","Two","Three"],patrol:["One","Two","Three"],equipment:["One","Two","Three"],general:["One","Two","Three"]}},positions,meetings:[]};
   let cleanupRows=[{id:"cleanup-fixture",meeting_date:"2026-11-01",status:"approved",version:3,created_at:"2026-11-01T12:00:00Z",report_count:2,archive_count:1,archive_busy:false,archive_files:["testFile123456789"]}];
   const calls=[];window.settingsCalls=calls;window.clearSettingsAdmin=()=>{admin=false;};
   window.advanceSettingsHeartbeat=()=>{drive.heartbeat="2026-12-10T13:48:14Z";};
   const client={
    from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{folder_id:"fixtureAgenda123",resource_key:null}})})})}),
    functions:{invoke:async(name,args)=>{calls.push({name, args});return {data:{configured:true,years:[]}};}},
    rpc:async(name,args)=>{
     calls.push({name,args});
     if(name==="get_plc_drive_settings")return {data:structuredClone(drive)};
     if(name==="get_plc_report_settings")return {data:structuredClone(reports)};
     if(name==="list_plc_archive_errors")return {data:[]};
     if(name==="list_admin_plc_minutes")return {data:cleanupRows};
     if(name==="delete_admin_plc_minutes"){cleanupRows=[];return {data:true};}
     if(name==="set_toolbox_plc_agenda_source")return {data:true};
     if(name==="save_plc_report_settings"){reports={...reports,version:reports.version+1,config:args.p_config};return {data:structuredClone(reports)};}
     if(name==="save_plc_drive_settings"){drive={...drive,version:drive.version+1,folder_id:args.p_folder_id,enabled:args.p_enabled};return {data:{...drive,...(args.p_rotate?{connection_key:"f".repeat(64)}:{})}};}
     throw Error(name);
    }
   };
   window.settingsOptions={client,el,message:(id,value)=>{el(id).textContent=value;},getUnit:()=>id,getAdminUnit:()=>admin?id:null,getGeneration:()=>1};
  });
  for(const path of ["docs/plc-agendas-v4.js","docs/plc-archive-admin-v1.js"])await page.addScriptTag({content:fs.readFileSync(path,"utf8")});
  await page.evaluate(()=>{window.settingsController=window.createBasecampPlcAgendas(window.settingsOptions);return window.settingsController.open(true);});
  await page.getByRole("heading",{name:"PLC Settings",exact:true}).waitFor();
  const settings=page.locator(".plc-settings-mode");
  await settings.getByRole("button",{name:"Save Report Settings"}).waitFor();
  assert.equal(await page.locator("#plc-agenda-navigation").isVisible(),false);
  assert.equal(await page.locator(".plc-agenda-toolbar").isVisible(),false);
  assert.equal(await page.locator("#plc-agenda-preview").isVisible(),false);
  assert.equal(await page.evaluate(()=>window.settingsCalls.filter(c=>c.name==="plc-agendas").length),0,"Settings never loads agenda years or previews");
  assert.equal(await settings.getByLabel("Folder URL",{exact:true}).inputValue(),"https://drive.google.com/drive/folders/fixtureFolder123");
  assert.equal(await settings.getByLabel("Enable PDF archive").isChecked(),true);
  assert.equal(await settings.locator(".plc-settings-check-grid input").count(),17);
  assert.equal(await settings.locator(".plc-settings-template[open]").count(),0);
  const checkLayout=await settings.locator(".plc-settings-check-grid label").first().evaluate(e=>{
   const a=e.querySelector("input").getBoundingClientRect(),b=e.querySelector("span").getBoundingClientRect();
   return {width:a.width,gap:b.left-a.right,aligned:Math.abs((a.top+a.height/2)-(b.top+b.height/2))<2};
  });
  assert.ok(checkLayout.width<=20&&checkLayout.gap>=0&&checkLayout.gap<=12&&checkLayout.aligned,"Checkbox aligned beside position label");
  for(const mode of ["light","dark"]){
   await page.evaluate(mode=>{document.documentElement.dataset.basecampAppearance=mode;document.documentElement.dataset.basecampTheme="blue-ridge";},mode);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,width+"px "+mode+" settings fit");
  }
  await page.evaluate(()=>window.advanceSettingsHeartbeat());
  await settings.getByRole("button",{name:"Check Connection"}).click();
  await settings.getByText(/Last worker contact:/).waitFor();
  await settings.getByText("Other positions",{exact:true}).click();
  await settings.locator(".plc-settings-template").last().getByLabel("Question 1").fill("Updated question");
  await settings.getByRole("button",{name:"Save Report Settings"}).click();
  await settings.getByText("Report settings saved.").waitFor();
  assert.equal(await page.evaluate(()=>window.settingsCalls.find(c=>c.name==="save_plc_report_settings").args.p_config.templates.general[0]),"Updated question");
  await settings.getByRole("button",{name:"Generate Connection Key"}).click();
  await settings.locator(".plc-settings-key code").waitFor();
  const cleanup=settings.locator(".plc-settings-cleanup");await cleanup.getByText("Delete PLC Minutes",{exact:true}).click();
  const remove=cleanup.getByRole("button",{name:"Delete PLC minutes 2026-11-01 approved"});await remove.waitFor();
  assert.equal(await cleanup.getByRole("link",{name:"Open archived PDF"}).getAttribute("href"),"https://drive.google.com/file/d/testFile123456789/view");
  page.once("dialog",dialog=>dialog.dismiss());await remove.click();assert.equal(await page.evaluate(()=>window.settingsCalls.filter(c=>c.name==="delete_admin_plc_minutes").length),0);
  page.once("dialog",dialog=>dialog.accept("DELETE 2026-11-01"));await remove.click();await cleanup.getByText("PLC minutes deleted.",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.settingsCalls.find(c=>c.name==="delete_admin_plc_minutes").args.p_archive_ack),true);
  assert.equal(await page.evaluate(()=>window.settingsCalls.find(c=>c.name==="delete_admin_plc_minutes").args.p_expected_version),3);
  await page.evaluate(()=>{window.clearSettingsAdmin();return window.settingsController.open(true);});
  assert.equal(await page.locator(".plc-settings-mode").count(),0);
  assert.equal(await page.locator(".plc-settings-cleanup").count(),0);
  assert.equal(await page.locator(".plc-settings-key").count(),0);
  assert.equal(await page.getByRole("heading",{name:"PLC Settings",exact:true}).count(),0);
  await page.locator(".plc-agenda-toolbar").waitFor({state:"visible"});
 }finally{await page.close();}
}

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.BASECAMP_CHROME,headless:true,args:["--disable-background-networking"]});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.clock.install();
   await page.route("**/*",route=>route.abort());
   const html=fs.readFileSync("docs/index.html","utf8"),start=html.indexOf('<section id="leadership-minutes-content"'),end=html.indexOf('<section id="leadership-committee-minutes-content"',start);
   assert.ok(start>=0&&end>start);
   const backMarkup=html.match(/<button[^>]*id="leadership-center-back"[\s\S]*?<\/button>/)[0].replace(" hidden> ","> ").replace(" hidden>",">");
   await page.setContent('<main id="main"><div id="workspace"><div id="banner-unit-type">Troop</div><div id="banner-unit-number">120</div>'+backMarkup+html.slice(start,end).replace('id="leadership-minutes-content" hidden','id="leadership-minutes-content"')+'</div></main>');
   await page.addStyleTag({content:fs.readFileSync("docs/styles-v149.css","utf8")});
   await page.addStyleTag({content:fs.readFileSync("docs/plc-workspace-v1.css","utf8")});
   await page.addStyleTag({content:fs.readFileSync("docs/personal-themes-v2.css","utf8")});
   await page.addStyleTag({content:fs.readFileSync("docs/personal-appearance-v2.css","utf8")});
   await page.evaluate(()=>{
    if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=>"77777777-7777-4777-8777-777777777777"});
    window.fixtureExits=0;window.fixtureReturns=0;
    const id="11111111-1111-4111-8111-111111111111";let row=null,report=null,extra=[],history=[],attendance={available:true,present:1,absent:0,unmarked:1,percentage:100,roster:[{display_name:'Fictional attendee',patrol_name:'Fictional Patrol',status:'present'},{display_name:'Fictional unmarked',patrol_name:'Fictional Patrol',status:'unmarked'}]};
    let equipment={current_exceptions:[{name:"Fictional tent",condition:"poor",status:"needs-repair"}],changes_available:true,changes:[]};
    let participation={individuals:[{member_id:"55555555-5555-4555-8555-555555555555",patrol_id:"33333333-3333-4333-8333-333333333333",patrol_name:"Fictional Patrol",display_name:"Fictional leader",meeting_since_present:1,meeting_since_eligible:2,activities:[]}],prior_meeting_date:"2026-10-01",year_start:"2026-08-01"};
    const participationFor=patrolId=>({...structuredClone(participation),individuals:participation.individuals.filter(p=>!patrolId||p.patrol_id===patrolId)});
    let approvedReports=[];
    window.setEquipment=value=>{equipment=structuredClone(value);};
    window.setAttendance=value=>{attendance=structuredClone(value);};
    const attendanceForDate=()=>row?.meeting_date==='2026-11-02'?structuredClone(attendance):{available:false,reason:'No PLC attendance sheet is recorded.'};
    window.setExtraReports=reports=>{extra=reports;};
    let failAgendaCount=2,canView=true;window.setCanView=value=>{canView=value;};
    const previous={id:"previous-fixture",title:"Fictional previous minutes",meeting_date:"2026-10-01",body:"<p>Previous meeting notes</p>",version:1};
    const client={from:()=>{const query={select:()=>query,eq:()=>query,order:()=>query,range:async()=>({data:[previous]}),single:async()=>({data:previous})};return query;},rpc:async(name,args)=>{
     if(["can_read_toolbox_plc_minutes","can_edit_toolbox_plc_minutes","can_manage_toolbox_plc_minutes"].includes(name))return {data:true};
     if(name==='get_toolbox_plc_role_access')return {data:{member_id:id,can_view:canView,can_create:true,can_edit_shared:true,can_review:true,can_reopen:true}};
     if(name==='get_structured_plc_minutes')return {data:row?[row]:[]};
     if(name==='list_plc_report_meetings')return {data:row?[{...row,due_on:"2026-10-31",reminder_days:2,missing_expected:report?.submitted?[]:["scribe"],templates:{general:["Performance & Progress","Custom report concern","Plans & Recommendations"]}}]:[]};
     if(name==='get_plc_report_checklist')return {data:{due_on:"2026-10-31",positions:[{owner_name:"Fictional Scout",position_code:"scribe",submitted:report?.submitted||false},{owner_name:"Fictional patrol leader",position_code:"patrol-leader",patrol_name:"Fictional Patrol",submitted:extra.some(r=>r.position_code==="patrol-leader"&&r.submitted)},...["quartermaster","senior-patrol-leader","assistant-senior-patrol-leader"].map(position_code=>({position_code,submitted:extra.some(r=>r.position_code===position_code&&r.submitted)}))]}};

     if(name==='get_toolbox_meal_access')return {data:{patrols:[...(innerWidth>700?[{id:"33333333-3333-4333-8333-333333333333",name:"Fictional Patrol",active:true}]:[]),{id:"44444444-4444-4444-8444-444444444444",name:"Vacant Patrol",active:true}]}};
     if(name==='get_toolbox_leadership_report_access')return {data:{assignments:[{owner_member_id:id,owner_name:'Fictional Scout',position_code:'scribe',patrol_id:null,can_submit:true}]}};
     if(name==='get_structured_plc_report_snapshots')return {data:structuredClone(approvedReports)};
     if(name==='get_structured_plc_reports')return {data:[...(report?[report]:[]),...extra]};
     if(name==='get_plc_meeting_attendance_data')return {data:attendanceForDate()};
     if(name==='get_structured_plc_minutes_history')return {data:structuredClone(history)};
     if(name==='get_plc_equipment_data')return {data:structuredClone(equipment)};
     if(name==='get_plc_participation_data')return {data:participationFor(args.p_patrol_id)};
     if(name==='save_structured_plc_report'){report={id:'22222222-2222-4222-8222-222222222222',owner_member_id:id,owner_name:'Fictional Scout',position_code:'scribe',patrol_id:null,answers:args.p_answers,submitted:args.p_submit||report?.submitted||false,late:false,version:(report?.version||0)+1};return {data:report};}
     if(name==='save_structured_plc_minutes'){row={id,unit_id:args.p_unit_id,creator_member_id:id,agenda_id:args.p_agenda_id,meeting_date:args.p_meeting_date,content:args.p_content,status:row?.status||'draft',version:(row?.version||0)+1};return {data:row};}
     if(name==='transition_structured_plc_minutes'){row={...row,status:args.p_action==='submit'?'submitted':'approved',version:row.version+1};
      const snapshot={attendance_data:attendanceForDate()};
      if(args.p_action==="approve"){approvedReports=structuredClone([...(report?[report]:[]),...extra].filter(r=>r.submitted&&!r.late));snapshot.leadership_data={troop:participationFor(null),equipment:structuredClone(equipment),patrols:[{id:"33333333-3333-4333-8333-333333333333",name:"Fictional Patrol",data:participationFor("33333333-3333-4333-8333-333333333333")},{id:"44444444-4444-4444-8444-444444444444",name:"Vacant Patrol",data:participationFor("44444444-4444-4444-8444-444444444444")}]};}
      history.unshift({version:row.version,action:args.p_action,snapshot});return {data:row};}
     throw Error(name);
    },functions:{invoke:async(_name,{body})=>{if(body.action==="document"&&failAgendaCount>0){failAgendaCount--;return {error:{context:{json:async()=>({code:"AGENDA_DOCUMENT_ACCESS"})}}};}return ({data:body.action==='years'?{configured:true,years:['2026']}:body.action==='list'?{configured:true,documents:[{id:'document123456',title:'11 PLC Agenda 2026',month:11}]}:{configured:true,document:{warnings:['Unrecognized top-level item at html/0/1']},grouped:{warnings:[],sections:[{key:'opening',blocks:[{text:'Opening\u000bFictional opening detail\n',nestingLevel:0}]},{key:'events',blocks:[{text:'Fictional event\u000bFictional event details',nestingLevel:1}]}]}}});}}};
    window.plcFixture={client,el:id=>document.getElementById(id),message:(id,text)=>{document.getElementById(id).textContent=text;},getUnit:()=>id,getGeneration:()=>1,todayKey:()=>"2026-11-01",returnToReports:()=>{window.fixtureReturns++;window.fixtureController.close();}};
   });
   for(const path of ["docs/plc-minutes-v5.js","docs/plc-autosave-v1.js","docs/plc-report-model-v1.js","docs/plc-minutes-editor-v1.js","docs/plc-workspace-v1.js"])await page.addScriptTag({content:fs.readFileSync(path,"utf8")});
   await page.evaluate(()=>{window.fixtureController=window.createBasecampPlcMinutes(window.plcFixture);document.getElementById("leadership-center-back").addEventListener("click",()=>{if(!window.fixtureController.handleBack()&&window.fixtureController.canLeave())window.fixtureExits++;});window.fixtureController.open();});
   const outerBack=page.locator("#leadership-center-back"),outerLabel=page.locator("#leadership-center-back-label");
   await page.evaluate(()=>window.setExtraReports([]));
   await page.getByRole("button",{name:"Create Minutes"}).click();
   const picker=page.locator(".plc-picker");
   await picker.getByRole("heading",{name:"Create Minutes",exact:true}).waitFor();assert.equal(await outerLabel.textContent(),"Back to PLC Minutes");await outerBack.click();await page.getByRole("button",{name:"Create Minutes"}).click();
   await picker.getByRole("heading",{name:"Create Minutes",exact:true}).waitFor();
   const agendaBox=await picker.getByLabel("PLC agenda").boundingBox(),dateBox=await picker.getByLabel("Meeting date").boundingBox(),pickerBox=await picker.boundingBox();
   const backBox=await picker.getByRole("button",{name:"Back",exact:true}).boundingBox(),continueBox=await picker.getByRole("button",{name:"Continue",exact:true}).boundingBox();
   assert.ok(pickerBox.width<=761,"Create Minutes picker remains compact");
   assert.ok(width>650?dateBox.x>agendaBox.x&&Math.abs(dateBox.y-agendaBox.y)<3:dateBox.y>agendaBox.y,"Meeting date aligns on desktop and stacks on mobile");
   assert.ok(Math.abs(backBox.y-continueBox.y)<3,"Continue and Back share an action row");
   assert.equal(await picker.getByLabel("PLC agenda").inputValue(),"document123456");
   assert.equal(await picker.getByLabel("Meeting date").inputValue(),"","Meeting date must be explicitly selected");
   await picker.getByLabel("Meeting date").fill("2026-11-03");
   await picker.getByRole("button",{name:"Continue"}).click();
   await page.getByRole("alert").filter({hasText:"The configured Google account cannot read this agenda document."}).waitFor();
   assert.equal(await page.getByText("An existing draft may already use this agenda.",{exact:false}).count(),0);
   assert.equal(await outerLabel.textContent(),"Back to Agenda Selection");await outerBack.click();await picker.getByLabel("PLC agenda").waitFor();assert.equal(await picker.getByLabel("PLC agenda").inputValue(),"document123456");assert.equal(await picker.getByLabel("Meeting date").inputValue(),"2026-11-03");
   await picker.getByRole("button",{name:"Continue"}).click();await page.getByRole("alert").filter({hasText:"The configured Google account cannot read this agenda document."}).waitFor();
   await page.locator(".plc-picker").getByRole("button",{name:"Retry",exact:true}).click();
   try { await page.getByText("Fictional event",{exact:true}).waitFor({timeout:5000}); }
   catch(e) { console.error("Workspace state:",await page.locator(".plc-workspace").innerText());throw e; }
   const minutes=page.locator(".plc-minutes-view");
   assert.equal(await outerLabel.textContent(),"Back to PLC Minutes");
   assert.ok((await minutes.boundingBox()).width<=1161,"Minutes document is width-constrained");
   assert.equal(await minutes.locator('[data-section="opening"] .plc-structured-source').textContent(),"Opening · Fictional opening detail");
   assert.equal(await minutes.getByRole("button",{name:"Retry Save",exact:true}).isVisible(),false);
   const review=minutes.locator(".plc-import-review");
   assert.equal(await review.locator("summary").first().innerText(),"Review imported agenda · 1 notice");
   assert.equal(await review.getAttribute("open"),null);
   await review.locator("summary").first().click();
   assert.ok(await review.getByText("An agenda item did not match a known section heading.").isVisible());
   assert.equal(await review.getByRole("link",{name:"Open original agenda"}).getAttribute("href"),"https://docs.google.com/document/d/document123456/edit");
   await review.locator("summary").first().click();
   assert.equal(await minutes.locator('[data-section="reports"] .plc-report-group').first().getAttribute("data-report-group"),"aspl");
   const patrol=page.locator('[data-patrol-id="33333333-3333-4333-8333-333333333333"]');
   await patrol.getByText("Not Submitted",{exact:true}).waitFor();
   await page.locator('[data-patrol-id="44444444-4444-4444-8444-444444444444"]').getByText("No report expected",{exact:true}).waitFor();
   const patrolNote=patrol.getByLabel("Fictional Patrol patrol discussion notes");
   await patrolNote.fill("Pending patrol notes survive submission");
   const patrolName=await patrol.locator(":scope > span").filter({hasText:/^Fictional Patrol$/}).boundingBox(),pendingStatus=await patrol.getByText("Not Submitted",{exact:true}).boundingBox(),patrolNoteBox=await patrolNote.boundingBox();
   assert.ok(width>700?patrolName.x<pendingStatus.x&&pendingStatus.x<patrolNoteBox.x:patrolNoteBox.y>=patrolName.y+patrolName.height,"Patrol name, centered report status and notes follow mockup");
   await patrol.getByRole("button",{name:"View Data",exact:true}).click();
   await patrol.getByText("Fictional leader",{exact:true}).waitFor();
   await patrol.getByText("Leader's report",{exact:true}).waitFor();
   const aspl=page.locator('[data-report-group="aspl"]');
   await aspl.getByRole("button",{name:"View Data",exact:true}).click();
   await aspl.getByText("Fictional leader",{exact:true}).waitFor();
   const spl=page.locator('[data-report-group="spl"]');
   await spl.getByRole("button",{name:"View Data",exact:true}).click();
   await spl.getByText("Fictional leader",{exact:true}).waitFor();
   const qm=page.locator('[data-report-group="quartermaster"]');
   const toggle=qm.getByRole("button",{name:"View Data",exact:true});
   await toggle.focus();await page.keyboard.press("Enter");
   await qm.getByText("Fictional tent · poor · needs-repair",{exact:true}).waitFor();
   assert.equal(await qm.getByRole("button",{name:"Hide Data",exact:true}).getAttribute("aria-expanded"),"true");
   await qm.getByLabel("quartermaster additional notes").fill("Scribe notes survive refresh");
   await page.evaluate(()=>window.setEquipment({current_exceptions:[{name:"Fictional stove",status:"checked-out"}],changes_available:true,changes:[]}));
   await page.locator(".plc-minutes-head h2").click();
   await page.clock.fastForward(61000);
   await qm.getByText("Fictional stove · checked-out",{exact:true}).waitFor();
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   const attendancePanel=minutes.locator(".plc-attendance-summary");
   await attendancePanel.getByText("No PLC attendance sheet is recorded.",{exact:true}).waitFor();
   const dateToggle=minutes.getByRole("button",{name:"Change date",exact:true});
   assert.equal(await dateToggle.getAttribute("aria-expanded"),"false");
   assert.equal(await minutes.getByLabel("Correct meeting date").isVisible(),false);
   await dateToggle.click();
   assert.equal(await dateToggle.getAttribute("aria-expanded"),"true");
   await minutes.getByLabel("Correct meeting date").fill("2026-11-02");
   await minutes.getByRole("button",{name:"Update date",exact:true}).click();
   await attendancePanel.getByText("View attendance · 1 unmarked",{exact:true}).waitFor();
   await attendancePanel.locator("summary").click();
   await attendancePanel.getByText("Fictional attendee · Fictional Patrol · present",{exact:true}).waitFor();
   assert.equal(await minutes.locator(".plc-minutes-date").textContent(),"2026-11-02");
   assert.equal(await dateToggle.getAttribute("aria-expanded"),"false");
   assert.equal(await minutes.getByLabel("Correct meeting date").isVisible(),false);
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   await page.evaluate(()=>window.setAttendance({available:true,present:2,absent:0,unmarked:0,percentage:100,roster:[{display_name:"Fictional attendee",status:"present"},{display_name:"Fictional unmarked",status:"present"}]}));
   await attendancePanel.getByRole("button",{name:"Refresh attendance",exact:true}).click();
   await attendancePanel.getByText("Fictional unmarked · Unassigned · present",{exact:true}).waitFor();
   await page.evaluate(()=>window.setAttendance({available:true,present:1,absent:1,unmarked:0,percentage:50,roster:[{display_name:"Fictional attendee",status:"present"},{display_name:"Fictional unmarked",status:"absent"}]}));
   await page.evaluate(()=>window.setExtraReports([
    {id:"qm-fixture",position_code:"quartermaster",owner_name:"Fictional QM",submitted:true,late:false,version:2,answers:[{text:"Updated inventory note",nothingToReport:false}]},
    {id:"aspl-fixture",position_code:"assistant-senior-patrol-leader",owner_name:"Fictional ASPL",submitted:true,late:false,version:1,answers:[{text:"Fictional ASPL update",nothingToReport:false}]},
    {id:"patrol-fixture",position_code:"patrol-leader",owner_name:"Fictional patrol leader",patrol_id:"33333333-3333-4333-8333-333333333333",patrol_name:"Fictional Patrol",submitted:true,late:false,version:1,answers:[{text:"Fictional patrol update",nothingToReport:false}]}
   ]));
   await page.clock.fastForward(61000);
   await attendancePanel.getByText('50%',{exact:true}).waitFor();
   assert.equal(await attendancePanel.count(),1,'Refresh replaces, rather than duplicates, attendance');
   assert.equal(await attendancePanel.locator('details').getAttribute('open'),'');
   await page.locator('[data-report-group="aspl"]').getByText("Fictional ASPL — assistant senior patrol leader",{exact:true}).waitFor();
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   await patrol.getByRole("button",{name:"Hide Report",exact:true}).waitFor();
   await qm.getByText("Updated inventory note",{exact:true}).waitFor();
   await qm.getByText("Fictional stove · checked-out",{exact:true}).waitFor();
   assert.equal(await patrolNote.inputValue(),"Pending patrol notes survive submission");
   await page.getByRole("button",{name:"+ Add New Business Item",exact:true}).click();
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   await page.getByLabel("New Business item").fill("Fictional topic");
   const eventNote=page.getByLabel("Event Planning / Upcoming Events notes");
   await eventNote.fill("Fictional notes");
   page.once("dialog",dialog=>dialog.dismiss());await outerBack.click();assert.equal(await eventNote.inputValue(),"Fictional notes");assert.equal(await page.evaluate(()=>window.fixtureExits),0);
   const source=await page.getByText("Fictional event",{exact:true}).boundingBox(),note=await eventNote.boundingBox();
   const eventDetails=await page.getByText("Fictional event details",{exact:true}).boundingBox();
   assert.ok(note.y>=Math.max(source.y+source.height,eventDetails.y+eventDetails.height),"Event notes appear beneath name and details");
   if(width>700)assert.ok(eventDetails.x>source.x&&Math.abs(eventDetails.y-source.y)<12,"Event name and details share a row");
   const guest=await page.getByLabel("Special guests (optional)").boundingBox(),scoutmaster=await page.getByLabel("Scoutmaster Minute",{exact:true}).boundingBox();
   if(width>700)assert.ok(scoutmaster.width>guest.width*2,"Compact guest field and full-width Scoutmaster Minute");
   for(const mode of ["light","dark"]){
    await page.evaluate(mode=>{document.documentElement.dataset.basecampAppearance=mode;document.documentElement.dataset.basecampTheme="blue-ridge";},mode);
    const palette=await eventNote.evaluate(e=>{
     const cs=getComputedStyle(e),rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
     const luminance=s=>rgb(s).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
     const a=luminance(cs.color),b=luminance(cs.backgroundColor);
     return {contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),background:cs.backgroundColor};
    });
    assert.ok(palette.contrast>=4.5,`${width}px ${mode} note contrast ${palette.contrast}`);
    if(mode==="dark")assert.equal(palette.background,"rgb(17, 24, 28)");
    if(mode==="light"){
     const colors=await minutes.evaluate(e=>{
      const style=s=>getComputedStyle(e.querySelector(s)),header=style(".plc-structured-section>summary");
      return {canvas:getComputedStyle(e).backgroundColor,header:header.backgroundColor,heading:header.color,paper:style(".plc-structured-section").backgroundColor,report:style(".plc-report-group h3").backgroundColor};
     });
     assert.deepEqual(colors,{canvas:"rgb(241, 238, 231)",header:"rgb(79, 112, 138)",heading:"rgb(255, 255, 255)",paper:"rgb(255, 255, 255)",report:"rgb(229, 237, 243)"},"Denim & Linen color hierarchy matches approved mockup");
     assert.equal(palette.background,"rgb(247, 249, 251)");
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px ${mode} horizontal fit`);
    assert.equal(await eventNote.inputValue(),"Fictional notes");
   }
   await page.getByRole("button",{name:"Submit for SPL Approval"}).click();
   await page.getByRole("button",{name:"Approve",exact:true}).waitFor();
   assert.equal(await page.locator(".plc-structured-section").count(),9);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${width}px horizontal fit`);
   if(process.env.PLC_SCREENSHOT_DIR){fs.mkdirSync(process.env.PLC_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:`${process.env.PLC_SCREENSHOT_DIR}/plc-${width}.png`,fullPage:true});}
   await outerBack.click();
   await page.getByRole("button",{name:"My Leadership Reports"}).click();
   await page.getByText("Overdue report:",{exact:false}).waitFor();
   assert.ok(await page.locator(".plc-picker").getByLabel("PLC meeting").isVisible());
   assert.ok(await page.locator(".plc-picker").getByLabel("Leadership position").isVisible());
   await page.locator(".plc-picker").getByRole("button",{name:"Continue"}).click();
   await page.getByLabel("Custom report concern").fill("Fictional concern");
   await page.getByRole("button",{name:"Submit Report"}).click();
   await page.getByText("Submitted",{exact:true}).waitFor();
   assert.equal(await outerLabel.textContent(),"Back to Report Selection");await outerBack.click();await picker.getByLabel("Leadership position").waitFor();assert.equal(await outerLabel.textContent(),"Back to PLC Minutes");await outerBack.click();
   await page.getByRole("button",{name:"Open",exact:true}).click();
   await page.locator('[data-report-group="general"]').getByRole("button",{name:"View Report"}).click();
   await page.getByText("Fictional concern").waitFor();
   await page.getByRole("button",{name:"Approve",exact:true}).click();
   await page.getByRole("button",{name:"Reopen",exact:true}).waitFor();
   await attendancePanel.getByText("50%",{exact:true}).waitFor();
   await qm.getByRole("button",{name:"View Report",exact:true}).click();
   await qm.getByText("Fictional stove · checked-out",{exact:true}).waitFor();
   await spl.getByRole("button",{name:"View Data",exact:true}).click();
   await spl.getByText("Fictional leader",{exact:true}).waitFor();
   await page.evaluate(()=>window.setEquipment({current_exceptions:[{name:"Post-approval change",status:"missing"}],changes_available:true,changes:[]}));
   assert.equal(await minutes.getByLabel("Correct meeting date").count(),0);
   assert.equal(await minutes.getByRole("button",{name:"Change date",exact:true}).count(),0);
   assert.equal(await attendancePanel.getByRole("button",{name:"Refresh attendance",exact:true}).count(),0);
   await page.evaluate(()=>window.setAttendance({available:true,present:2,absent:0,percentage:100,roster:[]}));
   await page.clock.fastForward(61000);
   await attendancePanel.getByText("50%",{exact:true}).waitFor();
   await qm.getByText("Fictional stove · checked-out",{exact:true}).waitFor();
   assert.equal(await qm.getByText("Post-approval change",{exact:false}).count(),0);
   assert.equal(await qm.getByLabel("quartermaster additional notes").inputValue(),"Scribe notes survive refresh");
   assert.equal(await qm.getByLabel("quartermaster additional notes").isDisabled(),true);
   assert.equal(await page.getByLabel("Event Planning / Upcoming Events notes").isDisabled(),true);
   assert.equal(await page.getByRole("button",{name:"Add New Business Item"}).count(),0);
   assert.equal(await page.getByLabel("quartermaster additional notes").isDisabled(),true);
   assert.equal(await patrolNote.inputValue(),"Pending patrol notes survive submission");
   assert.equal(await patrolNote.isDisabled(),true);
   await outerBack.click();await page.getByRole("button",{name:"Previous Minutes Archive",exact:true}).click();
   const past=page.locator("#minutes-archive");await past.getByText("Fictional previous minutes").waitFor();assert.equal(await outerLabel.textContent(),"Back to PLC Minutes");
   await past.getByRole("button",{name:"Open",exact:true}).click();await page.locator("#minutes-document").waitFor();await page.waitForFunction(()=>document.getElementById("leadership-center-back-label").textContent==="Back to Past Minutes");
   await outerBack.click();await past.getByText("Fictional previous minutes").waitFor();await outerBack.click();await page.getByRole("button",{name:"Previous Minutes Archive",exact:true}).waitFor();assert.equal(await outerLabel.textContent(),"Back to PLC & Leadership");
   assert.equal(await page.evaluate(()=>window.fixtureExits),0);await outerBack.click();assert.equal(await page.evaluate(()=>window.fixtureExits),1);
   await page.evaluate(()=>window.fixtureController.openReports());await picker.getByLabel("Leadership position").waitFor();assert.equal(await outerLabel.textContent(),"Back to Leadership Reports");await picker.getByRole("button",{name:"Continue"}).click();await page.getByLabel("Custom report concern").waitFor();assert.equal(await outerLabel.textContent(),"Back to Report Selection");await outerBack.click();await picker.getByLabel("Leadership position").waitFor();await outerBack.click();assert.equal(await page.evaluate(()=>window.fixtureReturns),1);
   await page.evaluate(()=>{window.setCanView(false);return window.fixtureController.open();});await past.getByText("Fictional previous minutes").waitFor();assert.equal(await outerLabel.textContent(),"Back to PLC & Leadership");await outerBack.click();assert.equal(await page.evaluate(()=>window.fixtureExits),2);
   await page.close();
   await verifySettings(browser,width);
  }
  console.log("PLC workspace create, autosave, report refresh, keyboard operation, light/dark note contrast and approved read-only state verified at desktop and mobile widths.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
