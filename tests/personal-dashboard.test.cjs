"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const {activeAsset}=require("./active-assets.cjs");
const read=(name,ext="js")=>fs.readFileSync("docs/"+activeAsset(name,ext),"utf8");
const context=vm.createContext({window:{}});
vm.runInContext(read("scoutbook-overlay"),context);
vm.runInContext(read("personal-dashboard"),context);
const R=context.window.BasecampPersonalDashboardRules,SB=context.window.BasecampScoutbookOverlay;
test("personal targets exclude unrelated staff-visible Scouts, inactive/uneditable and other relationship types",()=>{
 const access={staff:true,scouts:[{scout_id:"linked",can_edit:true},{scout_id:"other",can_edit:false}]};
 assert.equal(R.authorizedTarget(access,"linked"),true);assert.equal(R.authorizedTarget(access,"other"),false);assert.equal(R.authorizedTarget(access,"unknown"),false);
 const rows=[{id:"linked",display_name:"Fictional A"},{id:"other",display_name:"Fictional B"},{id:"unknown",display_name:"Fictional C"}];
 assert.deepEqual(Array.from(R.familyTargets(rows,new Map([["linked","guardian"],["other","sibling"]])).map(x=>x.id)),["linked"]);
});
test("rank progress is recorded dates only; earned badges are excluded and personal workbooks remain unverified",()=>{
 const m=SB.model({rank_rows:[["Scout","","","1/1/2026"],["Tenderfoot","1a","Show gear","2/1/2026"],["Tenderfoot","1b","Explain gear",""]],badge_rows:[["Cooking","50%"],["First Aid","1/1/2026"]],mb_progress:[{badge_name:"Cooking",edition_year:2026,remaining:"2a, 3b"}]});
 const r=R.rankSummary(m,SB);assert.equal(r.highest,"Scout");assert.equal(r.next,"Tenderfoot");assert.equal(r.done,1);assert.equal(r.total,2);assert.equal(r.undated[0].id,"1b");
 const b=R.badgeSummary(m,[{badge_key:"first-aid",title:"First Aid"},{badge_key:"camping",title:"Camping"}],SB);
 assert.deepEqual(Array.from(b.map(x=>x.id)),["camping","cooking"]);assert.equal(b[0].personal,true);assert.equal(b[1].reports[0].remaining,"2a, 3b");assert.equal(R.rankSummary(null,SB),null);
});
test("partials count deduplicated official in-progress badges and excludes earned badges; unknown is not zero",()=>{
 const m=SB.model({rank_rows:[],badge_rows:[["Cooking","50%"],["Cooking","75%"],["First Aid","30%"],["First Aid","1/1/2026"]],mb_progress:[{badge_name:"Camping",edition_year:2026,remaining:"2a"},{badge_name:"Cooking",edition_year:2026,remaining:"1"},{badge_name:"First Aid",edition_year:2026,remaining:"4"}]});
 assert.equal(R.partialCount(m),2);assert.equal(R.partialCount(SB.model({rank_rows:[],badge_rows:[]})),0);assert.equal(R.partialCount(null),null);
});
test("dashboard merit badge metrics use earned badges and unique Eagle-required categories",()=>{
 const model=SB.model({rank_rows:[],badge_rows:[["Swimming","1/1/2026"],["Hiking","1/2/2026"],["First Aid","1/3/2026"],["Cooking","50%"]]});
 const metrics=R.badgeMetrics(model);assert.equal(metrics.earned,3);assert.equal(metrics.partials,1);assert.equal(metrics.required,2);assert.equal(R.badgeMetrics(null),null);
});
test("report and RSVP summaries consume only the selected Scout's personal rows",()=>{
 const a={assignments:[{owner_member_id:"linked",position_code:"scribe",can_submit:true},{owner_member_id:"other",position_code:"scribe",can_submit:true},{owner_member_id:"linked",position_code:"bugler",can_submit:false}]};
 const rows=[{owner_member_id:"other",position_code:"scribe",is_submitted:true}];
 assert.equal(R.reportStates(a,rows,"linked").length,1);assert.equal(R.reportStates(a,rows,"linked")[0].state,"missing");
 assert.equal(R.personalRSVP({enabled:true,roster:[{member_id:"linked",personal:false,status:"going"}]},"linked"),null);
 assert.equal(R.personalRSVP({enabled:true,roster:[{member_id:"other",personal:true,status:"going"},{member_id:"linked",personal:true,status:null}]},"linked").status,null);
 assert.equal(R.personalRSVP({enabled:false,roster:[{member_id:"linked",personal:true}]},"linked"),null);
});
test("events are bounded and deduplicated; missing data remains unknown",()=>{
 assert.equal(R.eventRows(null,x=>x.key),null);
 assert.deepEqual(Array.from(R.eventRows([{key:"a"},{key:"a"},{key:"b"},{key:"c"},{key:"d"}],x=>x.key).map(x=>x.key)),["a","b","c"]);
});
test("active integration uses existing server checks and clears personal content on navigation",()=>{
 const app=read("app-email-auth"),personal=read("personal-dashboard"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(app.includes("personalDashboard.reset();"));
 assert.ok(app.includes("BasecampPersonalDashboardRules.familyTargets"));
 assert.ok(app.includes('personalDashboard.openHome(ownScoutId,headerMemberName,!!familyUnit)'));
 assert.ok(personal.includes('client.rpc("get_toolbox_advancement_access"'));
 assert.ok(personal.includes('.eq("scout_member_id",id).in("relationship_type",["parent","guardian"])'));
 assert.ok(personal.includes('.eq("owner_member_id",id).eq("report_month"'));
 assert.ok(personal.includes("call===seq&&session.unit===getUnit()&&session.actor===getActor()&&session.generation===getGeneration()"));
 assert.ok(!personal.includes("innerHTML"));assert.ok(!personal.includes("localStorage"));
 assert.ok(html.includes('id="home-personal-dashboard"'));assert.ok(html.includes('id="family-personal-dashboard"'));
});

test("My Scouting Trail reuses the personal dashboard and never grants family access to a Scout",()=>{
 const app=read("app-email-auth"),personal=read("personal-dashboard"),quick=read("quick-access"),event=read("event-information"),html=fs.readFileSync("docs/index.html","utf8");
 assert.ok(app.includes('else if(ownRoles.includes("scout")&&member.member_type==="youth")'));
 assert.ok(app.includes('addNav("my-scouts-panel","My Scouting Trail","navigation","award")'));
 assert.ok(app.includes('addNav("my-scouts-panel",personalDashboardLabel(),"account-navigation"'));
 assert.ok(app.includes('personalDashboard.openTrail(headerMemberName)'));
 assert.ok(personal.includes('begin("trail",[{id,name}])'));
 assert.ok(personal.includes('const id=getOwnScoutId();'));
 assert.ok(personal.includes('}else if(id!==getOwnScoutId())return false;'));
 assert.ok(personal.includes('if(mode==="family"){'));
 assert.ok(personal.includes('mode==="family"||mode==="trail"'));
 assert.ok(personal.includes('mode==="scout"?"dashboard-panel":"my-scouts-panel"'));
 assert.ok(personal.includes('action("Open My Scouting Trail"'));
 assert.ok(quick.includes('Object.defineProperty(byKey.get("my-scouts"),"title",{get:personalDashboardLabel})'));
 assert.ok(quick.includes('|My Scouts|My Scouting Trail|'));
 assert.ok(event.includes('"← Back to "+personalDashboardLabel()'));
 assert.ok(html.includes('aria-label="My Scouting Trail"'));
 assert.ok(html.includes('id="my-scouts-title"'));
});

test("Senior rank progress uses the complete requirement list, not the uploaded row count",()=>{
 const catalog=JSON.parse(read("advancement").split("\n")[2].trim().replace(/^const catalog=/,"").replace(/;$/,""));
 const totals={Star:8,Life:8,Eagle:7};
 for(const [rank,total] of Object.entries(totals)){
  const m=SB.model({rank_rows:[[rank,"1","Active","1/1/2026"],[rank,"2","Spirit",""],[rank,"2","Spirit","2/1/2026"],[rank,"2","Spirit","2/1/2026"],[rank,"99","Unrecognized","3/1/2026"]],badge_rows:[]});
  const rows=SB.rankRequirementRows(m,rank),p=SB.rankProgress(m,rank);
  assert.deepEqual(Array.from(rows.map(x=>x.id)),[...new Set(catalog[rank].map(x=>x[0].replace(/[a-z]+$/i,"")))]);
  assert.equal(p.total,total);assert.equal(p.done,2);assert.equal(rows.length,total);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[],badge_rows:[]}),rank).total,total);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[],badge_rows:[]}),rank).done,0);
  assert.equal(SB.rankProgress(null,rank).total,0);
  assert.equal(SB.rankProgress(SB.model({rank_rows:[[rank,"","","1/1/2026"]],badge_rows:[]}),rank).done,total);
 }
 const first=SB.model({rank_rows:[["First Class","","","1/1/2026"],["Star","6a","Parent safety","2/1/2026"],["Star","6b","Safety videos",""],["Star","6","Parent row","2/1/2026"]],badge_rows:[]});
 assert.equal(SB.rankProgress(first,"Star").done,0);
 const r=R.rankSummary(first,SB);assert.equal(r.total,8);assert.equal(r.done,0);assert.equal(r.undated.length,8);
 assert.match(r.undated.find(x=>x.id==="6").label,/6b remaining/);
 for(const [parts,done] of [[["1"],1],[["6a"],0],[["6b"],0],[["6a","6b"],1],[["1","6a","6b","6a"],2]]){
  const m=SB.model({rank_rows:[["First Class","","","1/1/2026"],...parts.map(id=>["Star",id,"Requirement","2/1/2026"])],badge_rows:[]});
  const p=R.rankSummary(m,SB);assert.equal(p.total,8);assert.equal(p.done,done);assert.equal(p.undated.length,8-done);
  assert.equal(Math.round(100*p.done/p.total),Math.round(100*done/8));
 }
});
