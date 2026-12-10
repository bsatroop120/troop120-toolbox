"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const card=html.match(/<button type="button" id="dashboard-login-race"[\s\S]*?<\/button>/)[0];
const dialog=html.match(/<dialog id="login-race-dialog"[\s\S]*?<\/dialog>/)[0];
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
async function run(width,dark){
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:800}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent('<main id="main" class="workspace"><section id="dashboard-panel"><div style="margin:80px auto 0;width:'+Math.min(180,width-24)+'px">'+card+'</div>'+dialog+'</section></main>');
  for(const content of sheets)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("login-race")});
  await page.evaluate(({dark,width})=>{
   const el=id=>document.getElementById(id);document.documentElement.dataset.basecampAppearance=dark?"dark":"light";document.body.classList.toggle("mobile-basecamp",width<650);
   window.raceCalls=[];
   const client={rpc:async(name,args)=>{window.raceCalls.push({name,args});if(name==="record_toolbox_login_race")return {data:true};const rows=[{name:"Scout F.",count:3,rank:1,self:true,member_type:"youth"}];if(args.p_include_adults)rows.push({name:"Adult F.",count:2,rank:2,self:false,member_type:"adult"});return {data:{rows,mine:{count:3,rank:1},start:args.p_period==="since"?args.p_day:"2026-12-07",end:args.p_period==="since"?"2026-12-10":"2026-12-13",today:"2026-12-10",tracking_start:"2026-12-10"}};}};
   window.createBasecampLoginRace({client,el,getUnit:()=>"fictional-unit",getActor:()=>"fictional-scout",getGeneration:()=>1}).start();
  },{dark,width});
  await page.locator("#dashboard-login-race").click();
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===1);
  assert.equal(await page.locator("#login-race-adults").isChecked(),false);
  assert.equal(await page.locator("#login-race-title").textContent(),"Leaderboard");
  assert.equal(await page.locator("#login-race-date-label").textContent(),"Since");
  const geometry=await page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect(),d=r("login-race-dialog"),c=r("dashboard-login-race"),x=r("login-race-close"),pick=r("login-race-day"),a=document.getElementById("login-race-adults").closest("label").getBoundingClientRect();return{top:d.top,bottom:c.bottom,left:d.left,right:d.right,viewport:innerWidth,xRight:x.right,pickRight:pick.right,adultLeft:a.left,adultRight:a.right,filtersRight:document.querySelector('.login-race-filters').getBoundingClientRect().right,overflow:document.querySelector(".login-race-filters").scrollWidth-document.querySelector(".login-race-filters").clientWidth,title:getComputedStyle(document.getElementById("login-race-title")).whiteSpace,subtitle:getComputedStyle(document.getElementById("login-race-subtitle")).whiteSpace};});
  assert.ok(geometry.top>=geometry.bottom+6,JSON.stringify(geometry));
  assert.ok(geometry.left>=0&&geometry.right<=geometry.viewport+1,JSON.stringify(geometry));
  assert.ok(geometry.xRight>=geometry.right-24,JSON.stringify(geometry));
  assert.ok(geometry.adultLeft>=geometry.pickRight-2&&geometry.overflow<=1,JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.filtersRight-geometry.adultRight)<=2,JSON.stringify(geometry));
  assert.equal(geometry.title,"nowrap");assert.equal(geometry.subtitle,"nowrap");
  await page.locator("#login-race-adults").check();
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===2);
  assert.match(await page.locator("#login-race-subtitle").textContent(),/Scout & Adult/);
  await page.locator("#login-race-month").click();
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="month"&&x.args.p_include_adults));
  await page.locator("#login-race-day").fill("2026-12-01");
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="since"&&x.args.p_day==="2026-12-01"&&x.args.p_include_adults));
  await page.waitForFunction(()=>document.getElementById("login-race-period").textContent==="Dec 1, 2026 – Dec 10, 2026");
  await page.locator("#login-race-adults").uncheck();
  await page.waitForFunction(()=>window.raceCalls.some(x=>x.args.p_period==="since"&&x.args.p_day==="2026-12-01"&&!x.args.p_include_adults));
  await page.waitForFunction(()=>document.querySelectorAll(".login-race-lane").length===1);
  await page.locator("#login-race-close").click();
  await page.locator("#dashboard-login-race").click();
  assert.equal(await page.locator("#login-race-adults").isChecked(),false);
  assert.deepEqual(errors,[]);
  console.log("PASS: Login Race anchor and adult toggle",width,dark?"dark":"light");
 }finally{await browser.close();}
}
(async()=>{for(const dark of [false,true]){await run(1440,dark);await run(390,dark);}})().catch(e=>{console.error(e);process.exitCode=1;});
