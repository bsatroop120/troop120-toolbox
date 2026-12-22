"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const dashboard=html.match(/<div class="dashboard-metrics" aria-label="Troop overview">[\s\S]*?<\/div>\s*(?=<dialog id="login-race-dialog")/)[0];
const dialog=html.match(/<dialog id="login-race-dialog"[\s\S]*?<\/dialog>/)[0];
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
async function run(width,dark){
 const browser=await chromium.launch(process.env.BASECAMP_CHROMIUM_EXECUTABLE?{executablePath:process.env.BASECAMP_CHROMIUM_EXECUTABLE}:{});
 try{
  const page=await browser.newPage({viewport:{width,height:800}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent('<main id="main" class="workspace"><section id="workspace" class="workspace-grid"><aside id="troop-sidebar" class="sidebar"></aside><div class="panel"><section id="dashboard-panel">'+dashboard+dialog+'</section></div></section></main>');
  for(const content of sheets)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("login-race")});
  await page.evaluate(({dark,width})=>{
   const el=id=>document.getElementById(id);document.documentElement.dataset.basecampAppearance=dark?"dark":"light";document.body.classList.toggle("mobile-basecamp",width<650);document.documentElement.dataset.basecampTheme="denim-linen";el("troop-sidebar").hidden=width<650;el("home-family-dashboard").hidden=false;
   el("dashboard-personal-summary").innerHTML='<span class="dashboard-personal-entry"><span class="dashboard-personal-identity"><strong class="dashboard-personal-name">Sample Scout</strong><span class="dashboard-personal-rank">First Class · Next: Star</span><span class="dashboard-personal-progress-row"><progress class="dashboard-personal-progress" value="43" max="100"></progress><strong class="dashboard-personal-progress-ratio">43%</strong></span></span><span class="dashboard-personal-badges"><span class="dashboard-personal-metric"><strong class="dashboard-personal-metric-count">13</strong><span class="dashboard-personal-metric-label">Merit Badges Earned</span></span></span></span>';
   window.raceCalls=[];
   const client={rpc:async(name,args)=>{window.raceCalls.push({name,args});if(name==="record_toolbox_login_race")return {data:true};
    const start=args.p_period==="month"?args.p_day:args.p_day||"2025-12-10",end=args.p_period==="month"&&args.p_day==="2026-11-01"?"2026-11-30":"2026-12-10";
    if(name==="get_toolbox_attendance_leaderboard"){const patrol=args.p_group==="patrols";return {data:{rows:[{name:patrol?"Eagles":"Scout F.",count:patrol?(args.p_metric==="activities"?75:82):2,rank:1,self:true}],mine:{count:patrol?(args.p_metric==="activities"?75:82):2,rank:1},start,end,today:"2026-12-10",skipped_sheets:0,eligibility_rule:args.p_metric==="activities"?"recorded-status":"complete-sheet",patrol_rate_rule:args.p_metric==="activities"?"snapshot-opportunities":null}};}
    if(name==="get_toolbox_login_patrol_leaderboard")return {data:{rows:[{name:"Eagles",count:1.5,rank:1,self:true}],mine:{count:1.5,rank:1},start,end,today:"2026-12-10",tracking_start:"2026-10-01"}};
    if(name==="get_toolbox_login_race_v2"){const rows=[{name:"Scout F.",count:3,rank:1,self:true,member_type:"youth"}];if(args.p_include_adults)rows.push({name:"Adult F.",count:2,rank:2,self:false,member_type:"adult"});return {data:{rows,mine:{count:3,rank:1},start,end,today:"2026-12-10",tracking_start:"2026-10-01"}};}
    return {data:true};}};
   window.createBasecampLoginRace({client,el,getUnit:()=>"fictional-unit",getActor:()=>"fictional-scout",getGeneration:()=>1}).start();
  },{dark,width});
  assert.equal(await page.locator("#dashboard-login-race .login-race-card-title").textContent(),"Leaderboard");
  const visibleOrder=await page.evaluate(()=>[...document.querySelectorAll("#dashboard-panel .dashboard-metrics > *")].filter(e=>getComputedStyle(e).display!=="none"&&!e.hidden).sort((a,b)=>{const x=a.getBoundingClientRect(),y=b.getBoundingClientRect();return Math.abs(x.top-y.top)>2?x.top-y.top:x.left-y.left}).map(e=>e.id||e.querySelector("h3")?.textContent));
  assert.deepEqual(visibleOrder,width<650?["home-family-dashboard","dashboard-login-race"]:["home-family-dashboard","dashboard-login-race","Active Scouts","Patrols","Adult Leaders"],JSON.stringify({width,visibleOrder}));
  if(width>=1400){
   const cardWidths=()=>page.evaluate(()=>({personal:document.getElementById("home-family-dashboard").getBoundingClientRect().width,leaderboard:document.getElementById("dashboard-login-race").getBoundingClientRect().width,stats:[...document.querySelectorAll("#dashboard-panel .dashboard-troop-stat")].map(e=>e.getBoundingClientRect().width)}));
   let sizes=await cardWidths();
   assert.ok(sizes.personal>sizes.leaderboard&&sizes.leaderboard>Math.max(...sizes.stats),JSON.stringify({width,personalFirst:sizes}));
   assert.ok(Math.max(...sizes.stats)-Math.min(...sizes.stats)<2,JSON.stringify({width,personalFirst:sizes}));
   await page.locator("#home-family-dashboard").evaluate(e=>e.hidden=true);
   sizes=await cardWidths();
   assert.ok(sizes.leaderboard>Math.max(...sizes.stats),JSON.stringify({width,withoutPersonal:sizes}));
   assert.ok(Math.max(...sizes.stats)-Math.min(...sizes.stats)<2,JSON.stringify({width,withoutPersonal:sizes}));
   await page.locator("#home-family-dashboard").evaluate(e=>e.hidden=false);
  }
  assert.deepEqual(await page.locator("#dashboard-login-race .login-race-card-category").allTextContents(),["TroopActivities","Logins","TroopMeetings"]);
  const card=await page.locator("#dashboard-login-race").boundingBox();
  assert.ok(card.width>150&&card.right===undefined);
  if(width!==1440&&width!==390&&width!==320){assert.deepEqual(errors,[]);return;}
  await page.locator("#dashboard-login-race").click();
  await page.waitForFunction(()=>document.querySelectorAll("#login-race-board-scouts .login-race-lane").length===1&&document.querySelectorAll("#login-race-board-patrols .login-race-lane").length===1);
  assert.equal(await page.locator("#login-race-metric").inputValue(),"activities");
  assert.equal(await page.locator("#login-race-period-select").inputValue(),"last-12");
  assert.equal(await page.locator("#login-race-title").textContent(),"Leaderboard");
  const geometry=await page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect(),d=r("login-race-dialog"),s=r("login-race-board-scouts"),p=r("login-race-board-patrols"),c=r("dashboard-login-race");return{top:d.top,left:d.left,right:d.right,width:d.width,viewport:innerWidth,viewportHeight:innerHeight,cardTop:c.top,cardBottom:c.bottom,scouts:{left:s.left,right:s.right,top:s.top,bottom:s.bottom},patrols:{left:p.left,right:p.right,top:p.top,bottom:p.bottom},periodRight:r("login-race-period-select").right,adultsHidden:document.getElementById("login-race-adults").closest("label").hidden};});
  const expectedTop=Math.max(8,Math.min(width<=650?geometry.cardBottom+8:geometry.cardTop-56,geometry.viewportHeight-180));
  assert.ok(Math.abs(geometry.top-expectedTop)<=1,JSON.stringify(geometry));assert.ok(geometry.left>=0&&geometry.right<=geometry.viewport+1,JSON.stringify(geometry));
  if(width<=650){assert.ok(geometry.patrols.top>=geometry.scouts.bottom,JSON.stringify(geometry));}
  else{assert.ok(geometry.patrols.left>=geometry.scouts.right-1,JSON.stringify(geometry));}
  assert.equal(geometry.adultsHidden,true);
  const calls=await page.evaluate(()=>window.raceCalls.filter(x=>x.name==="get_toolbox_attendance_leaderboard").slice(-2));
  assert.equal(calls.length,2);assert.deepEqual(calls.map(x=>x.args.p_group),["scouts","patrols"]);assert.ok(calls.every(x=>x.args.p_metric==="activities"&&x.args.p_period==="since"));
  await page.locator("#login-race-metric").selectOption("meetings");
  await page.waitForFunction(()=>window.raceCalls.filter(x=>x.name==="get_toolbox_attendance_leaderboard").slice(-2).every(x=>x.args.p_metric==="meetings"));
  await page.locator("#login-race-period-select").selectOption("previous-month");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_attendance_leaderboard"&&x.args.p_period==="month"&&x.args.p_day==="2026-11-01"));
  await page.locator("#login-race-metric").selectOption("logins");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_login_patrol_leaderboard"&&x.args.p_period==="month"&&x.args.p_day==="2026-11-01"));
  assert.equal(await page.locator("#login-race-board-patrols .login-race-count").textContent(),"1.5");
  assert.match(await page.locator("#login-race-board-patrols .login-race-board-heading span").textContent(),/AVG\. LOGINS \/ SCOUT/);
  await page.locator("#login-race-adults").check();
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_login_race_v2"&&x.args.p_include_adults===true));
  assert.equal(await page.locator("#login-race-board-scouts .login-race-lane").count(),2);
  assert.match(await page.locator("#login-race-board-scouts h3").textContent(),/Scouts & Adults/);
  await page.locator("#login-race-period-select").selectOption("this-month");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_login_patrol_leaderboard"&&x.args.p_period==="month"&&x.args.p_day==="2026-12-01"));
  await page.locator("#login-race-period-select").selectOption("last-3");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_login_patrol_leaderboard"&&x.args.p_period==="since"&&x.args.p_day==="2026-09-10"));
  await page.locator("#login-race-period-select").selectOption("lifetime");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_login_patrol_leaderboard"&&x.args.p_period==="since"&&x.args.p_day==="1900-01-01"));
  assert.deepEqual(errors,[]);
  console.log("PASS: paired leaderboard boards and continuous periods",width,dark?"dark":"light");
 }finally{await browser.close();}
}
(async()=>{for(const dark of [false,true])for(const width of [1440,1200,1100,768,650,390,320])await run(width,dark);})().catch(e=>{console.error(e);process.exitCode=1;});
