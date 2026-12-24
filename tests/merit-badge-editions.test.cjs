"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const read=p=>fs.readFileSync(path.join(__dirname,"../docs",p),"utf8");
const ctx={window:{}};vm.runInNewContext(read(activeAsset("merit-badge-editions","js")),ctx);
const E=ctx.window.BasecampMeritBadgeEditions,key=s=>s;
const current=[{id:"first-aid",edition:"first-aid-2025",effective_from:"2025-01-01"}];
const history=[{id:"first-aid",edition:"first-aid-2022",effective_from:"2022-01-01"}];
const partial=(year,remaining="2, 4b, (1 of 9a, 9b),",stale=false)=>({title:"First Aid",remainingReports:[{year,remaining,stale}]});
test("Older partials select their exact edition, not the latest requirements",()=>{
 assert.equal(E.select(current,history,partial(2022),"first-aid",key).edition,"first-aid-2022");
 assert.equal(E.select(current,history,partial(2025),"first-aid",key).edition,"first-aid-2025");
 assert.equal(E.select(current,history,partial(2023),"first-aid",key),null);
 assert.equal(E.select(current,[...history,{...history[0],edition:"another-2022"}],partial(2022),"first-aid",key),null);
 assert.equal(E.select(current,history,{remainingReports:[{year:2022},{year:2025}]},"first-aid",key),null);
 assert.equal(E.select(current,history,{},"first-aid",key).edition,"first-aid-2025");
});
test("Fallback uses explicit outstanding codes and stable noncolliding note IDs",()=>{
 const w=E.reportOnly(partial(2022,"2, 4b, 4(2), (1 of 9a, 9b), 6(, invalid"),"first-aid","https://www.scouting.org/merit-badges/first-aid/");
 assert.equal(w.effective_from,"2022");assert.equal(w.edition,"first-aid-report-codes-2022");
 assert.deepEqual(Array.from(w.requirements,q=>q.number),["2","4b","4(2)","9a","9b"]);
 assert.equal(new Set(w.requirements.map(q=>q.id)).size,5);
 const later=E.reportOnly(partial(2022,"9b, 4b"),"first-aid",w.source_url);
 assert.equal(later.requirements.find(q=>q.number==="4b").id,w.requirements.find(q=>q.number==="4b").id);
 assert.equal(E.reportOnly(partial(2022,"2",true),"first-aid",w.source_url),null);
});
test("Active app loads archival catalog and keeps completed notes read-only",()=>{
 const html=read("index.html"),app=read(activeAsset("advancement","js"));
 new vm.Script(app);
 assert.ok(html.includes("./"+activeAsset("merit-badge-editions","js"))&&html.includes("./"+activeAsset("advancement","js")));
 assert.ok(html.includes("/docs/merit-badge-history-v1.json"));
 assert.ok(app.includes("editions.select(current,history,badge,badgeId,SB.key)"));
 assert.ok(app.includes("scout.can_edit!==true||!definition"));
 assert.ok(app.includes('if(state==="presumed")'));
 assert.ok(app.includes("previous.readOnly=true"));
});

test("Saved workbooks read the library, separate canonical and note IDs, and show unresolved editions",()=>{
 const app=read(activeAsset("advancement","js"));assert.ok(app.includes('client.rpc("get_toolbox_merit_badge_workbook_library"'));assert.ok(app.includes("const noteId=q.note_id||q.id"));assert.ok(app.includes("workbook:w.id,id:noteId"));assert.ok(app.includes("requirementStates(record,w.effective_from,w.requirements)"));assert.ok(app.includes('w.state==="review"'));assert.ok(app.includes("Full library requirement list"));assert.ok(!app.includes('fetch(url,{cache:"no-store"'));
});

test("Review-only library preview belongs to merit badge rendering, never rank rendering",()=>{const app=read(activeAsset("advancement","js"));const start=app.indexOf("function renderMerit("),end=app.indexOf("async function loadMerit(",start);assert.ok(app.indexOf("Full library requirement list",start)<end);assert.equal(app.slice(0,start).includes("Full library requirement list"),false);});

