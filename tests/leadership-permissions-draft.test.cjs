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
test("Draft is isolated from effective authorization",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),source=fs.readFileSync("docs/"+activeAsset("leadership-permissions"),"utf8");
 assert.match(app,/if\(id==="leadership-permissions-panel"&&\(mode!=="admin"\|\|!adminUnit\|\|!siteAdminMode\|\|rolePermissionState\?\.can_edit!==true\)\)return/);
 assert.match(app,/if\(siteAdminMode&&rolePermissionState\?\.can_edit===true\)addNav\("leadership-permissions-panel","Leadership Permissions"/);
 assert.match(app,/if\(id==="leadership-permissions-panel"\)leadershipPermissionsDraft\.open\(\);else leadershipPermissionsDraft\.reset\(\)/);
 assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|supabase|client\.rpc)\s*\(/);
 assert.equal((app.match(/leadershipPermissionsDraft\./g)||[]).length,4);
});
