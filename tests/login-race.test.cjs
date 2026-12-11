"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {formatDay,lanePercent,historyNote,racePosition}=require("../docs/login-race-v1.js");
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

test("historical and tracking-start-day totals are explicitly incomplete",()=>{
 assert.match(historyNote({start:"2026-12-01",tracking_start:"2026-12-10"}),/incomplete.*retained sessions only/);
 assert.match(historyNote({start:"2026-12-10",tracking_start:"2026-12-10"}),/incomplete/);
 assert.doesNotMatch(historyNote({start:"2026-12-11",tracking_start:"2026-12-10"}),/incomplete/);
});
test("race header and filters override full-width global buttons",()=>{
 const css=fs.readFileSync(path.join(__dirname,"../docs/login-race-v1.css"),"utf8");
 assert.match(css,/\.login-race-heading\{display:grid;grid-template-columns:26px minmax\(0,1fr\) 30px/);
 assert.match(css,/#login-race-title\{[^}]*white-space:nowrap/);
 assert.match(css,/\.login-race-heading-copy p\{[^}]*white-space:nowrap/);
 assert.match(css,/#login-race-close\{grid-column:3;[^}]*width:30px/);
 assert.match(css,/\.login-race-filters>button\{[^}]*width:auto;[^}]*height:32px/);
});
test("historical data repair is limited to retained, verified Scout sessions after membership assignment",()=>{
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/manual/login-race-retained-session-backfill.sql"),"utf8");
 assert.match(sql,/from auth\.sessions s/);
 assert.match(sql,/r\.role_code='scout'/);
 assert.match(sql,/m\.active and m\.member_type='youth'/);
 assert.match(sql,/s\.created_at>=greatest\(a\.linked_at,r\.assigned_at\)/);
 assert.match(sql,/on conflict do nothing/);
});

test("desktop flyout opens near the announcement row; mobile stays below the card",()=>{
 const r=racePosition({left:760,width:170,top:101,bottom:200},1440,900);
 assert.equal(r.top,45);assert.equal(r.width,520);assert.ok(r.left<=760&&r.left+r.width>=930);
 const narrow=racePosition({left:10,width:320,top:88,bottom:170},340,750);
 assert.equal(narrow.left,8);assert.equal(narrow.top,178);assert.equal(narrow.width,324);
 const wideMobile=racePosition({left:10,width:620,top:88,bottom:170},800,750,true);
 assert.equal(wideMobile.top,178);
 const low=racePosition({left:400,width:110,top:790,bottom:880},900,900);
 assert.ok(low.top+low.maxHeight<=900);
 assert.equal(racePosition({left:40,width:200,top:20,bottom:120},1440,900).top,8);
});
test("adults checkbox is off by default, immediately after date picker",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 assert.match(html,/id="login-race-day"[^>]*><\/label><label class="login-race-adults"[^>]*><input type="checkbox" id="login-race-adults" aria-label="Include adults">/);
 const js=fs.readFileSync(path.join(__dirname,"../docs/login-race-v1.js"),"utf8");
 assert.match(js,/adults\.checked=false;.*dialog\.showModal/);
 assert.match(js,/p_include_adults:includeAdults/);
 assert.match(js,/if\(mode==="week"&&!adults\.checked\)updateCard/);
});

test("leaderboard title and Since filter describe a start-to-today range",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 const js=fs.readFileSync(path.join(__dirname,"../docs/login-race-v1.js"),"utf8");
 assert.match(html,/class="login-race-card-title">Leaderboard</);
 assert.match(html,/id="login-race-title">Leaderboard</);
 assert.match(html,/id="login-race-date-label">Since</);
 assert.match(js,/p_day:period==="since"\|\|period==="month"\?date:null/);
 assert.match(js,/period!=="since"&&!includeAdults/);
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261210221700_leaderboard_since.sql"),"utf8");
 assert.match(sql,/p_period='since' and p_day is not null and p_day<=today then first_day:=p_day;last_day:=today/);
});

