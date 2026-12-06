"use strict";
// Render real mobile markup, styles, scripts and local images, without live
// accounts, API calls, credentials or other application initialization.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),http=require("node:http");
const {chromium}=require("playwright"),{activeAsset}=require("./active-assets.cjs");
const docs=path.resolve("docs"),html=fs.readFileSync(path.join(docs,"index.html"),"utf8");
const scripts=new Set([activeAsset("mobile-preview-start"),activeAsset("mobile-shell"),activeAsset("mobile-section-cards")]);
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,tag=>scripts.has(tag.match(/src="\.\/([^"?]+)(?:\?[^"]*)?"/)?.[1])?tag:"");
const types={".html":"text/html",".css":"text/css",".js":"application/javascript",".webp":"image/webp",".png":"image/png",".svg":"image/svg+xml",".json":"application/json",".webmanifest":"application/manifest+json"};
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,"http://localhost").pathname;
 const relative=pathname.replace(/^\/troop120-toolbox\//,"")||"index.html",file=path.resolve(docs,relative);
 if(!file.startsWith(docs+path.sep)){res.writeHead(404).end();return;}
 if(relative==="index.html"){res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"no-store"}).end(fixture);return;}
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
 res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"});fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const url="http://127.0.0.1:"+server.address().port+"/troop120-toolbox/";
 let browser;
 try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto(url+"?mobile=1",{waitUntil:"load"});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id);
   for(const id of ["workspace","troop-sidebar","account-control","advancement-navigation","advancement-panel"])el(id).hidden=false;
   for(const id of ["access-panel","access-loading","dashboard-panel"])if(el(id))el(id).hidden=true;
   for(const [panel,label] of [["dashboard-panel","Dashboard"],["advancement-panel","My Advancement"]]){
    const b=document.createElement("button");b.dataset.panel=panel;b.textContent=label;el("navigation").append(b);
   }
  });
  const groups=page.locator("#advancement-navigation>.mobile-card-groups");
  await groups.waitFor({state:"visible"});
  for(const width of [320,390,430]){
   await page.setViewportSize({width,height:844});
   for(const [name,file] of [["Rank Advancement","rank-advancement"],["Merit Badges","merit-badges"]]){
    const button=groups.getByRole("button",{name,exact:true}),img=button.locator("img.mobile-advancement-group-emblem");
    await img.waitFor({state:"visible"});
    const v=await img.evaluate(async e=>{await e.decode();const r=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();return {src:e.currentSrc,naturalWidth:e.naturalWidth,naturalHeight:e.naturalHeight,width:r.width,height:r.height,fit:getComputedStyle(e).objectFit,inside:r.left>=b.left&&r.right<=b.right&&r.top>=b.top&&r.bottom<=b.bottom};});
    assert.equal(v.src,url+"rank-emblems/"+file+".webp");
    assert.ok(v.naturalWidth>0&&v.naturalHeight>0&&v.inside);
    assert.equal(v.width,60);assert.equal(v.height,60);assert.equal(v.fit,"contain");
    assert.equal(await button.locator("svg").count(),0,"no generic substitute");
   }
   assert.equal(await groups.getByRole("button",{name:"Playbook",exact:true}).locator("svg").count(),1);
  }
  await groups.getByRole("button",{name:"Rank Advancement",exact:true}).click();
  await page.locator('#advancement-navigation nav[aria-label="Rank advancement"]').waitFor({state:"visible"});
  assert.equal(await page.locator('#advancement-navigation nav[aria-label="Rank advancement"] img.mobile-rank-emblem').count(),7);
  await page.getByRole("button",{name:"Back to My Advancement",exact:true}).click();
  await groups.getByRole("button",{name:"Merit Badges",exact:true}).click();
  await page.locator("#advancement-badge-navigation").waitFor({state:"visible"});
  assert.deepEqual(errors,[],"mobile scripts initialize without errors");
  await page.close();
  const desktop=await browser.newPage({viewport:{width:1440,height:900}});
  await desktop.route("**/*",route=>route.request().url().startsWith(url)?route.continue():route.abort());
  await desktop.goto(url+"?mobile=0",{waitUntil:"load"});
  assert.equal(await desktop.locator(".mobile-card-groups,.mobile-advancement-group-emblem").count(),0,"desktop is unaffected");
  console.log("PASS: actual mobile images decode and display on the real landing buttons at 320, 390 and 430px; navigation and desktop unchanged.");
 }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
