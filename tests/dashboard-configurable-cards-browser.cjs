const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const admin=fs.readFileSync("docs/administration-layout-v2.js","utf8");
const migration=fs.readFileSync("supabase/migrations/20261222120000_configurable_dashboard_button_cards.sql","utf8");
assert.match(admin,/field\("Show on Dashboard",dashboardToggle\)/);
assert.match(admin,/Dashboard cards: .*of 4 assigned/);
assert.match(migration,/dashboard_count>4/);
assert.doesNotMatch(admin,/#dashboard-plc-title/);

async function run(){
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:900}});
  await page.setContent('<html><body><section id="dashboard-panel"><button id="dashboard-refresh"></button><div id="dashboard-announcement-ticker" hidden><button id="dashboard-ticker-toggle"><span class="ticker-pause-icon"></span><span class="ticker-play-icon"></span></button><button id="dashboard-ticker-prev"></button><button id="dashboard-ticker-next"></button><div id="dashboard-ticker-message"></div></div><div id="dashboard-count-status"></div><div id="dashboard-event-status"></div><div id="dashboard-events"></div><div id="dashboard-announcements"></div><div id="dashboard-scout-count"></div><div id="dashboard-leader-count"></div><div id="dashboard-patrol-count"></div><div id="dashboard-document-row" class="dashboard-row dashboard-document-row" data-card-count="1"><div id="dashboard-configurable-cards" class="dashboard-configurable-cards"></div><article id="dashboard-scoutbook-card" class="dashboard-card dashboard-document-card dashboard-advancement-report-card"><header class="dashboard-card-heading"><h3>Scoutbook Reports</h3><button data-dashboard-route="scoutbook"></button></header><p id="dashboard-advancement-report-date"></p><p id="dashboard-merit-report-date"></p></article></div></section></body></html>');
  await page.addStyleTag({content:fs.readFileSync("docs/dashboard-v9.css","utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/dashboard-v18.js","utf8")});
  await page.evaluate(()=>{
   let layout={items:[]},allowed=new Set(),opened=[];
   const client={rpc:async(name,args)=>{
    if(name==="get_toolbox_admin_navigation_layout"){window.__dashboardUnit=args.p_unit_id;return {data:structuredClone(layout)};}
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
   window.__setRestrictedCards=()=>{
    const buttons=[{id:"allowed-1",label:"Allowed resource",icon:"file",kind:"website",target:"https://example.invalid/a",hidden:false,dashboard:true,dashboardOrder:2},{id:"blocked",label:"Blocked resource",icon:"book",kind:"website",target:"https://example.invalid/b",hidden:false,dashboard:true,dashboardOrder:1},{id:"allowed-2",label:"Second allowed",icon:"book",kind:"website",target:"https://example.invalid/c",hidden:false,dashboard:true,dashboardOrder:3}];
    layout={items:[{id:"page",label:"Resources",hidden:false,sections:[{id:"section",label:"Resources",hidden:false,buttons}]}]};
    allowed=new Set(["allowed-1","allowed-2"]);
   };
   window.__opened=opened;
   window.__dashboard=window.createBasecampDashboard({client,el,icon:name=>{const icon=document.createElement("span");icon.className="nav-icon";icon.dataset.icon=name;return icon;},getUnit:()=>"fictional-unit",getGeneration:()=>1,canOpen:()=>true,navigate:()=>{},dateKey:()=>"",eventWhen:()=>"",eventLink:()=>"",eventOpen:()=>{},openAssignment:button=>{opened.push(button.id);return true;},assignmentAvailable:button=>allowed.has(button.id)});
  });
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
  console.log("PASS: zero to four cards, independent order, permanent Scoutbook Reports, permission filtering, desktop/tablet/mobile layouts and button destinations.");
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
