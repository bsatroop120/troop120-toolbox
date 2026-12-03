"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("Mobile settings show button palettes while keeping desktop-only appearance controls hidden",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("mobile-shell","css"),"utf8");
 assert.ok(html.includes("./"+activeAsset("mobile-shell","css")));
 assert.ok(html.includes('class="theme-settings button-color-settings" aria-labelledby="button-colors-heading"'));
 assert.ok(css.includes('body.mobile-basecamp #my-settings-panel .theme-settings[aria-labelledby="theme-settings-heading"],'));
 assert.ok(!css.includes("body.mobile-basecamp #my-settings-panel .theme-settings,"));
 assert.ok(css.includes("body.mobile-basecamp #my-settings-list"));
 assert.ok(html.indexOf('id="button-colors-heading"')<html.indexOf('id="quick-access-settings"'));
 for(const key of ["green-gold","gold-green"])assert.ok(html.includes('data-button-color-choice="'+key+'"'));
 assert.ok(html.includes('id="button-colors-save"'));
});
