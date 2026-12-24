const test=require("node:test"),assert=require("node:assert/strict"),{stage}=require("../scripts/stage_merit_badge_requirements.cjs");
const edition=(id,requirements)=>({title:"Camping",edition:id,requirements:requirements.map(number=>({number}))});
test("staged wording retains requirement numbers and never assigns dates or publishes",()=>{
 const result=stage("A\nCamping\n1. Group instruction\n(a) First task\n(1) Subtask\n2. Last task", {badges:[edition("camping-2024",["1","1a","1a(1)","2"])]},{badges:[]});
 const b=result.badges[0]; assert.equal(b.version_status,"unverified");assert.equal(b.effective_from,null);assert.equal(b.cutoff,null);assert.equal(b.requirements[2].text,"Subtask");assert.equal(b.edition_candidates[0].edition,"camping-2024");assert.equal(result.status,"pending-review");
});
test("matching numbers in two editions are ambiguous",()=>{
 const r=stage("Camping\n1. Task",{badges:[edition("camping-2024",["1"])]},{badges:[edition("camping-2020",["1"])]});assert.equal(r.badges[0].review_status,"ambiguous-edition");
});
test("duplicate option numbers must be reviewed",()=>{
 const r=stage("Camping\n1. Choose one\n(a) A\n(a) B",{badges:[edition("camping-2024",["1","1a","1a"])]},{badges:[]});assert.equal(r.badges[0].duplicate_numbering,true);assert.equal(r.badges[0].edition_candidates.length,0);
});
