"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs");
test("Mobile Administration uses the existing authorized navigation and shared section dropdown",()=>{
 const shell=fs.readFileSync("docs/"+activeAsset("mobile-shell","js"),"utf8");
 const css=fs.readFileSync("docs/"+activeAsset("mobile-shell","css"),"utf8");
 assert.ok(shell.indexOf('dataset.mobilePreview!=="true")return')<shell.indexOf('adminSidebar.after(adminSection)'));
 assert.ok(shell.includes('adminSection.append(adminNav)'));
 assert.ok(shell.includes('node("aside","leadership-navigation")'));
 assert.ok(shell.includes('adminSection.setAttribute("aria-label","Administration")'));
 assert.ok(shell.indexOf('adminSection.append(adminNav)')<shell.indexOf('const subnavs='));
 assert.ok(shell.includes('adminSection.hidden!==hideAdmin'));
 assert.ok(shell.includes('const hideAdmin=!mobile||!signedIn||!admin'));
 assert.ok(shell.includes('[$("navigation"),adminNav,'));
 assert.ok(!shell.includes('adminToggle'));
 assert.ok(css.includes('.leadership-navigation.mobile-expanded>nav'));
 assert.ok(!shell.includes('allowedPanels.add'));
});
