"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {templateFor,canSubmit,summarize,groupSubmittedReports}=require("../docs/plc-report-model-v1.js");
test("SPL and ASPL share the troop template without sharing data",()=>{
 const spl=templateFor("senior-patrol-leader"),aspl=templateFor("assistant-senior-patrol-leader");
 assert.deepEqual(spl,aspl);spl.questions[0]="changed";assert.notEqual(spl.questions[0],aspl.questions[0]);
});
test("participation totals preserve separate patrol and activity counts",()=>{
 const result=summarize([{patrol_id:"p",patrol_name:"Pine",meeting_ytd_present:1,meeting_ytd_eligible:2,activities:[{date:"2026-11-01",kind:"meeting",status:"present"},{date:"2026-11-08",kind:"meeting",status:"excused"}]},{patrol_id:"q",patrol_name:"Oak",meeting_ytd_present:0,meeting_ytd_eligible:1,activities:[]}]);
 assert.equal(result.total.meeting_ytd_eligible,3);assert.equal(result.patrols[0].meeting_ytd_present,1);
 assert.deepEqual(result.months,[{month:"2026-11",kind:"meeting",present:1,eligible:2}]);
});
test("position-specific questions follow the approved report types",()=>{
 assert.equal(templateFor("patrol-leader").questions[1],"Additional Achievements");
 assert.equal(templateFor("quartermaster").questions[0],"Equipment & Supply Needs");
 assert.equal(templateFor("scribe").questions[0],"Performance & Progress");
});
test("submission requires a written response or an explicit nothing to report",()=>{
 assert.equal(canSubmit([{text:"  "},{text:""}]),false);
 assert.equal(canSubmit([{text:""},{nothingToReport:true}]),true);
 assert.equal(canSubmit([{text:"a response"}]),true);
 assert.equal(canSubmit([{statistics:{present:10}}]),false);
});

test("special leadership positions remain separate from the general ASPL report list",()=>{
 const report=(id,position_code,more={})=>({id,position_code,submitted:true,...more});
 const groups=groupSubmittedReports([report("s","senior-patrol-leader"),report("a","assistant-senior-patrol-leader"),report("p","patrol-leader"),report("q","quartermaster"),report("g","scribe"),report("draft","historian",{submitted:false}),report("late","librarian",{late:true})]);
 assert.deepEqual(Object.keys(groups),["aspl","general","patrol","quartermaster","spl"]);
 assert.deepEqual(Object.values(groups).map(x=>x.map(r=>r.id)),[["a"],["g"],["p"],["q"],["s"]]);
});

test("configured troop questions remain identical for SPL and ASPL and are copied",()=>{
 const settings={troop:["Custom progress","Custom concerns","Custom plans"]};
 const spl=templateFor("senior-patrol-leader",settings),aspl=templateFor("assistant-senior-patrol-leader",settings);
 assert.deepEqual(spl,aspl);assert.deepEqual(spl.questions,settings.troop);spl.questions[0]="Changed";assert.equal(settings.troop[0],"Custom progress");assert.equal(aspl.questions[0],"Custom progress");
});