test("three leaderboard boards reuse the existing flyout and keep logins as default",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 assert.match(html,/<select id="login-race-metric"[^>]*><option value="logins">Logins<\/option><option value="meetings">Troop Meetings<\/option><option value="activities">Troop Activities<\/option><\/select>/);
 assert.match(html,/<select id="login-race-group"[^>]*hidden>/);
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261210224500_attendance_leaderboard.sql"),"utf8");
 assert.match(sql,/a\.event_type not in \('troop-meeting','plc'\)/);
 assert.match(sql,/plc_attendance_sheet_eligible/);
 assert.match(sql,/auth\.sessions s where s\.id=sid and s\.user_id=actor/);
});

test("dashboard card shows the three tracked categories on one compact horizontal race",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 const css=fs.readFileSync(path.join(__dirname,"../docs/login-race-v1.css"),"utf8");
 const card=html.match(/<button type="button" id="dashboard-login-race"[\s\S]*?<\/button>/)?.[0]||"";
 assert.match(card,/class="login-race-card-title">Leaderboard</);
 assert.match(card,/class="login-race-card-category">Troop<br>Activities/);
 assert.match(card,/class="login-race-card-category">Logins</);
 assert.match(card,/class="login-race-card-category">Troop<br>Meetings/);
 assert.equal((card.match(/class="login-race-card-racer /g)||[]).length,3);
 assert.match(css,/#dashboard-panel #dashboard-login-race \.login-race-card-art/);
 assert.match(css,/\.login-race-card-third\{left:17%\}/);
 assert.match(css,/\.login-race-card-second\{left:50%\}/);
 assert.match(css,/\.login-race-card-first\{left:83%\}/);
 assert.match(css,/login-race-card-legacy\{display:none!important\}/);
});


test("activity leaderboard copy distinguishes recorded statuses from PLC verification",()=>{
 const {attendanceNote}=require("../docs/login-race-v1.js");
 assert.match(attendanceNote({eligibility_rule:"recorded-status",skipped_sheets:1},false),/One point per activity marked present.*Troop meetings and PLC meetings are excluded.*1 sheet had no present or absent entries/);
 assert.doesNotMatch(attendanceNote({eligibility_rule:"recorded-status",skipped_sheets:2},true),/unverified/);
 assert.match(attendanceNote({eligibility_rule:"complete-sheet",skipped_sheets:1},false),/1 incomplete or unverified sheet was excluded/);
 assert.match(attendanceNote({skipped_sheets:1},false),/incomplete or unverified/);
});


test("patrol activities describe the full saved roster participation denominator",()=>{
 const {attendanceNote}=require("../docs/login-race-v1.js");
 const data={eligibility_rule:"recorded-status",patrol_rate_rule:"snapshot-opportunities",skipped_sheets:1};
 assert.match(attendanceNote(data,true),/Recorded participation: present ÷ \(present \+ absent \+ unmarked\)\. Excused entries are excluded/);
 assert.match(attendanceNote(data,true),/1 sheet had no present or absent entries/);
 assert.match(attendanceNote(data,false),/One point per activity marked present/);
 assert.match(attendanceNote({eligibility_rule:"complete-sheet"},true),/Excused and unmarked entries are excluded/);
});

test("calendar month picker passes a first-of-month date across boards",()=>{
 const {monthKey,monthLabel}=require("../docs/login-race-v1.js");
 assert.equal(monthKey(2026,1),"2026-02-01");
 assert.equal(monthLabel("2026-02-01"),"Feb 2026");
 assert.equal(monthKey(2025,11),"2025-12-01");
 const html=fs.readFileSync(path.join(__dirname,"../docs/index.html"),"utf8");
 assert.match(html,/aria-controls="login-race-month-picker"/);
 assert.match(html,/id="login-race-month-grid"/);
 const sql=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261211214500_leaderboard_historical_months.sql"),"utf8");
 assert.match(sql,/coalesce\(p_day,today\)::timestamp/);
 assert.match(sql,/snapshot_login_race_identity/);
});
