"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const read=p=>fs.readFileSync(p,"utf8");
test("Packing Lists is not a bottom tab and retains an authorized mobile route",()=>{
 const shell=read("docs/"+activeAsset("mobile-shell","js")),css=read("docs/"+activeAsset("mobile-shell","css")),app=read("docs/"+activeAsset("app-email-auth","js")),html=read("docs/index.html");
 const tabs=shell.slice(shell.indexOf("const tabs=["),shell.indexOf("const panels="));
 assert.equal(tabs.includes('["packing","Packing"'),false);
 for(const key of ["home","patrol","advancement","leadership","photos"])assert.ok(tabs.includes('["'+key+'"'));
 assert.match(css,/mobile-bottom-nav:not\(\[hidden\]\).*grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
 const quick=read("docs/"+activeAsset("quick-access","js")),cards=read("docs/"+activeAsset("mobile-section-cards","js"));
 assert.ok(app.includes('["packing","Packing Lists",')&&app.includes('tool[0]==="packing"?"packing-panel"'));
 assert.ok(app.includes('allowedPanels.add(id)')&&app.includes('!allowedPanels.has(id)'));
 assert.ok(quick.includes('"key":"packing","title":"Packing Lists","icon":"pack","panel":"packing-panel"'));
 assert.ok(quick.includes('(!c.panel||canOpen(c.panel))')&&quick.includes('navigate(c.panel,c.tool??null'));
 assert.ok(cards.includes('["packing-navigation","packing","Packing Lists"]')&&cards.includes('else if(panel==="packing-panel")'));
 assert.ok(html.includes('id="packing-navigation"')&&html.includes('id="packing-panel"'));
 assert.ok(html.includes("./"+activeAsset("mobile-shell","js"))&&html.includes("./"+activeAsset("mobile-shell","css"))&&html.includes("./"+activeAsset("app-email-auth","js")));
});
test("Mobile users reach Packing Lists through Troop Desk without a duplicate account entry",()=>{
 const app=read("docs/"+activeAsset("app-email-auth","js")),html=read("docs/index.html");
 // The permanent route remains available without a primary or account-menu duplicate.
 assert.doesNotMatch(app,/addNav\("packing-panel","Packing Lists","account-navigation"/);assert.ok(app.includes('if(tool[0]==="packing"){allowedPanels.add("packing-panel");return;}'));assert.ok(html.includes('id="troop-desk-packing"'));
 assert.ok(html.includes("./"+activeAsset("mobile-shell","js"))&&html.includes("./"+activeAsset("mobile-shell","css"))&&html.includes("./"+activeAsset("app-email-auth","js")));
});

test("Mobile account tools mirror permitted destinations without expanding access or changing desktop navigation",()=>{
 const app=read("docs/"+activeAsset("app-email-auth","js"));
 const start=app.indexOf("  function addMobileAccountTools(){"),end=app.indexOf("  function patrolNavLabel(",start);
 assert.ok(start>=0&&end>start);
 const label=app.match(/const personalDashboardLabel=\(\)=>[^;]+;/)?.[0];
 assert.ok(label,"Role-specific personal dashboard label must be defined");
 const run=(mobile,panels,ownScoutId=null)=>{
  const calls=[],allowedPanels=new Set(panels),ctx={document:{documentElement:{dataset:{mobilePreview:String(mobile)}}},allowedPanels,ownScoutId,addNav:(...args)=>{calls.push(args);allowedPanels.add(args[0]);}};
  vm.runInNewContext(label+"\n"+app.slice(start,end)+"\naddMobileAccountTools();",ctx);
  assert.deepEqual([...allowedPanels],panels);
  return calls.map(c=>[c[0],c[1],c[2],c[5]]);
 };
 const full=["packing-panel","resource-center-panel","welcome-panel","my-scouts-panel"];
 assert.deepEqual(run(true,full),[["resource-center-panel","Troop Desk","account-navigation","troop"],["welcome-panel","New Scouts & Parents","account-navigation","troop"],["my-scouts-panel","My Scouts","account-navigation","troop"]]);
 assert.equal(run(true,full,"scout-test").find(c=>c[0]==="my-scouts-panel")?.[1],"My Scouting Trail");
 assert.equal(run(true,full.slice(0,3)).some(c=>c[0]==="my-scouts-panel"),false);
 assert.deepEqual(run(true,[]),[]);
 assert.deepEqual(run(false,full),[]);
 assert.ok(app.includes('addNav("my-scouts-panel","My Scouts","navigation","people");'));
 assert.ok(app.includes('addNav("my-scouts-panel","My Scouting Trail","navigation","award");'));
 assert.match(app,/ownRoles\.includes\("scout"\)&&member\.member_type==="youth"\)\{\s*addNav\("my-scouts-panel","My Scouting Trail","navigation","award"\);\s*\}\s*addMobileAccountTools\(\);/);
 assert.ok(app.includes('!allowedPanels.has(id)')&&app.includes("!eventDetails.canLeave()")&&app.includes("!mySettings.canLeave(id)"));
});

test("Mobile account menu stays above the fixed bottom navigation and fits the viewport",()=>{
 const css=read("docs/"+activeAsset("mobile-shell","css"));
 const bar=css.match(/\.mobile-bottom-nav:not\(\[hidden\]\)\{[^}]*z-index:(\d+)/);
 const header=css.match(/\.site-header:has\(#account-menu:not\(\[hidden\]\)\)\{z-index:(\d+)/);
 assert.ok(bar&&header&&Number(header[1])>Number(bar[1]),"Open header stacking context must be above bottom tabs");
 assert.ok(css.includes("overscroll-behavior:contain;z-index:30"));
 assert.ok(css.includes("#mobile-bottom-nav:not([hidden])) #account-menu{max-height:calc(100dvh - 150px - env(safe-area-inset-bottom))"));
});

test("Packing Lists header contains the existing Back button and heading without a breadcrumb",()=>{
 const html=read("docs/index.html"),app=read("docs/"+activeAsset("app-email-auth","js"));
 const header=html.match(/<div id="packing-center"[^>]*>\s*(<header[\s\S]*?<\/header>)/)?.[1];
 assert.equal(header,'<header class="resource-center-heading"><button type="button" id="packing-parent-back" class="resource-back-button">Back to Troop Desk</button><h2 id="packing-center-title">Packing Lists</h2></header>');
 assert.doesNotMatch(html,/id="packing-breadcrumb"/);
 assert.ok(app.includes('el("packing-parent-back").addEventListener("click",()=>{const p=activeSubpageParent||subpageParents["packing-panel"];openPanel(p.panel,p.tool||null,"troop");});'));
});
