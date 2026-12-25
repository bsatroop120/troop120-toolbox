"use strict";
// Serve fictional data only; reject all non-loopback browser requests.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict");
const {chromium}=require("playwright");
const docs=path.resolve("docs"),fixture=fs.readFileSync("stabilization/view-as-outer-fixture.cjs","utf8");
const html=fs.readFileSync(path.join(docs,"index.html"),"utf8").replace(/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/g,'<script defer src="./__fixture-sdk.js"></script>');
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".webmanifest":"application/manifest+json"};
const server=http.createServer((req,res)=>{const name=new URL(req.url,"http://127.0.0.1").pathname.slice(1),file=path.resolve(docs,name);
 res.setHeader("Cache-Control","no-store");if(!name){res.setHeader("Content-Type","text/html");return res.end(html);}
 if(name==="__fixture-sdk.js"){res.setHeader("Content-Type","text/javascript");return res.end(fixture);}
 if(!file.startsWith(docs+path.sep)||!types[path.extname(file)]||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
 res.setHeader("Content-Type",types[path.extname(file)]);fs.createReadStream(file).pipe(res);
});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const base="http://127.0.0.1:"+server.address().port+"/",origin=new URL(base).origin;
 browser=await chromium.launch({headless:true,executablePath:process.env.BASECAMP_CHROME,args:["--disable-background-networking"]});
 for(const role of ["admin","leader","parent","scout"]){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await ctx.newPage();await page.goto(base+"?fixture="+role+"&mobile=1");
  await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:25000});
  await page.locator("#navigation [data-patrol-id]").waitFor({state:"attached",timeout:15000});
  // Real same-document browser traversal through the fully initialized SPA.
  const clickNav=panel=>page.locator('#navigation button[data-panel="'+panel+'"]').evaluate(button=>button.click());
  await clickNav("overview-panel");await page.locator("#overview-panel").waitFor({state:"visible"});
  await page.goBack();await page.locator("#dashboard-panel").waitFor({state:"visible"});
  await page.goForward();await page.locator("#overview-panel").waitFor({state:"visible"});
  await page.goBack();await page.locator("#dashboard-panel").waitFor({state:"visible"});
  const timing=await page.evaluate(()=>performance.getEntriesByName("basecamp-auth-to-dashboard").at(-1)?.duration);
  assert.ok(Number.isFinite(timing));console.log("PASS browser history; fixture auth-to-dashboard",role,Math.round(timing),"ms");
  if(role==="admin"){
   const entry=page.locator('#account-navigation button[data-panel="admin-panel"]');
   await entry.waitFor({state:"attached",timeout:15000});
   const openAdmin=async()=>{
    await page.locator("#account-toggle").click();
    await entry.click();
    await page.locator(".administration-directory").waitFor({state:"visible"});
    assert.equal(await page.locator(".administration-directory h2").textContent(),"Unit & Members");
    assert.equal(await page.locator("#admin-panel").isVisible(),false);
   };
   await openAdmin();
   await page.locator(".administration-groups").getByRole("button",{name:/Accounts & Members/}).click();
   await page.locator("#admin-panel").waitFor({state:"visible"});
   await openAdmin();
   await page.locator(".administration-tabs").getByRole("button",{name:"Roles & Permissions",exact:true}).click();
   await openAdmin();
   await page.locator("#brand-home").click();
   await page.locator("#dashboard-panel").waitFor({state:"visible"});
   console.log("PASS: Administration home, explicit Accounts & Members and re-entry");
  }
  await page.locator("#mobile-troop-menu-toggle").click();
  const menu=page.locator("#mobile-troop-menu"),staff=["admin","leader"].includes(role);
  if(staff){
   const toggle=menu.getByRole("button",{name:/Patrols \(1\)/});await toggle.waitFor();
   assert.equal(await toggle.getAttribute("aria-expanded"),"false");await toggle.click();
   await menu.getByRole("button",{name:"View All Patrols"}).click();
   await page.locator("#all-patrols-panel").waitFor({state:"visible"});
   assert.match(await page.locator("#all-patrols-summary").innerText(),/1 active patrols/);
  }else{
   assert.equal(await menu.getByRole("button",{name:"View All Patrols"}).count(),0);
   const item=menu.locator("button").filter({hasText:"Fictional Patrol"}).first();await item.click();
   await page.locator("#patrol-center-panel").waitFor({state:"visible"});
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  console.log("PASS signed-in mobile "+role);await ctx.close();
 }
 }finally{if(browser)await browser.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1});
