"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),m=require("../docs/unit-admin-roles-v1.js");
const permissions=Object.fromEntries(Object.keys(m.labels).map(k=>[k,true]));permissions.announcements=false;
const data={site_admin:false,can_edit:true,permissions,history:[{private:true}]};
test("unit type labels",()=>{for(const [n,v] of [["Troop 120","Troop Admin"],["Pack 162","Pack Admin"],["Ship 7","Ship Admin"],["Crew 9","Crew Admin"],["other","Unit Admin"]])assert.equal(m.unitLabel(n),v);});
test("server capabilities fail closed and no site access",()=>{const s=m.normalize(data);assert.equal(s.can_edit,false);assert.deepEqual(s.history,[]);assert.equal(m.allows(s,"unit_admin","admin-panel"),true);assert.equal(m.allows(s,"unit_admin","announcements-admin-panel"),false);for(const p of ["backups-panel","google-calendar-admin-panel","trip-drive-admin-panel","issue-admin-panel"])assert.equal(m.allows(s,"unit_admin",p),false);for(const p of ["photos-panel","attendance-admin-panel","quartermaster-admin-panel","resource-admin-panel"])assert.equal(m.allows(s,"unit_admin",p),true);assert.equal(m.allows(null,"unit_admin","admin-panel"),false);assert.equal(m.normalize({}),null);assert.equal(m.allows(s,"leader","admin-panel"),false);assert.equal(m.allows(s,"admin","backups-panel"),true);});
test("privileged member safeguards",()=>{assert.equal(m.protectedAccount(["admin"],false,false),true);assert.equal(m.protectedAccount(["unit_admin"],false,false),true);assert.equal(m.protectedAccount(["leader"],true,false),true);assert.equal(m.protectedAccount(["parent"],false,false),false);assert.equal(m.protectedAccount(["admin"],false,true),false);});

test("Admin color scheme uses the existing settings delegation",()=>{const allowed=m.normalize(data);assert.equal(m.allows(allowed,"unit_admin","my-settings-panel"),true);const denied=m.normalize({...data,permissions:{...permissions,settings:false}});assert.equal(m.allows(denied,"unit_admin","my-settings-panel"),false);assert.equal(m.allows(allowed,"parent","my-settings-panel"),false);});

test("System Health is independently available to both administrator roles",()=>{const state=m.normalize({...data,permissions:{...permissions,members:false,settings:false}});assert.equal(m.allows(state,"unit_admin","system-health-panel"),true);assert.equal(m.allows(state,"leader","system-health-panel"),false);assert.equal(m.allows(state,"parent","system-health-panel"),false);assert.equal(m.allows(null,"unit_admin","system-health-panel"),false);});

test("Google Drive connection requires both unit settings and resource permissions",()=>{
 const state={permissions:{...permissions,settings:true,resources:true}};
 assert.equal(m.allows(state,"unit_admin","google-drive-admin-panel"),true);
 assert.equal(m.allows({permissions:{...state.permissions,settings:false}},"unit_admin","google-drive-admin-panel"),false);
 assert.equal(m.allows({permissions:{...state.permissions,resources:false}},"unit_admin","google-drive-admin-panel"),false);
 assert.equal(m.allows(state,"parent","google-drive-admin-panel"),false);
});
