"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),R=require("../docs/annual-calendar-release-v1.js"),{activeAsset}=require("./active-assets.cjs");
const adult={active:true,member_type:"adult"},scout={active:true,member_type:"youth"};
const c={unit:"fixture-unit",actor:"fixture-actor",member:adult,roles:["admin"]};
test("release policy fails closed and pilot is restricted to active adult administrators",()=>{
 assert.equal(R.eligible("off",adult,["admin"]),false);
 assert.equal(R.eligible("unexpected",adult,["admin"]),false);
 assert.equal(R.eligible("admin-pilot",adult,["admin"]),true);
 assert.equal(R.eligible("admin-pilot",adult,["leader"]),false);
 assert.equal(R.eligible("admin-pilot",scout,["admin"]),false);
 assert.equal(R.eligible("everyone",scout,["scout"]),true);
 assert.equal(R.eligible("everyone",{...scout,active:false},["scout"]),false);
 assert.equal(R.eligible("everyone",adult,[]),false);
});
test("no new RPC when off or ineligible; only exact true readiness enables access",async()=>{
 const calls=[],client={rpc:async(name,args)=>{calls.push({name,args});return {data:true};}};
 assert.equal(await R.ready(client,{...c,stage:"off"}),false);
 assert.equal(await R.ready(client,{...c,stage:"admin-pilot",roles:["parent"]}),false);
 assert.equal(calls.length,0);
 assert.equal(await R.ready(client,{...c,stage:"admin-pilot"}),true);
 assert.deepEqual(calls,[{name:"get_toolbox_annual_calendar_release_readiness",args:{p_unit_id:c.unit,p_expected_actor:c.actor}}]);
 for(const response of [{data:false},{data:null},{data:"true"},{error:{message:"unavailable"},data:true}]){
  assert.equal(await R.ready({rpc:async()=>response},{...c,stage:"everyone"}),false);
 }
 assert.equal(await R.ready({rpc:async()=>{throw Error("fixture offline");}},{...c,stage:"everyone"}),false);
});
test("release controls and direct annual routes are hidden until readiness is verified",()=>{
 const controls=[{hidden:false},{hidden:false},{hidden:false}],doc={querySelectorAll:q=>{assert.equal(q,"[data-annual-release]");return controls;}};
 R.setControls(doc,false);assert.ok(controls.every(e=>e.hidden));
 R.setControls(doc,true);assert.ok(controls.every(e=>!e.hidden));
 R.setControls(doc,false);assert.ok(controls.every(e=>e.hidden));
 for(const panel of ["annual-calendar-panel","calendar-sources-admin-panel"]){assert.equal(R.canOpen(panel,false),false);assert.equal(R.canOpen(panel,true),true);}
 assert.equal(R.canOpen("overview-panel",false),true);
 assert.equal(R.canOpen("dashboard-panel",false),true);
});
test("active application uses guarded annual routes and preserves existing event feeds",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(app.includes('annualReleaseAvailable=available===true'));
 assert.ok(app.includes('if(!annualReleaseAvailable&&["annual-calendar-panel","calendar-sources-admin-panel"].includes(id))return;'));
 assert.ok(app.includes('if(annualReleaseAvailable)allowedPanels.add("annual-calendar-panel")'));
 assert.ok(app.includes('if(annualReleaseAvailable)addNav("calendar-sources-admin-panel"'));
 assert.ok(app.includes('const includeSupplemental=scope==="home"&&annualReleaseAvailable;'));
 assert.ok(app.includes('const additionalPromise=includeSupplemental?overlays.read(client,unit):Promise.resolve(null)'));
 assert.ok(app.includes('if(!includeSupplemental){'));
 assert.match(app,/if\(includeSupplemental\)\{\s*additional=await additionalPromise/);
 assert.ok(app.includes('setAnnualReleaseAvailable(false);'));
 assert.match(html,/<button[^>]*id="resources-annual-calendar-nav"[^>]*data-annual-release[^>]*hidden/);
 assert.match(html,/<button[^>]*data-dashboard-route="annual-calendar"[^>]*data-annual-release[^>]*hidden/);
 assert.match(html,/<button[^>]*data-resource-target="resources-annual-calendar-nav"[^>]*data-annual-release[^>]*hidden/);
 assert.ok(html.indexOf("annual-calendar-release-v1.js")<html.indexOf(activeAsset("app-email-auth")));
});

