"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("My Settings retains personal mode but not retired customizations",()=>{
 const html=fs.readFileSync("docs/index.html","utf8");
 for(const key of ["scrolling-announcements","appearance","quick-access","notifications"])assert.ok(html.includes('data-settings-section="'+key+'"'));
 for(const key of ["color-scheme","button-colors","navigation-order"])assert.ok(!html.includes('data-settings-section="'+key+'"'));
 for(const key of ["button-colors","navigation-order"])assert.ok(!html.includes('data-settings-pane="'+key+'"'));
 assert.ok(html.includes('id="theme-save"'));
 assert.ok(!html.includes('id="appearance-list"'));
 assert.ok(!html.includes("personal-button-colors-v2.js"));
});
