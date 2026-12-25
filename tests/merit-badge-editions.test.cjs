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

test("Study aids match exact editions and preserve note identities",()=>{
 const data=JSON.parse(read("merit-badge-study-v1.json"));
 for(const name of ["catalog","history"])for(const b of JSON.parse(read("merit-badge-"+name+"-v1.json")).badges){
  const w=E.study(b,data);
  assert.ok(w.requirements.every(q=>q.description),b.edition);
  assert.equal(E.official(b),b.source_url);
  assert.equal(E.study({...b,effective_from:"unknown"},data).requirements,b.requirements);
  const q={...b.requirements[0],note_id:"saved"};
  assert.equal(E.study({...b,requirements:[q]},data).requirements[0].note_id,"saved");
  q.number="unknown";assert.equal(E.study({...b,requirements:[q]},data).requirements[0],q);
 }
});
test("Official check excludes resources and rejects partial or ambiguous rows",()=>{
 const {parse}=require("../scripts/check_official_merit_badges.cjs");
 const parent='<div class="mb-requirement-parent mb-requirement-id-123">1. Do the following:</div>';
 const child="<li class='mb-requirement-child mb-parent-123 mb-requirement-id-124'>(a) Prepare two meals for five days.<br><i>Resources:</i> Secret Resource</li>";
 const rows=parse(parent+child);
 assert.deepEqual(rows.map(r=>r.number),["1","1a"]);
 assert.match(rows[1].summary,/two meals/);assert.match(rows[1].summary,/five days/);
 assert.doesNotMatch(JSON.stringify(rows),/Secret Resource|Prepare two meals for five days/);
 assert.throws(()=>parse(child));assert.throws(()=>parse(parent+parent));assert.throws(()=>parse("Unavailable"));
});
test("Reviewed data alone activates a new badge without changing an existing edition",()=>{
 const {prepare}=require("../scripts/stage_mb_edition.cjs");
 const data=[{badges:[]},{badges:[]},{editions:{}},{official:{pending:[{id:"sample",changes:[{number:"1",summary:"Explore"},{number:"1a",summary:"Discuss"}]}],badges:{sample:{"1":"abc","1a":"def"}}}}];
 assert.throws(()=>prepare(data,"sample","","Sample"));
 prepare(data,"sample","2025-02-01","Sample");
 const badge=E.study(data[0].badges[0],data[2]);
 assert.equal(badge.requirements[1].description,"Discuss");
 assert.equal(badge.requirements[1].id,"1.1");assert.equal(data[3].official.pending.length,0);
 assert.throws(()=>prepare(data,"sample","2025-02-01","Sample"));
});