test("obsolete spreadsheet calendar is removed rather than hidden",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),html=fs.readFileSync("docs/index.html","utf8"),quick=fs.readFileSync("docs/"+activeAsset("quick-access"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("styles","css"),"utf8");
 for(const source of [app,html,quick,css])assert.doesNotMatch(source,/troop-calendar-panel|resources-calendar-nav|troop-calendar-refresh|troop-calendar-source-|troop-calendar-grid|toolbox_troop_calendar|troop-month-/);
 assert.doesNotMatch(app,/resetTroopCalendar|renderTroopCalendar|calendarCanRefresh|runCalendarRefresh/);
 assert.doesNotMatch(html,/Sync Calendar from Google Drive|>Troop Calendar<\/|Open Live Annual Calendar/);
 assert.ok(html.includes('id="annual-calendar-panel"')&&html.includes('id="calendar-sources-admin-panel"'));
 assert.ok(html.includes('id="overview-panel"')&&html.includes('id="event-details-panel"'));
 assert.ok(app.includes('if(annualReleaseAvailable)allowedPanels.add("annual-calendar-panel")'));
 assert.ok(quick.includes('"key":"annual-calendar"'));
});

test("Upcoming Events header exposes a guarded Annual Calendar shortcut",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),css=fs.readFileSync("docs/annual-calendar-v1.css","utf8");
 const header=html.slice(html.indexOf('class="band-heading"><div class="band-heading-filter"'),html.indexOf('id="band-home-status"'));
 assert.match(header,/<button[^>]*id="band-home-annual-calendar"[^>]*data-annual-release[^>]*hidden[^>]*>/);
 assert.ok(header.includes("<svg")&&header.includes("<span>Annual Calendar</span>"));
 assert.ok(app.includes('el("band-home-annual-calendar").addEventListener("click",()=>{if(annualReleaseAvailable&&!el("overview-panel").hidden)openPanel("annual-calendar-panel",{annualBack:"overview-panel"},"troop");});'));
 assert.ok(css.includes(".upcoming-annual-calendar-shortcut[hidden]{display:none!important}"));
 assert.ok(css.includes("margin-left:auto"));
});

test("Annual Calendar Back returns to the entry page and remembers it through event details",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/annual-calendar-v1.css","utf8");
 const start=app.indexOf("  const annualCalendarBackLabels="),end=app.indexOf("  let annualReleaseAvailable=",start);
 assert.ok(start>=0&&end>start);
 const rule=require("node:vm").runInNewContext(app.slice(start,end)+"\nannualCalendarReturnTarget");
 const desk="resource-center-panel",events="overview-panel",dashboard="dashboard-panel";
 assert.equal(rule({annualBack:events},desk,false,false),events);
 assert.equal(rule({annualBack:desk},events,false,true),desk);
 assert.equal(rule(null,events,false,true),dashboard);
 assert.equal(rule(2026,events,true,false),events);
 assert.equal(rule(2026,dashboard,true,false),dashboard);
 assert.equal(rule(2026,desk,true,false),desk);
 assert.equal(rule(null,events,false,false),desk);
 assert.equal(rule({annualBack:"admin-panel"},events,false,false),desk);
 assert.equal(rule(2026,"admin-panel",true,false),desk);
 assert.match(html,/<button[^>]*id="annual-calendar-back"[^>]*class="resource-back-button"[^>]*hidden/);
 assert.ok(html.includes('id="annual-calendar-back-label"'));
 assert.ok(app.includes('el("annual-calendar-back-label").textContent="Back to "+annualCalendarBackLabels[annualCalendarBackPanel]'));
 assert.ok(app.includes('el("annual-calendar-back").addEventListener("click",()=>{if(!el("annual-calendar-panel").hidden)openPanel(annualCalendarBackPanel,null,"troop");});'));
 assert.ok(app.includes('el("resources-annual-calendar-nav").addEventListener("click",()=>openPanel("annual-calendar-panel",{annualBack:"resource-center-panel"},"troop"));'));
 assert.ok(css.includes("min-height:30px;padding:4px 8px;font-size:12px"));
 assert.ok(css.includes("min-height:40px"));
});
