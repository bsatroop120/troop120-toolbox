"use strict";
const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const ctx={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../docs/"+activeAsset("meal-event-schedule","js")),"utf8"),ctx);
const s=ctx.window.basecampMealEventSchedule;
const event=(starts_at,ends_at,all_day=false)=>({starts_at,ends_at,all_day});
const plain=value=>JSON.parse(JSON.stringify(value));
test("dated weekend template follows partial arrival and departure days",()=>{
 const plan=s.build(event("2026-12-18T23:00:00Z","2026-12-20T15:00:00Z"));
 assert.deepEqual(plain(plan.days),["Friday, Dec 18, 2026","Saturday, Dec 19, 2026","Sunday, Dec 20, 2026"]);
 assert.deepEqual(plain(plan.meals.map(m=>m.kind)),["Supper","Breakfast","Lunch","Supper","Breakfast"]);
});
test("all-day end is exclusive across daylight-saving changes",()=>{
 assert.equal(s.build(event("2026-03-07T05:00:00Z","2026-03-10T04:00:00Z",true)).meals.length,9);
 assert.equal(s.build(event("2026-10-31T04:00:00Z","2026-11-03T05:00:00Z",true)).days.length,3);
});
test("exclusive meal boundaries and custom plan outside meal windows",()=>{
 assert.equal(s.build(event("2026-12-19T15:00:00Z","2026-12-19T16:00:00Z")).mode,"manual");
 assert.equal(s.build(event("2026-12-19T16:00:00Z","2026-12-19T17:00:00Z")).meals[0].kind,"Lunch");
 assert.equal(s.build(event("2026-12-19T19:00:00Z","2026-12-19T20:00:00Z")).mode,"manual");
});
test("large events respect stored plan limits and never silently truncate",()=>{
 assert.equal(s.build(event("2026-12-18T05:00:00Z","2027-01-04T05:00:00Z",true)).mode,"manual");
 const plan=s.build(event("2026-12-18T05:00:00Z","2027-02-04T05:00:00Z",true));
 assert.equal(plan.mode,"manual");assert.equal(plan.days.length,1);assert.ok(plan.dayCount>40);
});
test("invalid dates are rejected, legacy day labels are not sorted",()=>{
 assert.throws(()=>s.build(event("invalid","invalid")));
 assert.throws(()=>s.build(event("2026-12-20T00:00:00Z","2026-12-18T00:00:00Z")));
 assert.equal(s.dayOrdinal("Saturday"),null);
 assert.equal(s.dayOrdinal("Friday, Dec 18, 2026"),Date.UTC(2026,11,18));
});
