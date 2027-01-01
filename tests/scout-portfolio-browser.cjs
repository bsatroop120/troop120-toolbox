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
  await page.route("https://lh3.googleusercontent.com/**",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="green"/></svg>'}));
  await page.setContent('<html data-basecamp-theme="denim-linen" data-basecamp-appearance="light"><body><img id="google-avatar" src="https://lh3.googleusercontent.com/fixture" hidden><main class="workspace" id="main"><section id="workspace" class="workspace-grid"><aside id="troop-sidebar" class="sidebar"></aside>'+fragment("advancement-navigation","aside")+'<div class="panel">'+fragment("advancement-panel","section")+fragment("mb-guidelines-dialog","dialog")+'</div></section></main></body></html>');
  // Keep the actual loaded CSS cascade, including theme and responsive sheets.
  for(const match of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="\.\/([^"?]+)(?:\?[^"]*)?"/g))await page.addStyleTag({path:"docs/"+match[1]});
  for(const f of ["scoutbook-overlay","merit-badge-editions","login-race","annual-calendar-model","annual-calendar-pdf","scout-portfolio-output","scout-portfolio","browser-history","advancement"])await page.addScriptTag({path:"docs/"+activeAsset(f)});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id);
   el("google-avatar").hidden=false;window.ownFixtureScout="a";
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
    message:(id,text)=>el(id).textContent=text,getUnit:()=>"unit",getOwnScoutId:()=>window.ownFixtureScout,getGeneration:()=>1,
    pageState:historyApi.pageState,navigate,goBack:historyApi.backAdvancement});
   function navigate(view,scout){
    if(!app.canLeave())return false;
    historyApi.record(["advancement-panel",view,scout]);void app.open(view,scout);return true;
   }
   el("advancement-panel").hidden=false;window.reopenPortfolio=()=>navigate("rank-overview","a");navigate("rank-overview","a");
  });
  const screen=page.locator(".av-screen"),click=async t=>screen.getByText(t,{exact:true}).first().click();
  const ready=async()=>page.waitForSelector(".av-screen .av-tool:not(:disabled)");
  try{
   await ready();
   assert.equal(await page.locator(".av-tile").count(),6);
   assert.equal(await page.locator(".av-card").count(),4);
   assert.equal(await page.locator(".av-resource").count(),10);
   await page.waitForSelector(".av-avatar img");
   assert.match(await page.locator(".av-source").innerText(),/Advancement source: Scoutbook.*Last Scoutbook import.*Attendance source: BASE C.A.M.P./);
   assert.equal(await page.locator(".av-current .av-link").evaluate(b=>getComputedStyle(b).borderTopWidth),"0px");
   async function checkLayout(count){
    for(const width of [1600,1280,390,360]){
     await page.setViewportSize({width,height:800});
     await page.evaluate(width=>document.body.classList.toggle("mobile-basecamp",width<700),width);
     for(const mode of ["light","dark"]){
      await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
      const layout=await page.locator(".av-strip").evaluate(strip=>{
       const rect=e=>e.getBoundingClientRect(),tiles=[...strip.children];
       return {width:strip.clientWidth,scroll:strip.scrollWidth,tiles:tiles.map(t=>{
        const label=t.querySelector(".av-rank-label"),name=[...label.children].find(e=>getComputedStyle(e).display!=="none"),value=t.querySelector("strong"),bar=t.querySelector(".av-meter"),r=rect(t),n=rect(name),v=rect(value),m=rect(bar);
        return {top:r.top,width:r.width,display:getComputedStyle(t).display,radius:getComputedStyle(t).borderRadius,labelRight:n.right,valueLeft:v.left,labelTop:n.top,valueTop:v.top,barTop:m.top,barHeight:m.height,barWidth:m.width,contentWidth:t.clientWidth-parseFloat(getComputedStyle(t).paddingLeft)-parseFloat(getComputedStyle(t).paddingRight)};
       })};
      });
      assert.equal(layout.tiles.length,count);
      assert.equal(new Set(layout.tiles.map(t=>t.top)).size,1,JSON.stringify(layout));
      assert.ok(layout.scroll<=layout.width+1,JSON.stringify(layout));
      assert.ok(Math.max(...layout.tiles.map(t=>t.width))-Math.min(...layout.tiles.map(t=>t.width))<=1);
      for(const t of layout.tiles){
       assert.equal(t.display,"grid");assert.equal(t.radius,"8px");
       assert.ok(t.labelRight<=t.valueLeft+1,JSON.stringify(t));
       assert.ok(Math.abs(t.labelTop-t.valueTop)<5,JSON.stringify(t));
       assert.equal(t.barHeight,5);assert.ok(Math.abs(t.barWidth-t.contentWidth)<=1);
       assert.ok(t.barTop>t.labelTop&&t.barTop>t.valueTop);
      }
     }
    }
    await page.setViewportSize({width:1600,height:900});
    await page.evaluate(()=>{document.body.classList.remove("mobile-basecamp");document.documentElement.dataset.basecampAppearance="light";});
    const alignment=await page.locator(".av-grid").evaluate(grid=>{
     const cards=[...grid.children],first=cards.slice(0,3).map(c=>c.querySelector(".av-resource").getBoundingClientRect().top);
     return {tops:cards.map(c=>c.getBoundingClientRect().top),first,heights:cards.map(c=>c.getBoundingClientRect().height),purpleGap:cards[3].querySelector("nav").getBoundingClientRect().top-cards[3].querySelector("h3").getBoundingClientRect().bottom};
    });
    assert.equal(new Set(alignment.tops).size,1,JSON.stringify(alignment));
    assert.ok(Math.max(...alignment.first)-Math.min(...alignment.first)<=1,JSON.stringify(alignment));
    assert.ok(Math.max(...alignment.heights)-Math.min(...alignment.heights)<=1,JSON.stringify(alignment));
    assert.ok(alignment.purpleGap<=12,JSON.stringify(alignment));
   }
   await checkLayout(6);
   // Reopen as the parent/guardian to retain existing workbook permission coverage.
   await page.evaluate(()=>{window.ownFixtureScout=null;reopenPortfolio();});await ready();
   assert.equal(await page.locator(".av-avatar").innerText(),"TS");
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
   assert.equal(await page.locator(".av-avatar").innerText(),"OS");
   // Stress the widest possible percentage on all seven tiles, including
   // otherwise unavailable progress, without changing the fixture records.
   await page.locator(".av-tile strong").evaluateAll(nodes=>nodes.forEach(n=>n.textContent="100%"));
   await checkLayout(7);
   assert.doesNotMatch(await page.locator(".av-identity").innerText(),/Test Scout/);
   assert.deepEqual(errors,[]);
   console.log("Portfolio reports, workbook access, history, responsive ranks, attendance filters and PDF passed");
   await require("./patrol-attendance-browser.cjs")(browser);
  }catch(err){console.error((await page.locator("#advancement-panel").innerText()).slice(0,550));throw err;}
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
