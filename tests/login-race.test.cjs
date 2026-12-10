"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {formatDay,lanePercent}=require("../docs/login-race-v1.js");
test("track scales to leader and cannot overflow",()=>{
 assert.equal(lanePercent(10,10),92);
 assert.equal(lanePercent(0,0),7);
 assert.ok(lanePercent(2,10)<lanePercent(8,10));
 assert.equal(lanePercent(100,10),92);
});
test("date labels do not shift with browser timezone",()=>assert.equal(formatDay("2026-12-07"),"Dec 7, 2026"));
test("dashboard places accessible race card after Adult Leaders and uses one-click period controls",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 assert.match(html,/Adult Leaders[\s\S]*?id="dashboard-login-race"[\s\S]*?id="home-family-dashboard"/);
 assert.match(html,/id="login-race-week" aria-pressed="true"/);
 assert.match(html,/id="login-race-month" aria-pressed="false"/);
 assert.match(html,/type="date" id="login-race-day"/);
 assert.match(html,/id="login-race-dialog" aria-labelledby="login-race-title"/);
});
test("private event store, validated session identity, deduplication and unit-scoped scout ranking",()=>{
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261210212000_login_race.sql"),"utf8");
 assert.match(sql,/primary key\(unit_id,profile_id,session_id\)/);
 assert.match(sql,/auth\.sessions s where s\.id=sid and s\.user_id=actor/);
 assert.match(sql,/on conflict do nothing/);
 assert.match(sql,/m\.active and m\.member_type='youth'/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/rank\(\) over\(order by n desc\)/);
 assert.match(sql,/America\/New_York/);
});
