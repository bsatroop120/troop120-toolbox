"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const dashboard=html.match(/<div class="dashboard-metrics" aria-label="Troop overview">[\s\S]*?<\/div>\s*(?=<dialog id="login-race-dialog")/)[0];
const dialog=html.match(/<dialog id="login-race-dialog"[\s\S]*?<\/dialog>/)[0];
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
async function run(width,dark){
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:800}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent('<main id="main" class="workspace"><section id="workspace" class="workspace-grid"><aside id="troop-sidebar" class="sidebar"></aside><div class="panel"><section id="dashboard-panel">'+dashboard+dialog+'</section></div></section></main>');
  for(const content of sheets)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("login-race")});
  await page.evaluate(({dark,width})=>{
   const el=id=>document.getElementById(id);document.documentElement.dataset.basecampAppearance=dark?"dark":"light";document.body.classList.toggle("mobile-basecamp",width<650);document.documentElement.dataset.basecampTheme="denim-linen";el("troop-sidebar").hidden=width<650;el("home-family-dashboard").hidden=false;el("dashboard-personal-summary").innerHTML='<span class="dashboard-personal-entry"><span class="dashboard-personal-identity"><strong class="dashboard-personal-name">Sample Scout</strong><span class="dashboard-personal-rank">First Class · Next: Star</span><span class="dashboard-personal-progress-row"><progress class="dashboard-personal-progress" value="43" max="100"></progress><strong class="dashboard-personal-progress-ratio">43%</strong></span></span><span class="dashboard-personal-badges"><span class="dashboard-personal-metric"><strong class="dashboard-personal-metric-count">13</strong><span class="dashboard-personal-metric-label">Merit Badges Earned</span></span><span class="dashboard-personal-metric"><strong class="dashboard-personal-metric-count">7</strong><span class="dashboard-personal-metric-label">Merit Badge Partials</span></span><span class="dashboard-personal-metric"><strong class="dashboard-personal-metric-count">4/13</strong><span class="dashboard-personal-metric-label">Eagle Required</span></span></span></span>';
   window.raceCalls=[];
   const client={rpc:async(name,args)=>{window.raceCalls.push({name,args});if(name==="record_toolbox_login_race")return {data:true};if(name==="get_toolbox_attendance_leaderboard"){const patrol=args.p_group==="patrols",rows=[{name:patrol?"Eagles":"Scout F.",count:patrol?75:2,rank:1,self:true}];return {data:{rows,mine:{count:rows[0].count,rank:1},start:["since","month"].includes(args.p_period)?args.p_day:"2026-12-07",end:"2026-12-10",today:"2026-12-10",skipped_sheets:1}};}const rows=[{name:"Scout F.",count:3,rank:1,self:true,member_type:"youth"}];if(args.p_include_adults)rows.push({name:"Adult F.",count:2,rank:2,self:false,member_type:"adult"});return {data:{rows,mine:{count:3,rank:1},start:["since","month"].includes(args.p_period)?args.p_day:"2026-12-07",end:args.p_period==="since"?"2026-12-10":"2026-12-13",today:"2026-12-10",tracking_start:"2026-12-10"}};}};
   window.createBasecampLoginRace({client,el,getUnit:()=>"fictional-unit",getActor:()=>"fictional-scout",getGeneration:()=>1}).start();
  },{dark,width});
  assert.equal(await page.locator("#dashboard-login-race .login-race-card-title").textContent(),"Leaderboard");
  assert.deepEqual(await page.locator("#dashboard-login-race .login-race-card-category").allTextContents(),["TroopActivities","Logins","TroopMeetings"]);
  async function assertCardLayout(personalVisible){
   const cardLayout=await page.evaluate(()=>{
    const card=document.getElementById("dashboard-login-race"),personal=document.getElementById("home-family-dashboard");
    const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
    const find=s=>rect(card.querySelector(s));
    return {card:rect(card),copy:find(".login-race-card-copy"),art:find(".login-race-card-art"),track:find(".login-race-card-track"),markers:[...card.querySelectorAll(".login-race-card-marker")].map(rect),labels:[...card.querySelectorAll(".login-race-card-category")].map(rect),personal:rect(personal),visible:!personal.hidden,layout:getComputedStyle(card).display,columns:getComputedStyle(card).gridTemplateColumns,viewport:innerWidth};
   });
   const {card,copy,art,track,markers,labels,personal}=cardLayout,info=JSON.stringify({width,dark,personalVisible,...cardLayout});
   assert.equal(cardLayout.visible,personalVisible,info);
   assert.equal(cardLayout.layout,"grid",info);
   assert.ok(art.left>=copy.right-1&&Math.abs((art.top+art.bottom)-(copy.top+copy.bottom))<=4,info);
   assert.ok(art.width>=125&&track.width>=118,info);
   // A shared desktop grid row is as tall as its tallest neighboring card.
   // Check that row symmetry directly; keep a strict compact-height bound for
   // the standalone/mobile card so a stacked track cannot slip through again.
   const sharesPersonalRow=personalVisible&&Math.abs(card.top-personal.top)<=1;
   assert.ok(card.height>=72&&card.right<=cardLayout.viewport+1,info);
   if(sharesPersonalRow){
    assert.ok(Math.abs(card.height-personal.height)<=1&&card.height<=150,info);
   }else{
    assert.ok(card.height<=110,info);
   }
   assert.ok(art.right<=card.right&&copy.left>=card.left,info);
   for(let i=0;i<3;i++){
    assert.ok(markers[i].width>=22&&markers[i].left>=track.left-1&&markers[i].right<=track.right+1,info);
    assert.ok(Math.abs((markers[i].top+markers[i].bottom)-(track.top+track.bottom))<=4,info);
    assert.ok(labels[i].left>=art.left-1&&labels[i].right<=art.right+1&&labels[i].top>=card.top&&labels[i].bottom<=card.bottom,info);
    if(i>0)assert.ok(markers[i].left>=markers[i-1].right+4,info);
   }
   assert.ok(labels[0].bottom<=markers[0].top+2&&labels[2].bottom<=markers[2].top+2&&labels[1].top>=markers[1].bottom-1,info);
   if(personalVisible&&width<650)assert.ok(card.height<=personal.height+20,info);
  }
  await assertCardLayout(true);
  await page.locator("#home-family-dashboard").evaluate(e=>e.hidden=true);
  await assertCardLayout(false);
  await page.locator("#home-family-dashboard").evaluate(e=>e.hidden=false);

  console.log("PASS: dashboard racetrack geometry with and without personal card",width,dark?"dark":"light");
  if(width!==1440&&width!==390){assert.deepEqual(errors,[]);return;}
  await page.locator("#dashboard-login-race").click();
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===1);
  assert.equal(await page.locator("#login-race-adults").isChecked(),false);
  assert.equal(await page.locator("#login-race-title").textContent(),"Leaderboard");
  assert.equal(await page.locator("#login-race-date-label").textContent(),"Since");
  const geometry=await page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect(),d=r("login-race-dialog"),c=r("dashboard-login-race"),x=r("login-race-close"),pick=r("login-race-day"),a=document.getElementById("login-race-adults").closest("label").getBoundingClientRect();return{top:d.top,cardTop:c.top,bottom:c.bottom,left:d.left,right:d.right,viewport:innerWidth,viewportHeight:innerHeight,xRight:x.right,pickRight:pick.right,adultLeft:a.left,adultRight:a.right,filtersRight:document.querySelector('.login-race-filters').getBoundingClientRect().right,overflow:document.querySelector(".login-race-filters").scrollWidth-document.querySelector(".login-race-filters").clientWidth,title:getComputedStyle(document.getElementById("login-race-title")).whiteSpace,subtitle:getComputedStyle(document.getElementById("login-race-subtitle")).whiteSpace};});
  const expectedTop=Math.max(8,Math.min(width<650?geometry.bottom+8:geometry.cardTop-56,geometry.viewportHeight-180));
  assert.ok(Math.abs(geometry.top-expectedTop)<=1,JSON.stringify(geometry));
  if(width<650)assert.ok(geometry.top>=geometry.bottom+6,JSON.stringify(geometry));
  else assert.ok(geometry.top<geometry.cardTop,JSON.stringify(geometry));
  assert.ok(geometry.left>=0&&geometry.right<=geometry.viewport+1,JSON.stringify(geometry));
  assert.ok(geometry.xRight>=geometry.right-24,JSON.stringify(geometry));
  assert.ok(geometry.adultLeft>=geometry.pickRight-2&&geometry.overflow<=1,JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.filtersRight-geometry.adultRight)<=2,JSON.stringify(geometry));
  assert.equal(geometry.title,"nowrap");assert.equal(geometry.subtitle,"nowrap");
  await page.locator("#login-race-adults").check();
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===2);
  assert.match(await page.locator("#login-race-subtitle").textContent(),/Scout & Adult/);
  await page.locator("#login-race-month").click();
  await page.locator("#login-race-month-picker").waitFor({state:"visible"});
  assert.equal(await page.locator("#login-race-month-grid button").count(),12);
  await page.locator("#login-race-prev-year").click();
  assert.equal(await page.locator("#login-race-month-year").textContent(),"2025");
  await page.locator("#login-race-next-year").click();
  await page.locator('#login-race-month-grid button[data-month="2026-02-01"]').click();
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="month"&&x.args.p_day==="2026-02-01"&&x.args.p_include_adults));
  assert.equal(await page.locator("#login-race-month-picker").isVisible(),false);
  assert.equal(await page.locator("#login-race-month").textContent(),"Feb 2026");
  await page.locator("#login-race-metric").selectOption("activities");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_attendance_leaderboard"&&x.args.p_period==="month"&&x.args.p_day==="2026-02-01"));
  await page.locator("#login-race-metric").selectOption("logins");
  await page.locator("#login-race-month").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#login-race-month-picker").isVisible(),false);
  assert.equal(await page.locator("#login-race-dialog").isVisible(),true);
  await page.locator("#login-race-day").fill("2026-12-01");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="since"&&x.args.p_day==="2026-12-01"&&x.args.p_include_adults));
  await page.waitForFunction(()=>document.getElementById("login-race-period").textContent==="Dec 1, 2026 – Dec 10, 2026");
  await page.locator("#login-race-adults").uncheck();
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="since"&&x.args.p_day==="2026-12-01"&&!x.args.p_include_adults));
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===1);
  await page.locator("#login-race-metric").selectOption("meetings");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_attendance_leaderboard"&&x.args.p_metric==="meetings"&&x.args.p_group==="scouts"&&x.args.p_day==="2026-12-01"));
  await page.waitForFunction(()=>document.querySelector(".login-race-count")?.textContent==="2");
  assert.equal(await page.locator(".login-race-adults").isVisible(),false);
  await page.locator("#login-race-group").selectOption("patrols");
  await page.waitForFunction(()=>document.querySelector(".login-race-count")?.textContent==="75%");
  await page.locator("#login-race-metric").selectOption("activities");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.name==="get_toolbox_attendance_leaderboard"&&x.args.p_metric==="activities"&&x.args.p_group==="patrols"));
  await page.locator("#login-race-metric").selectOption("logins");
  await page.waitForFunction(()=>document.querySelector(".login-race-count")?.textContent==="3");
  assert.equal(await page.locator(".login-race-adults").isVisible(),true);
  assert.equal(await page.locator("#login-race-group").isVisible(),false);
  await page.locator("#login-race-close").click();
  await page.locator("#dashboard-login-race").click();
  assert.equal(await page.locator("#login-race-adults").isChecked(),false);
  assert.deepEqual(errors,[]);
  console.log("PASS: Login Race anchor and adult toggle",width,dark?"dark":"light");
 }finally{await browser.close();}
}
(async()=>{for(const dark of [false,true]){for(const width of [1440,1200,1100,768,390,320])await run(width,dark);}})().catch(e=>{console.error(e);process.exitCode=1;});
