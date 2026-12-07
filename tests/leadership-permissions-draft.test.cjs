"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs"),m=require("../docs/"+activeAsset("leadership-permissions"));
test("All 21 roles and eight features have valid, independent default values",()=>{
 const d=m.defaults();assert.equal(m.rows.length,21);assert.equal(m.features.length,8);
 assert.equal(new Set(m.rows.map(r=>r.id)).size,21);
 assert.deepEqual(m.validate(d),d);
 for(const r of m.rows){assert.equal(d[r.id]["plc-agendas"],"View");assert.equal(d[r.id]["meeting-plans"],"View");assert.notEqual(d[r.id]["plc-minutes"],"None");}
 assert.equal(d["adult-admin"].reports,"View All");assert.equal(d["adult-admin"]["plc-minutes"],"Manage");assert.equal(d["adult-leader"]["plc-minutes"],"Edit");
 for(const r of ["senior-patrol-leader","assistant-senior-patrol-leader"]){assert.equal(d[r].reports,"View All + Own");assert.equal(d[r]["plc-minutes"],"Edit");assert.equal(d[r].quartermaster,"View");}
 assert.equal(d.quartermaster.quartermaster,"Manage");assert.equal(d.parent.reports,"Linked Scout");assert.equal(d.parent.attendance,"Inherit – View Only");assert.equal(d.parent.quartermaster,"Inherit – View Only");
 for(const r of m.rows)assert.equal(d[r.id]["committee-minutes"],["adult-admin","adult-leader","parent"].includes(r.id)?"View":"None");
 d.historian.reports="None";assert.equal(m.defaults().historian.reports,"Own Reports");
});
test("Report choices never grant unrestricted edits; document choices stay read-only",()=>{
 for(const r of m.rows){
  assert.ok(!m.options(r.id,"reports").some(p=>["Manage","Edit","Inherit"].includes(p)));
  for(const f of ["plc-agendas","committee-minutes","meeting-plans"])assert.ok(m.options(r.id,f).every(p=>["None","View","Inherit – View Only"].includes(p)));
 }
 const d=m.defaults();d["adult-leader"].reports="Edit";assert.equal(m.validate(d),null);
 const bad=m.defaults();bad.historian.extra="Manage";assert.equal(m.validate(bad),null);
 assert.equal(m.validate({}),null);assert.deepEqual(m.options("unknown","reports"),[]);
});
test("Draft storage stays local and separate for each account and unit",()=>{
 const data=new Map(),store={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,v)};
 const a=m.key({actor:"a",unit:"u"}),b=m.key({actor:"b",unit:"u"}),c=m.key({actor:"a",unit:"v"});
 assert.equal(new Set([a,b,c]).size,3);assert.equal(m.key(null),null);
 const d=m.defaults();d.scribe.attendance="View";assert.equal(m.countChanges(d,m.defaults()),1);
 assert.equal(m.save(store,a,d),true);assert.deepEqual(m.load(store,a).value,d);assert.deepEqual(m.load(store,b).value,m.defaults());assert.deepEqual(m.load(store,c).value,m.defaults());
 data.set(a,"invalid");assert.ok(m.load(store,a).warning);assert.deepEqual(m.load(store,a).value,m.defaults());
 assert.equal(m.save({setItem(){throw Error("blocked");}},a,d),false);
 assert.equal(m.save(store,a,{invalid:true}),false);
});
test("Only the saved defaults and explicit revision-checked release RPCs can be called",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),source=fs.readFileSync("docs/"+activeAsset("leadership-permissions"),"utf8");
 assert.match(app,/if\(id==="leadership-permissions-panel"&&\(mode!=="admin"\|\|!adminUnit\|\|!siteAdminMode\|\|rolePermissionState\?\.can_edit!==true\)\)return/);
 assert.match(app,/if\(siteAdminMode&&rolePermissionState\?\.can_edit===true\)addNav\("leadership-permissions-panel","Leadership Permissions"/);
 assert.match(app,/if\(id==="leadership-permissions-panel"\)leadershipPermissionsDraft\.open\(\);else leadershipPermissionsDraft\.reset\(\)/);
 assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|supabase)\s*\(/);
 assert.deepEqual([...source.matchAll(/client\.rpc\("([^"]+)"/g)].map(m=>m[1]).sort(),["get_toolbox_leadership_permission_defaults","get_toolbox_leadership_permission_release","save_toolbox_leadership_permission_defaults","set_toolbox_leadership_permission_release"]);
 assert.match(app,/getUnitAdminLabel:\(\)=>unitAdminLabel,client,getScope:/);
 assert.equal((app.match(/leadershipPermissionsDraft\./g)||[]).length,4);
});

