"use strict";
// Use the real Basecamp browser assets, replace only the hosted SDK with a local
// fixture and further restrict CSP. The workflow has NO external network after
// installation; the only enabled interface is loopback.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict"),cp=require("node:child_process");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT);
const docs=path.resolve("docs"),fixture=fs.readFileSync("tests/fixtures/event-packing-sdk.cjs","utf8");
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

const visible=async(page,selector)=>page.locator(selector).waitFor({state:"visible",timeout:15000});
const listId="00000000-0000-4000-8000-000000000011";
(async()=>{
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const base="http://127.0.0.1:"+server.address().port+"/",executable=process.env.BASECAMP_CHROME;
  assert.ok(executable&&fs.existsSync(executable),"No installed browser");
  browser=await chromium.launch({executablePath:executable,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]});
  const unexpected=[],errors=[];
  for(const [profile,kind] of [["desktop","leader"],["mobile","leader"],["desktop","parent"],["mobile","parent"],["mobile","scout"]]){
   const mobile=profile==="mobile",ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
   await ctx.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin){unexpected.push(url.origin);return route.abort();}return route.continue();});
   const page=await ctx.newPage();page.on("pageerror",error=>errors.push(error.message));
   console.log("EVENT_PACKING_PROFILE "+profile+" "+kind);
   await page.goto(base+"?fixture="+kind+"&mobile="+(mobile?"1":"0"),{waitUntil:"load"});
   await visible(page,"#dashboard-panel");
   const entry=mobile?page.locator('#dashboard-events a[aria-label="View details for Fictional Campout"]'):page.locator("#next-outing-title");
   await entry.waitFor({state:"visible",timeout:15000});
   assert.ok((await entry.textContent()).includes("Fictional Campout"));
   await entry.click({timeout:15000});await visible(page,"#event-details-panel");await visible(page,"#event-detail-document");
   console.log("Opened actual "+profile+" event details");
   const link=page.locator("#event-packing-link"),field=page.locator("#event-packing-field");
   assert.equal(await field.isVisible(),false);
   if(kind==="leader"){
    assert.equal(await link.isVisible(),false);
    await page.locator("#event-info-edit").click();await visible(page,"#event-packing-field");
    await page.waitForFunction(()=>!document.getElementById("event-packing-select").disabled,null,{timeout:15000});
    assert.equal(await page.locator("#event-packing-select option").count(),3);
    await page.locator("#event-packing-select").selectOption(listId);
    await page.locator("#event-info-save").click();await visible(page,"#event-packing-link");
    assert.equal(await field.isVisible(),false);
    // Refresh reads the stored fixture rather than relying on unsaved UI state.
    await page.locator("#event-detail-refresh").click();await visible(page,"#event-packing-link");
    await page.locator("#event-info-edit").click();await visible(page,"#event-packing-field");
    await page.waitForFunction(()=>!document.getElementById("event-packing-select").disabled,null,{timeout:15000});
    assert.equal(await page.locator("#event-packing-select").inputValue(),listId);
    await page.locator("#event-packing-select").selectOption("");
    await page.locator("#event-info-save").click();await page.waitForFunction(()=>document.getElementById("event-info-edit").hidden===false&&document.getElementById("event-packing-link").hidden===true,null,{timeout:15000});
    await page.locator("#event-info-edit").click();await page.waitForFunction(()=>!document.getElementById("event-packing-select").disabled,null,{timeout:15000});
    await page.locator("#event-packing-select").selectOption(listId);await page.locator("#event-info-save").click();await visible(page,"#event-packing-link");
   }else{
    assert.equal(await page.locator("#event-info-edit").isVisible(),false);
   }
   assert.equal(await link.textContent(),"Fictional event gear");
   const geometry=await link.evaluate(el=>{
    const print=document.getElementById("event-info-print"),refresh=document.getElementById("event-detail-refresh"),r=el.getBoundingClientRect(),p=print.getBoundingClientRect(),f=refresh.getBoundingClientRect(),style=getComputedStyle(el);
    return {height:r.height,width:r.width,font:style.fontSize,margin:parseFloat(style.marginRight),gap:p.left-r.right,printHeight:p.height,refreshHeight:f.height,title:el.title};
   });
   assert.equal(geometry.font,"12px");
   assert.ok(geometry.height<=Math.max(geometry.printHeight,geometry.refreshHeight)+1,"Packing button should match adjacent controls");
   assert.ok(geometry.width<=281,"Packing button should remain compact");
   assert.ok(geometry.title.includes("Fictional event gear"),"Full title stays accessible");
   if(mobile)assert.equal(geometry.margin,0);
   else {assert.equal(geometry.margin,56);assert.ok(geometry.gap>=55,"Packing link should sit left of Print");}
   console.log("PACKING_LINK_GEOMETRY "+profile+" "+JSON.stringify(geometry));
   assert.ok(await link.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth+1}),"Event link exceeds viewport");
   console.log("Opening linked packing list for "+profile+" "+kind);
   await link.click({timeout:15000});await visible(page,"#packing-panel");await visible(page,"#packing-documents .packing-document h3");
   assert.equal(await page.locator("#packing-documents .packing-document h3").textContent(),"Fictional event gear");
   assert.ok(await page.locator("#packing-documents .packing-document").textContent().then(t=>t.includes("Sleeping bag")));
   assert.ok(await page.getByRole("button",{name:"Print List",exact:true}).isVisible());
   if(mobile)assert.equal(await page.locator("#packing-navigation").getAttribute("data-mobile-card-stage"),"detail");
   await ctx.close();console.log("PASS "+profile+" "+kind);
  }
  assert.deepEqual(unexpected,[],"External requests attempted");assert.deepEqual(errors,[],"Unhandled browser exceptions");
  console.log("PASS event packing desktop/mobile interaction with fictional users and exact-list navigation");
 }catch(err){console.error(String(err.stack||err.message).slice(0,4500));process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})();
