"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {activeAsset}=require("./active-assets.cjs"),m=require("../docs/"+activeAsset("leadership-permissions"));
test("All 21 roles and ten features have valid, independent default values",()=>{
 const d=m.defaults();assert.equal(m.rows.length,21);assert.equal(m.features.length,10);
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
test("Unit and actor scope keys are stable and isolated",()=>{
 const a=m.key({actor:"a",unit:"u"}),b=m.key({actor:"b",unit:"u"}),c=m.key({actor:"a",unit:"v"});
 assert.equal(new Set([a,b,c]).size,3);assert.equal(m.key(null),null);
 const d=m.defaults();d.scribe.attendance="View";assert.equal(m.countChanges(d,m.defaults()),1);
});
test("Only the authenticated settings read and atomic save RPCs can be called",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),source=fs.readFileSync("docs/"+activeAsset("leadership-permissions"),"utf8");
 assert.ok(app.includes('if(id==="leadership-permissions-panel"){id="roles-permissions-panel"'));
 assert.ok(app.includes("if(!permissionsEditor.canLeave(id))return"));
 assert.ok(app.includes('if(id==="roles-permissions-panel")permissionsEditor.open();else permissionsEditor.reset()'));
 assert.ok(!app.includes('addNav("leadership-permissions-panel"'));
 assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|supabase)\s*\(/);
 assert.deepEqual([...source.matchAll(/client\.rpc\("([^"]+)"/g)].map(m=>m[1]).sort(),["get_toolbox_leadership_permission_settings","save_toolbox_leadership_permission_settings"]);
});

test("Unit Admin row uses the same dynamic display label as the role editor without changing stored permission keys",()=>{
 const old=require("../docs/leadership-permissions-v1.js"),roles=require("../docs/"+activeAsset("unit-admin-roles"));
 const row=m.rows.find(r=>r.id==="adult-admin");assert.equal(row.label,"Troop Admin");assert.ok(!m.rows.some(r=>r.label==="Site Admin"||r.label==="Adult Administrator"));
 for(const unit of ["Troop 120","Pack 162","Crew 1","Ship 3","Other"]){const label=roles.unitLabel(unit);assert.equal(m.roleLabel(row,label),label);assert.equal(m.roleLabel(m.rows[1],label),"Adult Leader");}
 assert.equal(m.roleLabel(row,"Site Admin"),"Unit Admin");const legacy=old.defaults();const withoutPlanning=Object.fromEntries(Object.entries(m.defaults()).map(([id,row])=>{const {"advancement-planning":ignored,historian:ignoredHistory,...rest}=row;return [id,rest];}));assert.deepEqual(withoutPlanning,legacy);
 assert.deepEqual(m.validate(old.defaults()),m.defaults());assert.equal(m.key({unit:"u",actor:"a"}),old.key({unit:"u",actor:"a"}));
 for(const r of m.rows)for(const [id] of m.features)assert.deepEqual(m.options(r.id,id),id==="historian"?(r.id==="parent"?["None","View"]:["None","View","Edit","Manage"]):id==="advancement-planning"?["None","View"]:old.options(r.id,id));
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");assert.ok(app.includes("createBasecampRolesPermissionsEditor({el,client,getUnitAdminLabel:()=>unitAdminLabel,getScope:"));
});

test("Settings are accepted only for a valid saved matrix and unit baseline",()=>{
 const d=m.defaults(),baseline=m.defaults();baseline["adult-leader"]["plc-minutes"]="View";
 const empty={revision:0,release_revision:0,matrix:null,baseline:null,enforced:false};
 const ready={revision:2,release_revision:2,matrix:d,baseline,enforced:true};
 assert.deepEqual(m.normalizeSettings(empty),empty);
 assert.deepEqual(m.normalizeSettings(ready),ready);
 assert.deepEqual(m.normalizeSettings({...ready,release_revision:1,enforced:false}),{...ready,release_revision:1,enforced:false});
 for(const bad of [{...empty,enforced:true},{...empty,baseline:d},{...ready,baseline:{}},{...ready,matrix:null},{...ready,release_revision:1},{...ready,release_revision:3},{...ready,revision:-1},{...ready,enforced:"true"}])assert.equal(m.normalizeSettings(bad),null);
});
test("Simplified permission page uses a single Save Changes button and uniform fields",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("leadership-permissions","css"),"utf8");
 const panel=fs.readFileSync("tests/fixtures/legacy-leadership-permissions.html","utf8");
 assert.match(panel,/id="lp-save"[^>]*>Save Changes/);
 assert.match(panel,/Saved changes take effect immediately/);
 for(const id of ["lp-activate","lp-rollback","lp-stage","lp-load-shared"])assert.ok(!panel.includes('id="'+id+'"'));
 assert.doesNotMatch(css,/data-custom|--lp-changed/);
});

test("Historian permission defaults are independent and earlier saved settings are preserved",()=>{
 const d=m.defaults();assert.equal(d.historian.historian,"Edit");assert.equal(d["adult-leader"].historian,"View");assert.equal(d["adult-admin"].historian,"Manage");assert.equal(d["troop-member"].historian,"None");assert.equal(d.parent.historian,"None");
 const legacy=structuredClone(d);for(const row of Object.values(legacy))delete row.historian;legacy.scribe.attendance="Manage";
 assert.equal(m.validate(legacy).scribe.attendance,"Manage");assert.equal(m.validate(legacy).historian.historian,"Edit");
 d.parent.historian="Edit";assert.equal(m.validate(d),null);
});