test("Unit Admin row uses the same dynamic display label as the role editor without changing stored permission keys",()=>{
 const old=require("../docs/leadership-permissions-v1.js"),roles=require("../docs/"+activeAsset("unit-admin-roles"));
 const row=m.rows.find(r=>r.id==="adult-admin");assert.equal(row.label,"Troop Admin");assert.ok(!m.rows.some(r=>r.label==="Site Admin"||r.label==="Adult Administrator"));
 for(const unit of ["Troop 120","Pack 162","Crew 1","Ship 3","Other"]){const label=roles.unitLabel(unit);assert.equal(m.roleLabel(row,label),label);assert.equal(m.roleLabel(m.rows[1],label),"Adult Leader");}
 assert.equal(m.roleLabel(row,"Site Admin"),"Unit Admin");assert.deepEqual(m.defaults(),old.defaults());
 assert.deepEqual(m.validate(old.defaults()),old.defaults());assert.equal(m.key({unit:"u",actor:"a"}),old.key({unit:"u",actor:"a"}));
 for(const r of m.rows)for(const [id] of m.features)assert.deepEqual(m.options(r.id,id),old.options(r.id,id));
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");assert.match(app,/createBasecampLeadershipPermissionsDraft\(\{el,getUnitAdminLabel:\(\)=>unitAdminLabel,client,getScope:/);
});

test("Only complete shared configurations with explicit enforcement status are accepted",()=>{
 const d=m.defaults();assert.deepEqual(m.normalizeShared({revision:0,matrix:null,enforced:false}),{revision:0,matrix:null});
 assert.deepEqual(m.normalizeShared({revision:7,matrix:d,enforced:false}),{revision:7,matrix:d});
 for(const value of [{revision:0,matrix:d,enforced:false},{revision:1,matrix:null,enforced:false},{revision:1,matrix:d,enforced:"true"},{revision:-1,matrix:d,enforced:false},{revision:1.5,matrix:d,enforced:false},{revision:1,matrix:{},enforced:false}])assert.equal(m.normalizeShared(value),null);
});

test("Release status requires every feature and valid saved and active revisions",()=>{
 const d=m.defaults(),features=m.features.map(f=>f[0]);
 assert.deepEqual(m.normalizeShared({revision:1,matrix:d,enforced:true}),{revision:1,matrix:d});
 assert.deepEqual(m.normalizeRelease({active:false,defaults_revision:2,release_revision:0,enabled_features:[]}),{active:false,defaults_revision:2,release_revision:0});
 assert.deepEqual(m.normalizeRelease({active:true,defaults_revision:2,release_revision:1,enabled_features:features}),{active:true,defaults_revision:2,release_revision:1});
 for(const data of [{active:true,defaults_revision:2,release_revision:0,enabled_features:features},{active:true,defaults_revision:1,release_revision:2,enabled_features:features},{active:true,defaults_revision:2,release_revision:1,enabled_features:features.slice(1)},{active:false,defaults_revision:2,release_revision:1,enabled_features:[]},{active:true,defaults_revision:2,release_revision:1,enabled_features:Array(8).fill("reports")}])assert.equal(m.normalizeRelease(data),null);
});