test("Only documented special deadlines expire a version",()=>{assert.equal(E.deadline("camping"),null);assert.equal(E.expired("camping","2099-01-01"),false);assert.equal(E.expired("citizenship-in-society","2026-12-31"),false);assert.equal(E.expired("citizenship-in-society","2027-01-01"),true);});

test("Unmatched report codes are explicitly flagged without changing Scoutbook status",()=>{const b=partial(2025,"2, 4b, 99x");const definition={requirements:[{number:"2"},{number:"4b"}]};assert.deepEqual(Array.from(E.unmatchedCodes(b,definition,"first-aid")),["99x"]);assert.equal(b.remainingReports[0].remaining,"2, 4b, 99x");});

test("GitHub wording is all-or-nothing for an authorized exact edition and preserves note IDs",()=>{
 const definition={edition:"first-aid-2022",effective_from:"2022-01-01",state:"ready",requirements:[{id:"1",number:"1",note_id:"9",hint:"Original cue"},{id:"1.2",number:"1b",note_id:"1",hint:"Original cue"}]};
 const rows=[{id:"1",number:"1",description:"Fictional complete instruction."},{id:"1.2",number:"1b",description:"Fictional subrequirement."}];
 const approved={schema:1,publication:{status:"approved",permission_reference:"fictional-test-approval"},editions:{"first-aid-2022":{effective_from:definition.effective_from,rows}}};
 const result=E.masterWording(definition,approved);assert.equal(result.requirements[0].note_id,"9");assert.equal(result.requirements[1].description,rows[1].description);assert.equal(definition.requirements[1].description,undefined);
 for(const wrong of [{...approved,publication:{status:"pending"}},{...approved,publication:{status:"approved",permission_reference:""}},{...approved,editions:{"first-aid-2022":{effective_from:"2023-01-01",rows}}},{...approved,editions:{"first-aid-2022":{effective_from:definition.effective_from,rows:[rows[0]]}}},{...approved,editions:{"first-aid-2022":{effective_from:definition.effective_from,rows:[rows[0],{...rows[1],number:"1c"}]}}}])assert.equal(E.masterWording(definition,wrong),null);
 assert.equal(E.masterWording({...definition,state:"review"},approved),null);
 assert.equal(E.masterWording({...definition,edition:"first-aid-2025"},approved),null);
});
test("Scout-facing merit badge workbooks do not reference external requirement links",()=>{
 const app=read(activeAsset("advancement","js"));
 assert.equal(app.includes("function badgeLink("),false);assert.equal(app.includes("function editionReference("),false);assert.ok(app.includes("editions.masterWording(definition,manifest)"));assert.ok(app.includes("Supplied wording is shown separately because this edition was not verified."));
});
test("Unapproved master files cannot contain wording; the release gate requires complete authorized coverage",()=>{
 const manifest=JSON.parse(read("merit-badge-wording-v1.json"));const validator=require("../scripts/prepare_merit_badge_wording.cjs");
 if(!E.approvedMaster(manifest)){assert.deepEqual(manifest.editions,{});assert.equal(validator.validateRelease(manifest).ready,false);}
 else assert.equal(validator.validateRelease(manifest).ready,true);
});

test("Supplied reference text remains separate from unverified official edition and does not invent other badges",()=>{const manifest=JSON.parse(read("merit-badge-wording-v1.json")),rows=E.suppliedBrowse(manifest);assert.ok(rows.length>=138&&rows.length<=139);assert.ok(rows.every(b=>b.provided_reference.length>0));const reference=E.providedReference({id:"first-aid",title:"First Aid",edition:"fictional"},manifest);assert.ok(reference?.body);assert.equal(E.masterWording({id:"first-aid",edition:"fictional",requirements:[]},manifest),null);assert.equal(E.providedReference({id:"new-unsupplied-badge"},manifest),null);});
