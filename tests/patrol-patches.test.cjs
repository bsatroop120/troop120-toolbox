"use strict";
const assert=require("node:assert/strict"),test=require("node:test"),fs=require("node:fs");
const patches=require("../docs/patrol-patches-v1.js");
const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=";
test("only bounded raster data is rendered",()=>{
  assert.equal(patches.validDataUrl(png),true);
  for(const value of [null,"https://example.com/patch.png","data:image/svg+xml;base64,AAAA","data:image/png;base64,AAAA","data:image/webp;base64,iVBORw0KGgoAAAANSUhE","data:image/png;base64,"+"A".repeat(patches.MAX_DATA)])assert.equal(patches.validDataUrl(value),false);
  assert.equal(patches.sourceFormat(Uint8Array.from([137,80,78,71,13,10,26,10])),"png");
  assert.equal(patches.sourceFormat(Uint8Array.from([255,216,255])),"jpeg");
  assert.equal(patches.sourceFormat(Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80])),"webp");
  assert.equal(patches.sourceFormat(Uint8Array.from([60,115,118,103])),null);
});
test("patch editor and both patrol surfaces use the linked assets",()=>{
  const html=fs.readFileSync("docs/index.html","utf8");
  assert.ok(html.indexOf("patrol-patches-v1.js")<html.indexOf("meal-planning-v26.js"));
  for(const id of ["patrol-patch-file","patrol-patch-preview","patrol-patch-remove","patrol-patch-status"])assert.ok(html.includes('id="'+id+'"'));
  const {activeAsset}=require("./active-assets.cjs");
  const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),meal=fs.readFileSync("docs/"+activeAsset("meal-planning"),"utf8");
  assert.match(app,/paintOverview\(client,unit,grid,valid\)/);
  assert.match(app,/paintCenter\(client,unit,patrolId,panel,/);
  assert.match(meal,/save_toolbox_patrol_with_patch/);
});
