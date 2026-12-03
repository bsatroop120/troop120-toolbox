"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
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
test("Mobile users retain a direct Packing Lists account-menu entry without needing a customized shortcut",()=>{
 const app=read("docs/"+activeAsset("app-email-auth","js")),html=read("docs/index.html");
 // Preserve the previous direct-access requirement rather than accepting alternate routes.
 assert.match(app,/addNav\("packing-panel","Packing Lists","account-navigation"/,"Direct mobile Packing Lists entry requires verification/restoration");
 assert.ok(html.includes("./"+activeAsset("mobile-shell","js"))&&html.includes("./"+activeAsset("mobile-shell","css"))&&html.includes("./"+activeAsset("app-email-auth","js")));
});
