"use strict";
// Use the real Basecamp browser assets, replace only the hosted SDK with a local
// fixture and further restrict CSP. The workflow has NO external network after
// installation; the only enabled interface is loopback.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict"),cp=require("node:child_process");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT);
const docs=path.resolve("docs"),fixture=fs.readFileSync("stabilization/fixture-sdk.cjs","utf8");
const index=fs.readFileSync(path.join(docs,"index.html"),"utf8");
const sdk=/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/g;
assert.equal([...index.matchAll(sdk)].length,1,"Expected exactly one external SDK");
const html=index.replace(sdk,'<script defer src="./__fixture-sdk.js"></script>');
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".webmanifest":"application/manifest+json"};
const csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob: data:; manifest-src 'self'; base-uri 'none'; frame-src blob:; object-src 'none'; form-action 'none'";
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1"),name=url.pathname==="/"?"index.html":url.pathname.slice(1);
 const file=path.resolve(docs,name);
 res.setHeader("Content-Security-Policy",csp);res.setHeader("X-Content-Type-Options","nosniff");
 if(name==="index.html"){res.setHeader("Content-Type","text/html");res.setHeader("Cache-Control","no-store");return res.end(html);}
 if(name==="__fixture-sdk.js"){res.setHeader("Content-Type","text/javascript");res.setHeader("Cache-Control","no-store");return res.end(fixture);}
 if(!file.startsWith(docs+path.sep)||!Object.hasOwn(types,path.extname(file))||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end("Not found");}
 res.setHeader("Content-Type",types[path.extname(file)]);res.setHeader("Cache-Control","public,max-age=3600");fs.createReadStream(file).pipe(res);
});
const mode=process.env.BASECAMP_BROWSER_MODE||"all";
const visible=async(page,selector)=>page.locator(selector).waitFor({state:"visible",timeout:10000});
const account=async(page,panel)=>{
 if(!await page.locator("#account-menu").isVisible())await page.locator("#account-toggle").click();
 await page.locator('#account-navigation button[data-panel="'+panel+'"]').click();
};
const metrics=[];
const measure=async(page,profile,cache,base,modeName)=>{
 await page.goto(base+"?fixture=parent&mobile="+(profile==="mobile"?"1":"0"),{waitUntil:"load"});
 await visible(page,"#dashboard-panel");
 await page.waitForFunction(()=>document.getElementById("dashboard-announcements").textContent.includes("Fictional announcement")&&document.getElementById("dashboard-quick-grid").querySelector(".dashboard-quick-tile"),null,{timeout:10000});
 const stat=await page.evaluate(()=>{
  const nav=performance.getEntriesByType("navigation")[0],resources=performance.getEntriesByType("resource");
  return {usableMs:Math.round(performance.now()),loadMs:Math.round(nav.loadEventEnd),localRequests:resources.length+1,transferBytes:nav.transferSize+resources.reduce((s,x)=>s+x.transferSize,0),fixtureCalls:window.__fixtureCalls.length};
 });
 metrics.push({profile,cache,...stat});
 console.log("BASECAMP_BROWSER_TRIAL "+JSON.stringify({profile,cache,...stat}));
};
(async()=>{
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const base="http://127.0.0.1:"+server.address().port+"/";
  const executable=process.env.BASECAMP_CHROME;
  assert.ok(executable&&fs.existsSync(executable),"No installed browser");
  browser=await chromium.launch({executablePath:executable,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]});
  const unexpected=[],pageErrors=[];
  const make=async(profile,viewport=null)=>{
   const mobile=profile==="mobile",ctx=await browser.newContext({viewport:viewport||(mobile?{width:390,height:844}:{width:1440,height:900}),deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
   // Even if a future app adds a network integration, the browser cannot use it.
   await ctx.route("**/*",route=>{const u=new URL(route.request().url());if(u.origin!==new URL(base).origin){unexpected.push(u.origin);return route.abort();}return route.continue();});
   const page=await ctx.newPage();
   page.on("pageerror",err=>pageErrors.push(String(err.message).slice(0,200)));
   return {ctx,page};
  };
  for(const profile of ["desktop","mobile"]){
   for(let trial=0;trial<5;trial++){
    // Separate browser contexts provide cold resource caches. Route interception
    // disables Playwright's HTTP cache, so warm means reload with the same
    // browser context, not a verified HTTP-cache hit; label accordingly.
    const {ctx,page}=await make(profile);
    await measure(page,profile,"fresh-context",base);
    await measure(page,profile,"same-context-reload",base);
    await ctx.close();
   }
  }
  const {ctx,page}=await make("mobile");
  await page.goto(base+"?fixture=parent&mobile=1",{waitUntil:"load"});await visible(page,"#dashboard-panel");await visible(page,"#mobile-bottom-nav");
  assert.equal(await page.locator("#mobile-bottom-nav button").count(),5);
  await account(page,"packing-panel");await visible(page,"#packing-navigation .mobile-card-heading");
  await page.locator('#packing-navigation button[data-packing-category="backpacking"]').click();
  await visible(page,"#packing-panel");
  await account(page,"resource-center-panel");await visible(page,"#resource-center-panel");
  await account(page,"welcome-panel");await visible(page,"#welcome-panel");
  await account(page,"my-scouts-panel");await visible(page,"#my-scouts-panel");
  await account(page,"my-settings-panel");
  for(const key of ["scrolling-announcements","color-scheme","button-colors","quick-access","navigation-order"]){
   await page.locator("#my-settings-navigation .mobile-section-toggle").click();
   await page.locator('#my-settings-navigation button[data-settings-section="'+key+'"]').click();
   await visible(page,'#my-settings-panel [data-settings-pane="'+key+'"]');
   assert.equal(await page.locator('#my-settings-panel [data-settings-pane]:visible').count(),1);
  }
  await visible(page,"#my-settings-list");await visible(page,"#my-settings-save");
  await page.locator("#my-settings-list .appearance-moves button:not(:disabled)").first().click();
  await page.locator("#my-settings-save").click();
  await page.waitForFunction(()=>document.getElementById("my-settings-status").textContent.includes("saved"),null,{timeout:10000});
  await page.locator("#my-settings-navigation .mobile-section-toggle").click();
  await page.locator('#my-settings-navigation button[data-settings-section="color-scheme"]').click();
  await page.locator('[data-theme-choice="blue-ridge"]').click();
  await page.locator("#theme-save").click();
  await page.waitForFunction(()=>document.documentElement.dataset.basecampTheme==="blue-ridge",null,{timeout:10000});
  await page.locator("#my-settings-navigation .mobile-section-toggle").click();
  await page.locator('#my-settings-navigation button[data-settings-section="scrolling-announcements"]').click();
  await page.locator(".ticker-preference-row label").click();
  await page.waitForFunction(()=>document.getElementById("ticker-preference-show").checked===false&&!document.getElementById("ticker-preference-show").disabled,null,{timeout:10000});
  console.log("BASECAMP_BROWSER_STEP mobile parent navigation and settings passed");
  await page.locator("#account-toggle").click();
  await page.locator("#sign-out").scrollIntoViewIfNeeded();
  await page.locator("#sign-out").click({timeout:10000});
  await visible(page,"#login-card");
  console.log("BASECAMP_BROWSER_STEP mobile parent sign-out passed");
  assert.equal(await page.locator('#account-navigation button[data-panel="packing-panel"]').count(),0);
  await ctx.close();
  for(const [profile,kind] of [["mobile","scout"],["mobile","pending"],["desktop","parent"]]){
   const {ctx,page}=await make(profile);
   await page.goto(base+"?fixture="+kind+"&mobile="+(profile==="mobile"?"1":"0"),{waitUntil:"load"});
   await visible(page,kind==="pending"?"#access-panel":"#dashboard-panel");
   assert.equal(await page.locator('#account-navigation button[data-panel="my-scouts-panel"]').count(),0);
   if(kind==="pending")assert.equal(await page.locator('#account-navigation button[data-panel="packing-panel"]').count(),0);
   if(kind==="scout")assert.equal(await page.locator('#account-navigation button[data-panel="packing-panel"]').count(),1);
   if(profile==="desktop")assert.equal(await page.locator('#account-navigation button[data-panel="packing-panel"]').count(),0);
   await ctx.close();
  }
  // Exercise an actual pointer click in both compact portrait and landscape.
  // A forced click would conceal stacking context regressions.
  for(const viewport of [{width:360,height:640},{width:844,height:390}]){
   const {ctx,page}=await make("mobile",viewport);
   await page.goto(base+"?fixture=parent&mobile=1",{waitUntil:"load"});
   await visible(page,"#dashboard-panel");
   await page.locator("#account-toggle").click();
   await page.locator("#sign-out").scrollIntoViewIfNeeded();
   const geometry=await page.evaluate(()=>{
    const menu=document.getElementById("account-menu"),nav=document.getElementById("mobile-bottom-nav");
    const button=document.getElementById("sign-out"),r=button.getBoundingClientRect();
    return {menuBottom:menu.getBoundingClientRect().bottom,navTop:nav.getBoundingClientRect().top,signOutClickable:button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),headerZ:getComputedStyle(document.querySelector(".site-header")).zIndex};
   });
   console.log("BASECAMP_BROWSER_MENU "+JSON.stringify({viewport,...geometry}));
   assert.ok(geometry.signOutClickable,"Sign out is obstructed");
   await page.locator("#sign-out").click({timeout:10000});await visible(page,"#login-card");
   await ctx.close();
  }
  // A fixture browser is not a database/RLS or real OAuth test.
  assert.equal(unexpected.length,0,"Unexpected external request was blocked");
  assert.deepEqual(pageErrors,[],"Unhandled browser errors");
  console.log("BASECAMP_BROWSER_SMOKE "+JSON.stringify({status:"pass",profiles:["mobile-parent","mobile-scout","mobile-pending","desktop-parent"],trials:metrics.length,unexpectedExternalRequests:unexpected.length,pageErrors:pageErrors.length}));
 }catch(err){console.error("BASECAMP_BROWSER_FAILURE "+String(err.stack||err.message).slice(0,4500));process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})();
