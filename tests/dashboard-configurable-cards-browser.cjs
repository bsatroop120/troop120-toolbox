const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright"),{activeAsset}=require("./active-assets.cjs");
const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const unitReady=app.indexOf('mealUnit=unit.id;resourceLegacyUnit=unit.slug==="troop-120";');
const initialLayoutLoad=app.indexOf("administrationLayout.load().then(()=>dashboard.refreshConfiguredCards())");
const initialDashboardOpen=app.indexOf('openPanel("dashboard-panel");',unitReady);
assert.ok(unitReady>=0&&initialLayoutLoad>unitReady&&initialDashboardOpen>initialLayoutLoad,"navigation assignments start loading before the first Dashboard open");
const admin=fs.readFileSync("docs/administration-layout-v3.js","utf8");
const migration=fs.readFileSync("supabase/migrations/20261222140000_dashboard_newest_file_settings.sql","utf8");
const baseMigration=fs.readFileSync("supabase/migrations/20261222120000_configurable_dashboard_button_cards.sql","utf8");
assert.match(admin,/field\("Show on Dashboard",dashboardToggle\)/);
assert.match(admin,/Dashboard cards: .*of 4 assigned/);
assert.match(baseMigration,/dashboard_count>4/);
assert.match(admin,/Dashboard Open Behavior/);
assert.match(admin,/dashboard-folder-tree/);
assert.match(migration,/dashboardExcludedFolders/);
assert.doesNotMatch(admin,/#dashboard-plc-title/);

async function run(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.BASECAMP_CHROME});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  await page.setContent('<html><body><section id="dashboard-panel"><button id="dashboard-refresh"></button><div id="dashboard-announcement-ticker" hidden><button id="dashboard-ticker-toggle"><span class="ticker-pause-icon"></span><span class="ticker-play-icon"></span></button><button id="dashboard-ticker-prev"></button><button id="dashboard-ticker-next"></button><div id="dashboard-ticker-message"></div></div><div id="dashboard-count-status"></div><div id="dashboard-event-status"></div><div id="dashboard-events"></div><div id="dashboard-announcements"></div><div id="dashboard-scout-count"></div><div id="dashboard-leader-count"></div><div id="dashboard-patrol-count"></div><div id="dashboard-document-row" class="dashboard-row dashboard-document-row" data-card-count="1"><div id="dashboard-configurable-cards" class="dashboard-configurable-cards"></div><article id="dashboard-scoutbook-card" class="dashboard-card dashboard-document-card dashboard-advancement-report-card"><header class="dashboard-card-heading"><h3>Scoutbook Reports</h3><button data-dashboard-route="scoutbook"></button></header><p id="dashboard-advancement-report-date"></p><p id="dashboard-merit-report-date"></p></article></div></section></body></html>');
  await page.addStyleTag({content:fs.readFileSync("docs/dashboard-v9.css","utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/dashboard-v19.js","utf8")});
  await page.evaluate(()=>{
   let layout={items:[]},allowed=new Set(),opened=[],dashboardFile={id:"drive_file_12345",name:"Latest meeting plan.pdf",url:"https://drive.google.com/open?id=drive_file_12345",mime_type:"application/pdf"},driveFailure=false,layoutGate=null,nextFileGate=null;
   const client={functions:{invoke:async(name,args)=>{if(name!=="resource-document-sources"||!["dashboard-newest-file","list-navigation-folder"].includes(args.body.action))throw Error("Unexpected function");const file=dashboardFile,failed=driveFailure,gate=nextFileGate;nextFileGate=null;if(gate){window.__fileRequestStarted=true;await gate;}if(failed)return {error:{status:503,context:{status:503}}};return {data:args.body.action==="list-navigation-folder"?{files:file?[file]:[]}:{file},error:null};}},rpc:async(name,args)=>{
    if(name==="get_toolbox_admin_navigation_layout"){window.__dashboardUnit=args.p_unit_id;if(layoutGate)await layoutGate;return {data:structuredClone(layout)};}
    if(name==="get_toolbox_dashboard_sb_report_dates")return {data:{advancement_uploaded_at:null,merit_badge_uploaded_at:null}};
    if(name==="get_toolbox_dashboard_counts")return {data:{active_scouts:12,adult_leaders:4,active_patrols:2}};
    throw Error("Unexpected RPC: "+name);
   }};
   const el=id=>document.getElementById(id);
   window.__setCards=(count,reverse=false)=>{
    const buttons=Array.from({length:count},(_,index)=>({id:"button-"+(index+1),label:"Resource "+(index+1),icon:index%2?"file":"book",kind:"website",target:"https://example.invalid/"+(index+1),roles:["everyone"],hidden:false,dashboard:true,dashboardOrder:reverse?count-index:index+1}));
    layout={items:[{id:"page",label:"Resources",hidden:false,sections:[{id:"section",label:"Resources",hidden:false,buttons}]}]};
    allowed=new Set(buttons.map(button=>button.id));
   };
   window.__delayNextFile=()=>{window.__fileRequestStarted=false;nextFileGate=new Promise(resolve=>{window.__releaseFile=resolve;});};
   window.__delayLayout=()=>{layoutGate=new Promise(resolve=>{window.__releaseLayout=()=>{layoutGate=null;resolve();};});};
   window.__setCardsWaiting=(count)=>{window.__setCards(count);allowed=new Set();};
   window.__completeNavigationLoad=()=>{allowed=new Set(layout.items.flatMap(item=>item.sections.flatMap(section=>section.buttons.map(button=>button.id))));};
   window.__setRestrictedCards=()=>{
    const buttons=[{id:"allowed-1",label:"Allowed resource",icon:"file",kind:"website",target:"https://example.invalid/a",hidden:false,dashboard:true,dashboardOrder:2},{id:"blocked",label:"Blocked resource",icon:"book",kind:"website",target:"https://example.invalid/b",hidden:false,dashboard:true,dashboardOrder:1},{id:"allowed-2",label:"Second allowed",icon:"book",kind:"website",target:"https://example.invalid/c",hidden:false,dashboard:true,dashboardOrder:3}];
    layout={items:[{id:"page",label:"Resources",hidden:false,sections:[{id:"section",label:"Resources",hidden:false,buttons}]}]};
    allowed=new Set(["allowed-1","allowed-2"]);
   };
   window.__opened=opened;
   window.__setLatest=(file,failed=false,show=true,behavior="newest-file")=>{dashboardFile=file;driveFailure=failed;layout={items:[{id:"page",label:"Resources",hidden:false,sections:[{id:"section",label:"Resources",hidden:false,buttons:[{id:"drive-button",label:"Meeting Plans",icon:"file",kind:"google-folder",target:"https://drive.google.com/drive/folders/folder_123456789",hidden:false,dashboard:true,dashboardOrder:1,dashboardOpenBehavior:behavior,dashboardShowFilename:show,dashboardIncludeSubfolders:false,dashboardExcludedFolders:[]}]}]}]};allowed=new Set(["drive-button"]);};
   window.__dashboard=window.createBasecampDashboard({client,el,icon:name=>{const icon=document.createElement("span");icon.className="nav-icon";icon.dataset.icon=name;return icon;},getUnit:()=>"fictional-unit",getGeneration:()=>1,canOpen:()=>true,navigate:()=>{},dateKey:()=>"",eventWhen:()=>"",eventLink:()=>"",eventOpen:()=>{},openAssignment:button=>{opened.push(button.id);return true;},openDashboardFile:(button,file)=>{opened.push(button.id+":"+file.id);return true;},assignmentAvailable:button=>allowed.has(button.id)});
  });
  await page.evaluate(()=>{window.__setCards(2);window.__delayLayout();window.__opening=window.__dashboard.open();});
  await page.waitForFunction(()=>document.getElementById("dashboard-scout-count").textContent==="12"&&document.getElementById("dashboard-advancement-report-date").textContent==="Not uploaded");
  assert.equal(await page.locator(".dashboard-configurable-card").count(),0,"counts and report dates render while layout is blocked");
  await page.evaluate(async()=>{window.__releaseLayout();await window.__opening;});
  assert.equal(await page.locator(".dashboard-configurable-card").count(),2);
  for(let count=0;count<=4;count++){
   await page.evaluate(count=>window.__setCards(count,count===2),count);
   await page.evaluate(()=>window.__dashboard.open());
   const cards=page.locator("#dashboard-configurable-cards .dashboard-configurable-card");
   assert.equal(await cards.count(),count,count+" configured resources are displayed");
   assert.equal(await page.locator("#dashboard-scoutbook-card").count(),1,"Scoutbook Reports remains permanent");
   const titles=await cards.locator("h3 > span:last-child").allTextContents();
   const expected=Array.from({length:count},(_,index)=>"Resource "+(count===2?2-index:index+1));
   assert.deepEqual(titles,expected,"Dashboard order follows the independent position field");
   const columnCount=await page.locator("#dashboard-document-row").evaluate(row=>getComputedStyle(row).gridTemplateColumns.split(" ").length);
   assert.equal(columnCount,count+1,"Desktop columns fill the row, including Scoutbook Reports");
  }
  await page.evaluate(async()=>{
   window.__setCardsWaiting(2);
   await window.__dashboard.open();
   window.__initialCardCount=document.querySelectorAll("#dashboard-configurable-cards .dashboard-configurable-card").length;
   await new Promise(resolve=>setTimeout(resolve,20));
   window.__completeNavigationLoad();
   await window.__dashboard.refreshConfiguredCards();
  });
  assert.equal(await page.evaluate(()=>window.__initialCardCount),0,"cards stay permission-filtered while navigation data is still loading");
  assert.equal(await page.locator("#dashboard-configurable-cards .dashboard-configurable-card").count(),2,"configured cards render automatically after delayed navigation data loads");
  await page.setViewportSize({width:800,height:900});
  assert.equal(await page.locator("#dashboard-document-row").evaluate(row=>getComputedStyle(row).gridTemplateColumns.split(" ").length),2,"Tablet layout wraps into two columns");
  assert.equal(await page.locator("#dashboard-scoutbook-card").evaluate(card=>getComputedStyle(card).gridColumn),"1 / -1","Last odd card fills the tablet row");
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.locator("#dashboard-document-row").evaluate(row=>getComputedStyle(row).gridTemplateColumns.split(" ").length),1,"Mobile layout stacks cards");
  await page.evaluate(()=>window.__setRestrictedCards());
  await page.setViewportSize({width:1600,height:900});
  await page.evaluate(()=>window.__dashboard.open());
  assert.deepEqual(await page.locator("#dashboard-configurable-cards .dashboard-configurable-card h3 > span:last-child").allTextContents(),["Allowed resource","Second allowed"],"Member-specific button permissions suppress unavailable Dashboard cards");
  await page.getByRole("button",{name:"Open Allowed resource"}).click();
  assert.deepEqual(await page.evaluate(()=>window.__opened),["allowed-1"],"Dashboard card opens its source button");
  await page.evaluate(()=>window.__setLatest({id:"drive_file_12345",name:"Latest meeting plan.pdf",url:"https://drive.google.com/open?id=drive_file_12345",mime_type:"application/pdf",modified_time:"2026-12-18T16:30:00Z"},false));
  await page.evaluate(()=>window.__dashboard.open());
  await page.getByText("Latest meeting plan.pdf").waitFor();
  assert.equal(await page.locator(".dashboard-newest-filename").textContent(),"Latest meeting plan.pdf","newest supported file name is shown");
  assert.equal(await page.locator(".dashboard-newest-file-row").evaluate(row=>getComputedStyle(row).display),"flex","filename and modification date use the existing responsive row");
  assert.equal(await page.locator(".dashboard-document-updated").textContent(),"Last updated: Dec 18, 2026");
  assert.equal(await page.locator(".dashboard-configurable-card").getByRole("button").evaluate(el=>{const b=el.getBoundingClientRect(),c=el.closest("article").getBoundingClientRect();return Math.abs(b.width-c.width)<=2&&Math.abs(b.height-c.height)<=2;}),true,"full card is the primary opening control");
  await page.getByRole("button",{name:"Open Latest meeting plan.pdf"}).click();
  assert.deepEqual(await page.evaluate(()=>window.__opened),["allowed-1","drive-button:drive_file_12345"],"newest-file card opens through the existing document viewer callback");
  await page.evaluate(()=>window.__setLatest(null,true));
  await page.evaluate(()=>window.__dashboard.open());
  assert.equal(await page.locator(".dashboard-newest-filename").textContent(),"Latest meeting plan.pdf","temporary provider failure retains the prior successful file");
  await page.evaluate(()=>window.__setLatest(null,false));
  await page.evaluate(()=>window.__dashboard.open());
  await page.getByText("No documents available").waitFor();
  assert.equal(await page.locator(".dashboard-newest-filename").textContent(),"No documents available","empty folder state is clear");
  assert.equal(await page.getByRole("button",{name:"Open Meeting Plans"}).isDisabled(),true,"empty folder does not offer a stale Open action");
  await page.evaluate(()=>window.__setLatest({id:"drive_file_12345",name:"Hidden filename.pdf",url:"https://drive.google.com/open?id=drive_file_12345",mime_type:"application/pdf",modified_time:"2026-12-18T16:30:00Z"},false,false));
  await page.evaluate(()=>window.__dashboard.open());
  await page.getByRole("button",{name:"Open Hidden filename.pdf"}).waitFor();
  assert.equal(await page.locator(".dashboard-newest-filename").isHidden(),true,"filename checkbox hides filenames while leaving file opening available");
  await page.evaluate(()=>window.__setLatest(null,false,false));
  await page.evaluate(()=>window.__dashboard.open());
  await page.getByText("No documents available").waitFor();
  assert.equal(await page.locator(".dashboard-newest-filename").isHidden(),false,"empty state remains visible when filename display is unchecked");
  await page.evaluate(()=>window.__setLatest({id:"drive_file_12345",name:"Folder document.pdf",url:"https://drive.google.com/open?id=drive_file_12345",mime_type:"application/pdf",created_time:"2026-12-01T12:00:00Z",modified_time:"2026-12-20T12:00:00Z"},false,true,"destination"));
  await page.evaluate(()=>window.__dashboard.open());
  await page.getByText("Folder document.pdf").waitFor();
  assert.equal(await page.locator(".dashboard-document-updated").textContent(),"Last updated: Dec 20, 2026");
  await page.getByRole("button",{name:"Open Meeting Plans"}).click();
  assert.equal(await page.evaluate(()=>window.__opened.at(-1)),"drive-button","folder destination remains the opening action");
  // A pending request owned by an old render must never block the new cards.
  await page.evaluate(()=>{
   window.__setLatest({id:"old_file_12345",name:"Old pending document.pdf",url:"https://drive.google.com/open?id=old_file_12345",mime_type:"application/pdf"});
   window.__delayNextFile();
   void window.__dashboard.refreshConfiguredCards();
  });
  await page.waitForFunction(()=>window.__fileRequestStarted===true);
  await page.evaluate(()=>{
   window.__setLatest({id:"new_file_12345",name:"New document.pdf",url:"https://drive.google.com/open?id=new_file_12345",mime_type:"application/pdf",modified_time:"2026-12-21T12:00:00Z"});
   return window.__dashboard.refreshConfiguredCards();
  });
  await page.getByText("New document.pdf").waitFor();
  await page.evaluate(async()=>{window.__releaseFile();await Promise.resolve();});
  assert.equal(await page.locator(".dashboard-newest-filename").textContent(),"New document.pdf","stale request cannot block or overwrite replacement card metadata");
  console.log("PASS: delayed navigation-data load, zero to four cards, independent order, permanent Scoutbook Reports, permissions, latest-file display/open, temporary failure retention, empty state and responsive layouts.");
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
