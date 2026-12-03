"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {activeAsset}=require("./active-assets.cjs");
test("Active asset resolution selects index references and distinguishes JS and CSS",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 for(const [family,ext] of [["app-email-auth","js"],["styles","css"],["mobile-shell","js"],["mobile-shell","css"],["quick-access","js"]]){
  const name=activeAsset(family,ext);
  assert.ok(html.includes("./"+name));
  assert.ok(name.endsWith("."+ext));
 }
 assert.throws(()=>activeAsset("nonexistent-basecamp-test-module"),/exactly one active/);
});
