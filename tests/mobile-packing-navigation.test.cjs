"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const read=p=>fs.readFileSync(p,"utf8");
test("Packing Lists moves from mobile tabs to the authorized account menu",()=>{
 const shell=read("docs/mobile-shell-v7.js"),css=read("docs/mobile-shell-v6.css"),app=read("docs/app-email-auth-v27.js"),html=read("docs/index.html");
 const tabs=shell.slice(shell.indexOf("const tabs=["),shell.indexOf("const panels="));
 assert.equal(tabs.includes('["packing","Packing"'),false);
 for(const key of ["home","patrol","advancement","leadership","photos"])assert.ok(tabs.includes('["'+key+'"'));
 assert.match(css,/mobile-bottom-nav:not\(\[hidden\]\).*grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
 assert.ok(app.includes('dataset.mobilePreview==="true"&&allowedPanels.has("packing-panel"))addNav("packing-panel","Packing Lists","account-navigation"'));
 assert.ok(shell.includes('panel:"packing-panel",tool:null,key:"packing"'));
 assert.ok(html.includes("./mobile-shell-v7.js")&&html.includes("./mobile-shell-v6.css")&&html.includes("./app-email-auth-v27.js"));
});
