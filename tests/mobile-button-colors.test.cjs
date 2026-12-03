"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
test("Mobile settings show button palettes and retain every personal settings section",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("mobile-shell","css"),"utf8");
 assert.ok(html.includes("./"+activeAsset("mobile-shell","css")));
 assert.ok(html.includes('class="theme-settings button-color-settings" aria-labelledby="button-colors-heading"'));
 assert.ok(!css.includes('body.mobile-basecamp #my-settings-panel .theme-settings[aria-labelledby="theme-settings-heading"]'));
 assert.ok(!css.includes("body.mobile-basecamp #my-settings-panel .theme-settings,"));
 assert.ok(!css.includes("body.mobile-basecamp #my-settings-list"));
 assert.ok(!css.includes("body.mobile-basecamp #my-settings-panel .theme-navigation-heading"));
 for(const key of ["scrolling-announcements","color-scheme","button-colors","quick-access","navigation-order"]){
  assert.ok(html.includes('data-settings-section="'+key+'"'));
  assert.ok(html.includes('data-settings-pane="'+key+'"'));
 }
 assert.ok(css.includes("#my-settings-panel .appearance-moves button{min-width:44px}"));
 assert.ok(html.includes("mobile keeps its fixed bottom tabs"));
 assert.ok(html.includes('id="my-settings-save"')&&html.includes('id="theme-save"'));
 assert.ok(html.indexOf('id="button-colors-heading"')<html.indexOf('id="quick-access-settings"'));
 for(const key of ["green-gold","gold-green"])assert.ok(html.includes('data-button-color-choice="'+key+'"'));
 assert.ok(html.includes('id="button-colors-save"'));
});
