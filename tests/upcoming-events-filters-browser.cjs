"use strict";
// Run with node tests/upcoming-events-filters-browser.cjs using Playwright.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const docs=path.join(__dirname,"..","docs"),html=fs.readFileSync(path.join(docs,"index.html"),"utf8"),app=fs.readFileSync(path.join(docs,activeAsset("app-email-auth")),"utf8");
const panel=html.slice(html.indexOf('<section id="overview-panel"'),html.indexOf('<section id="event-details-panel"')).replace('id="overview-panel" hidden','id="overview-panel"').replace('data-annual-release hidden','data-annual-release');
const functions=app.slice(app.indexOf("  const bandDate="),app.indexOf("  async function loadBand("));
assert.ok(functions.startsWith("  const bandDate=")&&functions.includes("function selectedBandHomeEvents"));
const resetOnOpen=app.match(/if\(id==="overview-panel"&&el\("overview-panel"\)\.hidden\)\{resetBandMeetingFilters\(\);redrawBandHome\(\);\}/)?.[0];
assert.ok(resetOnOpen,"reopening the page must reset both filters");
const events=["Fictional Outing","Troop Meeting","PLC Meeting","Parent Committee Meeting","Troop Meeting","No Troop Meeting"].map((title,i)=>{
 const d=new Date();d.setUTCMonth(d.getUTCMonth()+i+1,10);d.setUTCHours(15,0,0,0);
 return {title,source:i===4?"supplemental:fixture":"scoutbook",starts_at:d.toISOString(),ends_at:new Date(+d+3600000).toISOString()};
});
async function run(){
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [1440,1280,390,320]){
   const page=await browser.newPage({viewport:{width,height:900}}); page.on("pageerror",e=>console.error(e));
   await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body'+(width<700?' class="mobile-basecamp"':'')+'><main id="main" class="workspace"><section id="workspace" class="workspace-grid"><aside id="troop-sidebar" class="sidebar"'+(width<700?' hidden':'')+'></aside><aside id="resources-navigation" class="leadership-navigation" hidden></aside><div class="panel">'+panel+'</div></section></main><section id="dashboard-panel" hidden></section></body></html>');
   for(const file of linkedAssets(html).filter(f=>f.endsWith(".css")))await page.addStyleTag({path:path.join(docs,file)});
   await page.addScriptTag({content:
    'const el=id=>document.getElementById(id), bandUnit="fixture"; let bandMonthOverride="",bandHomeSnapshot=null;'+
    'window.BasecampSupplementalEvents={isEvent:e=>e.source.startsWith("supplemental:"),label:()=>"Fixture calendar"};window.BasecampEventSources={label:()=>"Scoutbook"};'+
    'const nextOuting={setEvents(){}},dashboard={events(e){window.dashboardTitles=e.map(x=>x.title)}},personalDashboard={setEvents(e){window.personalTitles=e.map(x=>x.title)}},eventChat={trigger(){return null}},rsvp={button:()=>document.createElement("span"),refresh(){}};'+
    'function message(id,s){el(id).textContent=s} function showEventDetails(){}'+functions+
    ';window.reopen=()=>{el("overview-panel").hidden=true;const id="overview-panel";'+resetOnOpen+'el("overview-panel").hidden=false;};'+
    'renderBandEvents("home",'+JSON.stringify(events)+',null);'
   });
   const plc=page.locator("#band-show-leadership"),troop=page.locator("#band-show-troop-meetings"),month=page.locator("#band-home-month");
   const titles=()=>page.locator("#band-home-events .band-event-title").allTextContents();
   const expectedDefault=["Fictional Outing","Troop Meeting","No Troop Meeting"];
   assert.equal(await plc.isChecked(),false);assert.equal(await troop.isChecked(),false);assert.deepEqual(await titles(),expectedDefault);
   const originalMonths=await month.locator("option").count();
   await troop.check();assert.deepEqual(await titles(),["Fictional Outing","Troop Meeting","Troop Meeting","No Troop Meeting"]);
   assert.equal(await month.locator("option").count(),originalMonths+1);
   await plc.check();assert.deepEqual(await titles(),events.map(e=>e.title));
   await troop.uncheck();assert.deepEqual(await titles(),["Fictional Outing","PLC Meeting","Parent Committee Meeting","Troop Meeting","No Troop Meeting"]);
   assert.deepEqual(await page.evaluate(()=>window.dashboardTitles),expectedDefault);
   assert.deepEqual(await page.evaluate(()=>window.personalTitles),["Fictional Outing","No Troop Meeting"]);
   await troop.check();await month.selectOption({index:2});assert.deepEqual(await titles(),["Troop Meeting"]);
   await troop.uncheck();assert.equal(await month.inputValue(),"");assert.equal(await month.locator("option").count(),originalMonths+2);
   await troop.check();await page.evaluate(()=>window.reopen());assert.equal(await plc.isChecked(),false);assert.equal(await troop.isChecked(),false);assert.deepEqual(await titles(),expectedDefault);
   const layout=await page.locator(".band-heading-filter").evaluate(node=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    return {tops:["band-home-month","band-show-leadership","band-show-troop-meetings"].map(id=>rect(id).top+rect(id).height/2),width:node.clientWidth,scroll:node.scrollWidth,body:document.documentElement.scrollWidth,viewport:innerWidth};
   });
   if(width>=1280)assert.ok(Math.max(...layout.tops)-Math.min(...layout.tops)<3,JSON.stringify(layout));
   assert.ok(layout.scroll<=layout.width+1&&layout.body<=layout.viewport+1,JSON.stringify(layout));
   // Use Eastern calendar dates, including a UTC date in the preceding local month.
   const samples=["2032-01-02T15:00:00Z","2032-02-01T02:00:00Z","2032-02-03T15:00:00Z","2032-03-04T15:00:00Z"].map((starts_at,i)=>({title:"Sample outing "+i,source:i===2?"supplemental:fixture":"scoutbook",starts_at,ends_at:new Date(Date.parse(starts_at)+3600000).toISOString()}));
   await page.evaluate(samples=>renderBandEvents("home",samples,null),samples);
   const badges=page.locator("#band-home-events .band-event-date");
   assert.equal(await badges.count(),4);
   for(const theme of ["forest","denim-linen","blue-ridge"]){
    await page.evaluate(theme=>document.documentElement.dataset.basecampTheme=theme,theme);
    for(const mode of ["light","dark"]){
     await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
     const colors=await badges.evaluateAll(nodes=>nodes.map(n=>({tone:n.dataset.monthTone,bg:getComputedStyle(n).backgroundColor,fg:getComputedStyle(n).color})));
     const odd=mode==="light"?{tone:"odd",bg:"rgb(226, 234, 245)",fg:"rgb(39, 76, 118)"}:{tone:"odd",bg:"rgb(38, 62, 85)",fg:"rgb(237, 243, 245)"};
     const even=mode==="light"?{tone:"even",bg:"rgb(229, 239, 226)",fg:"rgb(36, 91, 69)"}:{tone:"even",bg:"rgb(40, 71, 51)",fg:"rgb(237, 243, 245)"};
     assert.deepEqual(colors,[odd,odd,even,odd],theme+" "+mode+" "+width);
    }
   }
   await page.close();console.log(width+"px: filters, month choices, reopen reset, dashboard isolation, layout and monthly badge colors passed");
  }
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});
