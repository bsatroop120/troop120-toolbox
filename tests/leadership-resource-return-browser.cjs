"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
module.exports=async function run(){
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  const source=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
  const sectionCode=source.slice(source.indexOf("  function showLeadershipSection("),source.indexOf("  function addNav(",source.indexOf("  function showLeadershipSection(")));
  const routeCode=source.split(/\r?\n/).find(line=>line.includes('if(id==="leadership-reports-panel")showLeadershipSection('));
  const extensionCode=source.split(/\r?\n/).find(line=>line.includes('else if(mode!=="admin"')&&line.includes("administrationLayout.renderExtension(id,tool)"));
  assert.ok(sectionCode&&routeCode&&extensionCode);
  await page.setContent('<main id="main"><nav id="navigation"></nav><nav id="admin-navigation" hidden></nav><div id="administration-workspace"><div id="administration-layout"></div></div><section id="custom-navigation-panel" hidden></section><section id="leadership-reports-panel" hidden><nav id="leadership-navigation"></nav><button id="leadership-center-back" hidden><span id="leadership-center-back-label"></span></button><div id="leadership-center"><section class="troop-desk-group" data-resource-builtin-section="plc"><h3 class="troop-desk-group-title">PLC</h3><div class="resource-center-grid"><button data-leadership-card="reports">Native reports</button></div></section></div>'+["historian","advancement-planning","report","attendance","quartermaster","plc","minutes","committee-minutes","meetings"].map(s=>'<div id="leadership-'+s+'-content" hidden></div>').join("")+'</section><section id="resource-center-panel" hidden></section><section id="packing-panel" hidden><div id="packing-center"></div></section></main>');
  await page.addScriptTag({content:fs.readFileSync("docs/"+activeAsset("administration-layout","js"),"utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/browser-history-v1.js","utf8")});
  await page.evaluate(async({sectionCode,routeCode,extensionCode})=>{
   const el=id=>document.getElementById(id),id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
   const button=(n,label,kind="website",target="https://example.invalid/"+n)=>({id:id(n),label,kind,target,icon:"file",roles:["everyone"],display:"page"});
   const group=(n,label,buttons,builtin)=>({id:id(n),label,buttons,builtin,roles:["everyone"],display:"page"});
   const item=(n,label,anchor,sections)=>({id:id(n),label,anchor,sections,icon:"book",roles:["everyone"]});
   const leadership=item(1,"PLC & Leadership","leadership",[group(2,"PLC",[button(3,"Reports","tool","reports"),button(4,"Denied","tool","denied"),{...button(5,"Hidden"),hidden:true}],"plc"),group(6,"Extra",[button(7,"Link")])]);
   const custom=item(8,"Custom",null,[group(9,"Custom group",[button(10,"Custom link")])]);
   const desk=item(11,"Troop Desk","desk",[group(12,"Desk group",[button(13,"Desk link")])]);
   const packing=item(14,"Packing Lists","packing",[group(15,"Packing group",[button(16,"Packing link")])]);
   let items=[leadership,custom,desk,packing];
   const client={rpc:async()=>({data:{items:structuredClone(items),managedNative:["reports"]}})};
   const noop=()=>{},tool={canLeave:()=>true,open:noop,close:noop,reset:noop,handleBack:()=>false,openReports:noop};
   const administrationLayout=window.createBasecampAdministrationLayout({client,getUnit:()=>"fictional",getAdminUnit:()=>null,getGeneration:()=>1,getActor:()=>"fixture",tools:{reports:{allowed:()=>true,open:()=>window.fixtureRoute("leadership-reports-panel","reports")},denied:{allowed:()=>false}},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true});
   await administrationLayout.load();
   const panels=["leadership-reports-panel","resource-center-panel","packing-panel","custom-navigation-panel"];
   const scope=new Function("el","administrationLayout","tool","panels","routeCode","extensionCode",`
    const allowedPanels=new Set(panels),leadershipSectionAllowed=()=>true,syncLeadershipSectionAccess=()=>{},resetWorkspaceContentScroll=()=>{};
    let historyAttendanceEvent=null;const historian=tool,leadershipReports=tool,plcMinutes=tool,attendance=tool,quartermaster=tool,advancementPlanning=tool,plcAgendas=tool,meetingPlans=tool;
    const resources={openAdditionalArea:()=>{},closeAdditionalArea:()=>{}};
    const googleDestinationViewer={resetFolder:()=>{}};
    const browserHistory=window.createBasecampBrowserHistory(window,(...args)=>openPanel(...args)),pageState=browserHistory.pageState;
    ${sectionCode}
    function openPanel(id,tool=null,mode="troop"){
     administrationLayout.closeMember();
     for(const panel of panels)el(panel).hidden=panel!==id;
     const googleAdminPanel=mode==="admin",administrationHome=false,patrolChecklist=false;
     ${routeCode}
     if(administrationHome){} ${extensionCode}
     if(id==="custom-navigation-panel")administrationLayout.showMemberPage(tool);
     browserHistory.record([id,tool,mode]);return true;
    }
    return {openPanel,showLeadershipSection};
   `);
   const routes=scope(el,administrationLayout,tool,panels,routeCode,extensionCode);
   window.fixtureRoute=routes.openPanel;window.fixtureShow=routes.showLeadershipSection;
   window.fixtureRefresh=async()=>{items=items.map(i=>i===leadership?{...i,sections:[]}:i);await administrationLayout.refreshMembers();};
   window.customId=custom.id;
  },{sectionCode,routeCode,extensionCode});
  const buttons=selector=>page.locator(selector+" [data-administration-destination]").allTextContents();
  const route=(id,tool=null)=>page.evaluate(([id,tool])=>window.fixtureRoute(id,tool),[id,tool]);
  await route("leadership-reports-panel");
  assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"]);
  await page.getByText("Reports",{exact:true}).click();
  assert.equal(await page.locator("#leadership-center").isVisible(),false);
  await page.locator("#leadership-center-back").click();
  assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"],"in-page Back restores configured buttons");
  await page.evaluate(()=>window.fixtureShow("home"));
  assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"],"repeated home does not duplicate buttons");
  await page.goBack();await page.locator("#leadership-center").waitFor({state:"hidden"});
  await page.goForward();await page.locator("#leadership-center").waitFor({state:"visible"});
  assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"],"browser Forward restores buttons");
  for(const [panel,tool,selector,label] of [["resource-center-panel",null,"#resource-center-panel","Desk link"],["packing-panel",null,"#packing-center","Packing link"],["custom-navigation-panel",await page.evaluate(()=>window.customId),"#custom-navigation-panel","Custom link"]]){
   await route(panel,tool);assert.deepEqual(await buttons(selector),[label]);
   await route("leadership-reports-panel");assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"]);
   await page.goBack();await page.locator(selector).waitFor({state:"visible"});assert.deepEqual(await buttons(selector),[label]);
   await page.goForward();await page.locator("#leadership-center").waitFor({state:"visible"});assert.deepEqual(await buttons("#leadership-center"),["Reports","Link"]);
  }
  await page.evaluate(()=>window.fixtureRefresh());
  assert.deepEqual(await buttons("#leadership-center"),[],"revoked layout does not restore stale buttons");
  console.log("PASS navigation lifecycle: PLC return, repeated home, browser history, Troop Desk, Packing Lists, custom pages and denied/revoked destinations");
 }finally{await browser.close();}
};
if(require.main===module)module.exports().catch(error=>{console.error(error);process.exitCode=1;});
