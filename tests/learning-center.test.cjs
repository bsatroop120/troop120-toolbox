"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {paths,canPreview,visiblePaths,keyFor,normalizeProgress}=require("../docs/learning-center-v1.js");
const scope=(roles,memberType="adult",extra={})=>({actor:"test",unit:"unit",roles,memberType,...extra});
const ids=s=>visiblePaths(s).map(p=>p.id);
test("paths fail closed and reflect verified roles",()=>{
 assert.deepEqual(ids(null),[]);
 assert.deepEqual(ids(scope(["parent","leader"])),["parent","adult"]);
 assert.deepEqual(ids(scope(["admin"],"youth")),[]);
 assert.deepEqual(ids(scope(["scout"],"youth")),["scout"]);
 assert.deepEqual(ids(scope(["scout"],"youth",{youthLeadership:true,features:{"youth:reports":true}})),["scout","youth"]);
 assert.deepEqual(ids(scope(["unit_admin"])),[]);
 assert.deepEqual(ids(scope(["unit_admin"],"adult",{verifiedAdmin:true,features:{"admin:members":true}})),["admin"]);
 assert.deepEqual(ids(scope(["admin"],"adult",{features:{"admin:health":true}})),["admin"]);
});
test("restricted tours require matching capabilities",()=>{
 const [p]=visiblePaths(scope(["unit_admin"],"adult",{verifiedAdmin:true,features:{"admin:resources":true}}));
 assert.deepEqual(p.tours.map(t=>t[0]),["resources"]);
});
test("progress is separated by actor and unit, and bounded by real steps",()=>{
 const a=scope(["scout"],"youth"),b={...a,actor:"other"},c={...a,unit:"another"};
 assert.notEqual(keyFor(a),keyFor(b));assert.notEqual(keyFor(a),keyFor(c));
 const available=visiblePaths(a);
 assert.deepEqual(normalizeProgress({"scout:events":2,"scout:packing":3,"admin:members":4},available),{"scout:events":2});
 assert.deepEqual(normalizeProgress({"scout:events":999},available),{});
 assert.deepEqual(normalizeProgress(null,available),{});
 const t=paths[0].tours.find(t=>t[0]==="events");
 assert.deepEqual(normalizeProgress({"scout:events":t[4].length},available),{"scout:events":t[4].length});
});

test("only eligible adult administrators may preview all five learning paths",()=>{
 const all=paths.map(p=>p.id);
 for(const s of [scope(["admin"]),scope(["unit_admin"],"adult",{verifiedAdmin:true})]){
  assert.equal(canPreview(s),true);
  assert.deepEqual(visiblePaths(s,true).map(p=>p.id),all);
  assert.deepEqual(visiblePaths(s,true).map(p=>p.tours),paths.map(p=>p.tours));
 }
 for(const s of [null,scope(["parent"]),scope(["leader"]),scope(["scout"],"youth"),scope(["admin"],"youth"),scope(["unit_admin"]),{...scope(["admin"]),actor:null},{...scope(["admin"]),unit:null}]){
  assert.equal(canPreview(s),false);
  assert.deepEqual(visiblePaths(s,true),visiblePaths(s));
 }
});
test("Scout preview uses the same tours and exercises as the real Scout learning path",()=>{
 const scout=visiblePaths(scope(["scout"],"youth"))[0];
 const preview=visiblePaths(scope(["admin"]),true).find(p=>p.id==="scout");
 assert.deepEqual(preview,scout);
 assert.deepEqual(visiblePaths(scope(["parent","leader","admin"],"adult",{features:{"admin:members":true}})).map(p=>p.id),["parent","adult","admin"]);
});
