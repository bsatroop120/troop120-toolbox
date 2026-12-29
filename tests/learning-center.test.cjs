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

const {catalog,matches,isGuidePage,isGuideButton}=require("../docs/learning-center-v1.js");
const markdown=require("node:fs").readFileSync("docs/learning-center-v1.md","utf8");
test("shared library contains searchable guides and support without admin or unit content",()=>{
 const groups=catalog(markdown,scope(["scout"],"youth"));
 assert.deepEqual(groups.map(g=>g.title),["Getting Started","User Guides","Help & Support"]);
 assert.equal(groups[1].topics.length,12);
 assert.deepEqual(groups[1].topics.filter(t=>matches(groups[1],t,"duty roster")).map(t=>t.label),["Patrols"]);
 assert.deepEqual(groups[2].topics.map(t=>t.action).filter(Boolean),["news","report"]);
 assert.doesNotMatch(markdown,/Troop 120|Pack 162|drive\.google|coming soon/i);
 assert.deepEqual(catalog(markdown,null),[]);
});
test("administration topics follow verified capabilities",()=>{
 const available=s=>catalog(markdown,s).find(g=>g.title==="Administration")?.topics.map(t=>t.label)||[];
 const features={"admin:members":true,"admin:settings":true};
 assert.deepEqual(available(scope(["unit_admin"],"adult",{features})),[]);
 assert.deepEqual(available(scope(["unit_admin"],"adult",{verifiedAdmin:true,features})),["Unit & Members","Troop Settings"]);
 assert.deepEqual(available(scope(["admin"],"youth",{features})),[]);
 const all=catalog(markdown,scope(["admin"],"adult",{features:new Proxy({},{get:()=>true})}));
 assert.equal(all[2].topics.length,8);
 for(const group of all)for(const topic of group.topics)if(!topic.action)assert.ok(topic.text.includes("### ")&&topic.text.length>200,topic.label);
});
test("retire only the dedicated original shortcut and preserve custom resources",()=>{
 const button={id:"a2a6556a-e6fb-46cf-a0b0-481ba275a8d4",kind:"google-folder",label:"User Guides"};
 const page={id:"6f16b568-6f4e-402f-9373-764611b663b8",label:"User Guide",sections:[{buttons:[button]}]};
 assert.ok(isGuidePage(page));assert.ok(isGuideButton(button));
 assert.equal(isGuideButton({...button,id:"unrelated"}),false);
 assert.equal(isGuidePage({...page,id:"custom"}),false);
 page.sections[0].buttons.push({...button,id:"another"});assert.equal(isGuidePage(page),false);
});
