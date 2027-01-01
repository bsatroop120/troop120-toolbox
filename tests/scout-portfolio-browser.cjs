"use strict";
const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict");
const {activeAsset}=require("./active-assets.cjs");
async function run(){
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:820}}),errors=[];
  page.setDefaultTimeout(3500);
  page.on("pageerror",error=>{errors.push(error.message);console.error(error);});
  const html=fs.readFileSync("docs/index.html","utf8");
  const fragment=(id,tag)=>html.match(new RegExp('<'+tag+' id="'+id+'"[^>]*>[\\s\\S]*?</'+tag+'>'))[0];
  await page.setContent('<body><main id="main"><section id="workspace"><div class="panel">'+fragment("advancement-navigation","aside")+fragment("advancement-panel","section")+fragment("mb-guidelines-dialog","dialog")+'</div></section></main></body>');
  for(const f of ["styles","advancement-nav","section-resource-buttons","scout-portfolio"])await page.addStyleTag({path:"docs/"+activeAsset(f,"css")});
  for(const f of ["scoutbook-overlay","merit-badge-editions","login-race","annual-calendar-model","annual-calendar-pdf","scout-portfolio-output","scout-portfolio","browser-history","advancement"])await page.addScriptTag({path:"docs/"+activeAsset(f)});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id);
   const scope=[{scout_id:"a",display_name:"Test Scout",can_edit:true},{scout_id:"b",display_name:"Other Scout",can_edit:false}];
   const snapshot={rank_rows:[["Scout","","","1/1/2025"],["Tenderfoot","1a","Equipment",""],["Tenderfoot","1b","Camping","1/2/2025"]],
    badge_rows:[["Cycling","6/1/2025"],["Swimming","4/1/2025"],["Hiking","23%"],["Cooking","45%"]],mb_progress:[{badge_name:"Cooking",remaining:"1a",edition_year:2025,started_on:"2025-01-01"}]};
   const today=BasecampPeriods.easternToday(),calendar=BasecampAnnualModel.defaultCatalog(),type="custom_"+"1".repeat(32);
   calendar.types.push({key:type,label:"Unit type"});
   const rows=["present","absent","unmarked","excused"].map(status=>({title:"Test event",code:"outing",matched:true,date:today,override_type:type,status}));
   rows.push({title:"Activity",date:today,status:"present",code:"retired",name:"Old type"},{title:"PLC Meeting",date:today,status:"present",code:"other"});
   const client={async rpc(name,args){
    if(args.p_unit_id!=="unit"||args.p_scout_id&&!scope.some(s=>s.scout_id===args.p_scout_id))throw Error("scope");
    if(name==="get_toolbox_advancement_access")return {data:{staff:false,scouts:scope}};
    if(name==="get_toolbox_scoutbook_advancement")return {data:args.p_scout_id==="a"?snapshot:null};
    if(name==="get_toolbox_scout_portfolio_attendance")return {data:{rows,types:calendar.types}};
    return {data:null};
   },from(){return {select(){return this;},eq(){return this;},limit(){return {data:[]};},data:[]};}};
   window.fetch=async()=>({ok:true,json:async()=>({schema:1,badges:[]})});
   const historyApi=createBasecampBrowserHistory(window,(_id,view,scout)=>navigate(view,scout));
   historyApi.pageState.bind("actor","unit",1);
   const app=createBasecampAdvancement({el,client,icon:()=>{const s=document.createElement("span");s.append(document.createElement("path"));return s;},
    message:(id,text)=>el(id).textContent=text,getUnit:()=>"unit",getOwnScoutId:()=>null,getGeneration:()=>1,
    pageState:historyApi.pageState,navigate,goBack:historyApi.backAdvancement});
   function navigate(view,scout){
    if(!app.canLeave())return false;
    historyApi.record(["advancement-panel",view,scout]);void app.open(view,scout);return true;
   }
   el("advancement-panel").hidden=false;navigate("rank-overview","a");
  });
  const screen=page.locator(".av-screen"),click=async t=>screen.getByText(t,{exact:true}).first().click();
  const ready=async()=>page.waitForSelector(".av-screen .av-tool:not(:disabled)");
  try{
   await ready();
   assert.equal(await page.locator(".av-tile").count(),6);
   assert.equal(await page.locator(".av-card").count(),4);
   assert.equal(await page.locator(".av-resource").count(),10);
   for(const width of [1280,360]){
    await page.setViewportSize({width,height:800});
    const bounds=await page.locator(".av-strip").evaluate(strip=>({tops:[...strip.children].map(t=>t.offsetTop),width:strip.clientWidth,scroll:strip.scrollWidth}));
    assert.equal(new Set(bounds.tops).size,1,JSON.stringify(bounds));
    assert.ok(bounds.scroll<=bounds.width+1,JSON.stringify(bounds));
   }
   await click("Troop Activity Attendance");await ready();
   await click("Unit type");
   assert.equal(await page.locator(".av-table").last().locator("tbody tr").count(),2);
   await click("← Back");await page.waitForSelector(".av-tile");
   await click("Rank Progress");await page.waitForSelector(".av-check");
   assert.equal(await page.locator(".av-check input").isChecked(),false);
   await page.locator(".av-check input").click();
   await page.locator(".av-table").getByText("Tenderfoot",{exact:true}).first().click();
   await page.waitForSelector(".advancement-requirement textarea");
   assert.equal(await page.locator(".advancement-requirement textarea").first().isEditable(),false);
   await page.click(".av-workbook-back");await page.waitForSelector(".av-check");
   assert.equal(await page.locator(".av-check input").isChecked(),true);
   await click("← Back");await page.waitForSelector(".av-tile");
   await click("Eagle Merit Badge Progress");await ready();
   assert.match(await screen.innerText(),/1 of 13/);
   await click("← Back");await page.waitForSelector(".av-tile");
   await page.locator(".av-blue").getByText("Outstanding Requirements").click();await ready();
   assert.equal(await page.locator('[data-control="badge"]').inputValue(),"cooking");
   await click("← Back");await page.waitForSelector(".av-tile");
   for(const id of ["history","badges","earned","summary","meetings","rank"]){
    const title=await page.evaluate(id=>BasecampPortfolio.titles[id],id);
    if(id==="rank")await page.locator(".av-green").getByText("Outstanding Requirements").click();else await click(title);
    await ready();assert.ok(await screen.locator(".av-body").innerText());
    await click("← Back");await page.waitForSelector(".av-tile");
   }
   const [download]=await Promise.all([page.waitForEvent("download"),page.click('[title="Download PDF"]')]);
   const bytes=fs.readFileSync(await download.path()).toString("latin1");
   assert.equal(bytes.slice(0,5),"%PDF-");
   assert.ok((bytes.match(/\/Type \/Page /g)||[]).length>=2);
   if(process.env.TEST_PDF)await download.saveAs(process.env.TEST_PDF);
   await page.selectOption("#advancement-scout","b");await ready();
   assert.match(await screen.innerText(),/Other Scout/);
   assert.equal(await page.locator(".av-tile").count(),7);
   assert.doesNotMatch(await page.locator(".av-identity").innerText(),/Test Scout/);
   assert.deepEqual(errors,[]);
   console.log("Portfolio reports, workbook access, history, responsive ranks, attendance filters and PDF passed");
  }catch(err){console.error((await page.locator("#advancement-panel").innerText()).slice(0,550));throw err;}
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
