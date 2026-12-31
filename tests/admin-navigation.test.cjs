"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),{activeAsset}=require("./active-assets.cjs"),api=require("../docs/"+activeAsset("admin-navigation"));
const unitRoles=require("../docs/"+activeAsset("unit-admin-roles"));
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("admin-navigation","css"),"utf8");
test("Six groups retain the approved admin routes and retain direct Google integration settings",()=>{
 const a=app.indexOf('      addNav("admin-panel","Accounts & Members"'),b=app.indexOf("      startPendingAccounts();",a);
 assert.ok(a>0&&b>a);assert.match(app.slice(a-450,a),/ownRoles\.includes\("unit_admin"\).*rolePermissionState\?\.permissions\.members===true/);
 const run=(annual,slug,site=true,announcementCanView=true)=>{const routes=[],allowedPanels=new Set(["system-health-panel"]),ctx={siteAdminMode:site,announcementCanView,rolePermissionState:{can_edit:site,permissions:{advancement:true}},unitAdminRoute:panel=>unitRoles.allows({permissions:{advancement:true}},site?"admin":"unit_admin",panel),canDelegate:()=>true,annualReleaseAvailable:annual,unit:{slug},currentUser:"fictional-admin",adminUnit:"fictional-unit",icon(){},el:()=>({}),window:{localStorage:null,BasecampAdminNavigation:{mount(){}}},allowedPanels,syncLeadershipSectionAccess(){},addNav:(id,label,dest,icon,tool,mode)=>{assert.equal(mode,"admin");assert.equal(dest,"admin-navigation");routes.push({id,label,tool});allowedPanels.add(id)}};vm.runInNewContext(app.slice(a,b),ctx);return{routes,allowedPanels}};
 const {routes,allowedPanels}=run(true,"troop-120");
 assert.ok(routes.some(r=>r.id==="my-settings-panel"&&r.label==="Color Scheme"&&r.tool==="color-scheme"));assert.ok(routes.some(r=>r.id==="my-settings-panel"&&r.label==="Section Background Color"&&r.tool==="section-background"));assert.equal(api.groupFor("my-settings-panel"),"troop");assert.equal(api.groups.length,6);assert.equal(routes.length,34);assert.ok(routes.some(r=>r.id==="my-settings-panel"&&r.label==="Document Viewer"&&r.tool==="document-viewer"));assert.ok(!routes.some(r=>r.id==="bylaws-panel"));assert.ok(!routes.some(r=>r.id==="packing-admin-panel"));assert.ok(routes.some(r=>r.id==="system-health-panel"));assert.equal(api.groupFor("system-health-panel"),"system");assert.ok(!routes.some(r=>r.id==="leadership-permissions-panel"));assert.ok(routes.some(r=>r.id==="system-accounts-panel"&&r.label==="System Accounts"));assert.ok(routes.some(r=>r.id==="merit-badge-library-panel"&&r.label==="Merit Badge Catalog"));
 for(const [panel,group] of [["admin-panel","troop"],["chat-admin-panel","communication"],["trip-drive-admin-panel","activities"],["scoutbook-admin-panel","advancement"],["packing-admin-panel","resources"],["backups-panel","system"],["system-accounts-panel","system"],["merit-badge-library-panel","advancement"],["leadership-permissions-panel","system"]])assert.equal(api.groupFor(panel),group);
 for(const panel of ["band-admin-panel","google-calendar-admin-panel","scoutbook-calendar-admin-panel"]){assert.ok(allowedPanels.has(panel));assert.equal(routes.some(r=>r.id===panel),panel==="google-calendar-admin-panel");assert.ok(run(false,"troop-120").routes.some(r=>r.id===panel));}
 assert.deepEqual(routes.filter(r=>r.id==="calendar-sources-admin-panel").map(r=>[r.label,r.tool]),[["Calendar Sources","sources"],["Annual Calendar",null]]);
 assert.ok(!run(false,"other-unit").routes.some(r=>r.id==="calendar-sources-admin-panel"||r.id==="backups-panel"));
 assert.ok(routes.some(r=>r.id==="google-calendar-admin-panel"&&r.label==="Google Calendar"));
 assert.ok(routes.some(r=>r.id==="google-drive-admin-panel"&&r.label==="Google Service Account"));assert.ok(allowedPanels.has("google-drive-admin-panel"));assert.ok(routes.some(r=>r.id==="historian-settings-panel"&&r.label==="Historian"));assert.ok(!run(true,"troop-120",false).routes.some(r=>r.id==="historian-settings-panel"));assert.ok(run(false,"troop-120").routes.some(r=>r.id==="google-drive-admin-panel"));
 assert.equal(routes.filter(r=>r.id==="resource-admin-panel").length,3);const delegated=run(true,"troop-120",false).routes;assert.ok(delegated.some(r=>r.id==="merit-badge-library-panel"));assert.equal(unitRoles.allows({permissions:{advancement:false}},"unit_admin","merit-badge-library-panel"),false);for(const panel of ["leadership-permissions-panel","system-accounts-panel","backups-panel","calendar-sources-admin-panel","trip-drive-admin-panel","google-drive-admin-panel","issue-admin-panel"])assert.ok(!delegated.some(r=>r.id===panel));for(const panel of ["admin-panel","roles-permissions-panel","patrol-admin-panel","announcements-admin-panel","chat-admin-panel","quartermaster-admin-panel","attendance-admin-panel","appearance-panel","scoutbook-admin-panel","system-health-panel"])assert.ok(delegated.some(r=>r.id===panel));assert.equal(routes.filter(r=>r.id==="leadership-reports-panel").length,2);
 assert.ok(!run(true,"troop-120",false,false).routes.some(r=>r.id==="announcements-admin-panel"),"A delegated administrator without announcement view cannot access the announcement admin route");
});
test("Calendar controls have distinct panels and the hub stays highlighted on source pages",()=>{
 const panel=id=>html.match(new RegExp('<section id="'+id+'"[^>]*>[\\s\\S]*?(?=<section id="[^"]+-panel"|$)'))?.[0]||"";
 assert.ok(panel("scoutbook-calendar-admin-panel").includes('id="scoutbook-calendar-url"'));assert.ok(!panel("scoutbook-admin-panel").includes('id="scoutbook-calendar-url"'));
 assert.ok(panel("calendar-sources-admin-panel").includes('data-calendar-integration="scoutbook-calendar-admin-panel"'));
 for(const id of ["scoutbook-calendar-admin-panel","google-calendar-admin-panel","band-admin-panel"])assert.ok(api.selected({dataset:{panel:"calendar-sources-admin-panel"}},id,null,true));
 assert.equal(api.selected({dataset:{panel:"resource-admin-panel",tool:"camping-gear"}},"resource-admin-panel","leadership-resources",true),false);
 assert.equal(api.selected({dataset:{panel:"leadership-reports-panel",tool:"plc"}},"leadership-reports-panel","plc",true),true);
 assert.match(app,/if\(!calendarSourcesAdmin\.canLeave\(id\)\|\|!tripPlanner\.canLeave\(id\)/);
 assert.match(app,/id==="scoutbook-calendar-admin-panel"\)\{dashboardCache\(\)\?\.invalidatePrefix\("annual:scoutbook:"\);dashboard\.invalidate\("scoutbook-calendar"\);void loadScoutbookCalendarAdmin\(generation\);\}else clearScoutbookCalendarAdmin\(\)/);
 assert.match(css,/#mobile-admin-navigation\.mobile-expanded>#admin-navigation/);
});
test("Expansion preferences are isolated by unit and administrator and tolerate unavailable storage",()=>{
 const values=new Map(),store={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const a=api.preferenceKey("admin-a","unit-a"),b=api.preferenceKey("admin-b","unit-a"),c=api.preferenceKey("admin-a","unit-b");
 assert.equal(new Set([a,b,c]).size,3);assert.deepEqual([...api.read(store,a)],["troop"]);
 api.save(store,a,new Set(["resources","system","unknown"]));assert.deepEqual([...api.read(store,a)],["resources"]);values.set(a,JSON.stringify(["system","troop","unknown"]));assert.deepEqual([...api.read(store,a)],["system"],"Legacy multiple expansions are reduced to one");assert.deepEqual([...api.read(store,b)],["troop"]);assert.deepEqual([...api.read(store,c)],["troop"]);
 assert.deepEqual([...api.read(null,a)],["troop"]);assert.doesNotThrow(()=>api.save(null,a,new Set()));
});

test("Position restrictions hide leadership and delegated administration routes without changing existing role definitions",()=>{
 const a=app.indexOf("  const leadershipSectionKeys=Object.freeze("),b=app.indexOf("  async function refreshLeadershipSectionAccess(",a);assert.ok(a>=0&&b>a);
 const attendance={dataset:{section:"attendance"},hidden:false},quartermaster={dataset:{section:"quartermaster"},hidden:false},card={dataset:{leadershipCard:"reports"},hidden:false},adminAttendance={hidden:false},adminEquipment={hidden:false};
 const roots={"leadership-navigation":{querySelectorAll:()=>[attendance,quartermaster]},"leadership-center":{querySelectorAll:()=>[card]},"admin-navigation":{querySelectorAll:selector=>selector.includes("attendance-admin-panel")?[adminAttendance]:[adminEquipment]}};
 const ctx={el:id=>roots[id],leadershipSectionAccess:{attendance:false,quartermaster:true,reports:false}};
 vm.runInNewContext(app.slice(a,b)+"\nsyncLeadershipSectionAccess();",ctx);
 assert.equal(attendance.hidden,true);assert.equal(quartermaster.hidden,false);assert.equal(card.hidden,true);assert.equal(adminAttendance.hidden,true);assert.equal(adminEquipment.hidden,false);
 ctx.leadershipSectionAccess={attendance:true,quartermaster:false,reports:true};
 vm.runInNewContext("syncLeadershipSectionAccess();",ctx);
 assert.equal(attendance.hidden,false);assert.equal(quartermaster.hidden,true);assert.equal(card.hidden,false);assert.equal(adminAttendance.hidden,false);assert.equal(adminEquipment.hidden,true);
});
