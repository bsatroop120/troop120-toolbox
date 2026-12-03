"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=name=>fs.readFileSync(path.join(__dirname,"../docs",name),"utf8");
test("mobile Photos reuses the authorized album panel",()=>{
 const html=read("index.html"),shell=read(activeAsset("mobile-shell","js")),css=read(activeAsset("mobile-shell","css")),app=read(activeAsset("app-email-auth","js"));
 assert.ok(html.includes("./"+activeAsset("mobile-shell","js")));
 assert.ok(html.includes("./"+activeAsset("mobile-shell","css")));
 assert.match(html,/id="photos-panel"/);
 assert.match(shell,/\["photos","Photos","Pictures & Albums",'.*data-panel="photos-panel"/);
 assert.match(shell,/photos:\["photos-panel"\]/);
 assert.ok(shell.includes('b.disabled=key!=="patrol"&&!nav.querySelector'));
 assert.ok(app.includes('if(id==="photos-panel"){renderPhotos();void loadPhotoRecords(generation);'));
 assert.ok(css.includes("repeat(5,minmax(0,1fr))"));
 assert.ok(css.includes("body.mobile-basecamp #photos-panel .photos-gallery:not(.is-list)"));
});
