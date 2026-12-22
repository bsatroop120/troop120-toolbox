"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {formatDay,lanePercent,historyNote,racePosition,attendanceNote,periodRequest,periodDescription,shiftMonths,previousMonth}=require("../docs/login-race-v1.js");
const read=name=>fs.readFileSync(path.join(__dirname,"..",name),"utf8");

test("existing racetrack scale remains bounded",()=>{
 assert.equal(lanePercent(10,10),92);assert.equal(lanePercent(0,0),7);
 assert.ok(lanePercent(2,10)<lanePercent(8,10));assert.equal(lanePercent(100,10),92);
});
test("date labels remain stable across browser timezones",()=>assert.equal(formatDay("2026-12-07"),"Dec 7, 2026"));
test("leaderboard defaults to activities and rolling twelve months, with both groups present",()=>{
 const html=read("docs/index.html");
 const metrics=html.match(/<div class="dashboard-metrics" aria-label="Troop overview">[\s\S]*?<\/div>\s*(?=<dialog id="login-race-dialog")/)?.[0]||"";
 const cards=["home-family-dashboard","dashboard-login-race","dashboard-scout-count","dashboard-patrol-count","dashboard-leader-count"].map(id=>metrics.indexOf(`id="${id}"`));
 assert.ok(cards.every(index=>index>=0));assert.deepEqual([...cards].sort((a,b)=>a-b),cards);
 assert.match(html,/<option value="activities" selected>Troop Activities<\/option><option value="meetings">Troop Meetings<\/option><option value="logins">Logins<\/option>/);
 assert.match(html,/<option value="last-12" selected>Last 12 Months<\/option>/);
 for(const value of ["this-month","previous-month","last-3","last-6","last-24","lifetime"])assert.match(html,new RegExp('option value="'+value+'"'));
 assert.match(html,/id="login-race-lanes"/);assert.match(html,/id="login-race-patrol-personal"/);
 assert.match(html,/login-race-v1\.js\?v=continuous-periods-1/);
});
test("existing login events remain private, deduplicated and unit-scoped",()=>{
 const sql=read("supabase/migrations/20261210212000_login_race.sql");
 assert.match(sql,/primary key\(unit_id,profile_id,session_id\)/);assert.match(sql,/auth\.sessions s where s\.id=sid and s\.user_id=actor/);
 assert.match(sql,/on conflict do nothing/);assert.match(sql,/m\.active and m\.member_type='youth'/);
 assert.match(sql,/enable row level security/);assert.match(sql,/America\/New_York/);
});
test("login-history note describes incomplete history before tracking began",()=>{
 assert.match(historyNote({start:"2026-12-01",tracking_start:"2026-12-10"}),/incomplete.*retained sessions only/);
 assert.match(historyNote({start:"2026-12-10",tracking_start:"2026-12-10"}),/incomplete/);
 assert.doesNotMatch(historyNote({start:"2026-12-11",tracking_start:"2026-12-10"}),/incomplete/);
});
test("existing leaderboard graphics remain and paired boards stack on mobile",()=>{
 const css=read("docs/login-race-v1.css");
 assert.match(css,/\.login-race-runner\{position:relative|\.login-race-runner\{position:absolute/);
 assert.match(css,/\.login-race-board-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:650px\)[\s\S]*?\.login-race-board-grid\{grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/#login-race-dialog \.[\w-]*login-race-track/);
});
test("historical login repair stays limited to verified retained Scout sessions",()=>{
 const sql=read("supabase/manual/login-race-retained-session-backfill.sql");
 assert.match(sql,/from auth\.sessions s/);assert.match(sql,/r\.role_code='scout'/);
 assert.match(sql,/m\.active and m\.member_type='youth'/);assert.match(sql,/on conflict do nothing/);
});
test("wide dialog stays anchored and within the viewport",()=>{
 const r=racePosition({left:760,width:170,top:101,bottom:200},1440,900);
 assert.equal(r.top,45);assert.equal(r.width,680);assert.ok(r.left<=760&&r.left+r.width>=930);
 const narrow=racePosition({left:10,width:320,top:88,bottom:170},340,750);
 assert.equal(narrow.left,8);assert.equal(narrow.top,178);assert.equal(narrow.width,324);
 const low=racePosition({left:400,width:110,top:790,bottom:880},900,900);assert.ok(low.top+low.maxHeight<=900);
});
test("adult login inclusion stays optional and hidden for attendance boards",()=>{
 const html=read("docs/index.html"),js=read("docs/login-race-v1.js");
 assert.match(html,/class="login-race-adults"[^>]*hidden><input type="checkbox" id="login-race-adults"/);
 assert.match(js,/adults\.checked=false/);assert.match(js,/adults\.closest\("label"\)\.hidden=!isLogin\(\)/);
 assert.match(js,/p_include_adults:includeAdults/);
});
test("report periods use Eastern today, rolling month offsets and complete previous month",()=>{
 const today="2026-12-31";
 assert.deepEqual(periodRequest("last-12",today),{period:"since",day:"2025-12-31"});
 assert.deepEqual(periodRequest("last-3",today),{period:"since",day:"2026-09-30"});
 assert.deepEqual(periodRequest("last-6",today),{period:"since",day:"2026-06-30"});
 assert.deepEqual(periodRequest("last-24",today),{period:"since",day:"2024-12-31"});
 assert.deepEqual(periodRequest("this-month",today),{period:"month",day:"2026-12-01"});
 assert.deepEqual(periodRequest("previous-month",today),{period:"month",day:"2026-11-01"});
 assert.deepEqual(periodRequest("lifetime",today),{period:"since",day:"1900-01-01"});
 assert.equal(shiftMonths("2024-02-29",-12),"2023-02-28");
 assert.equal(previousMonth("2026-01-15"),"2025-12-01");
 assert.equal(periodDescription("lifetime",{end:"2026-12-31"}),"Lifetime · all available history through Dec 31, 2026");
});
test("selected category loads Scout and patrol boards together from existing secure attendance RPC",()=>{
 const js=read("docs/login-race-v1.js");
 assert.match(js,/\["scouts","patrols"\]\.map\(group=>client\.rpc\("get_toolbox_attendance_leaderboard"/);
 assert.match(js,/p_metric:board,p_group:group,p_period:selection\.period,p_day:selection\.day/);
 assert.match(js,/client\.rpc\("get_toolbox_login_patrol_leaderboard"/);
 assert.match(js,/current active patrol assignments/);
});
test("login patrol average RPC is unit- and session-guarded and uses current active youth roster",()=>{
 const sql=read("supabase/migrations/20261222000100_login_patrol_average.sql");
 assert.match(sql,/login_race_member\(p_unit_id,actor,false\)/);
 assert.match(sql,/auth\.sessions s where s\.id=sid and s\.user_id=actor/);
 assert.match(sql,/p\.active and m\.active and m\.member_type='youth'/);
 assert.match(sql,/count\(distinct l\.session_id\)/);assert.match(sql,/round\(avg\(n\),1\)/);
 assert.match(sql,/revoke all on function public\.get_toolbox_login_patrol_leaderboard/);
 assert.match(sql,/grant execute on function public\.get_toolbox_login_patrol_leaderboard.* to authenticated/);
});
test("patrol activity notes preserve recorded-roster denominator rules",()=>{
 const data={eligibility_rule:"recorded-status",patrol_rate_rule:"snapshot-opportunities",skipped_sheets:1};
 assert.match(attendanceNote(data,true),/present ÷ \(present \+ absent \+ unmarked\).*Excused entries are excluded/);
 assert.match(attendanceNote(data,false),/One point per activity marked present.*Troop meetings and PLC meetings are excluded/);
});
test("forward migration manifest includes the guarded patrol login RPC test",()=>{
 const manifest=JSON.parse(read("supabase/ci/forward-manifest.json"));
 const row=manifest.find(x=>x.version==="20261222000100");
 assert.ok(row);assert.equal(row.path,"supabase/migrations/20261222000100_login_patrol_average.sql");
 assert.equal(row.test,"supabase/tests/183b_login_patrol_average.sql");
});
