"use strict";
// Use the real Basecamp browser assets, replace only the hosted SDK with a local
// fixture and further restrict CSP. The workflow has NO external network after
// installation; the only enabled interface is loopback.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict"),cp=require("node:child_process");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT);
const docs=path.resolve("docs"),fixture=fs.readFileSync("tests/fixtures/troop-communications-sdk.cjs","utf8");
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
(async()=>{
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const base="http://127.0.0.1:"+server.address().port+"/",executable=process.env.BASECAMP_CHROME;
  assert.ok(executable&&fs.existsSync(executable),"No installed browser");
  browser=await chromium.launch({executablePath:executable,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]});
  const unexpected=[],errors=[];
  for(const [profile,kind] of [["desktop","leader"],["desktop","parent"],["desktop","scout"],["mobile","leader"],["mobile","parent"],["mobile","scout"],["mobile","pending"],["desktop","signed-out"]]){
   const mobile=profile==="mobile",ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"});
   await ctx.route("**/*",route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin){unexpected.push(url.origin);return route.abort();}return route.continue();});
   const page=await ctx.newPage();page.on("pageerror",error=>errors.push(error.message));
   console.log("COMMUNICATION_PROFILE "+profile+" "+kind);
   await page.goto(base+"?fixture="+kind+"&mobile="+(mobile?"1":"0"),{waitUntil:"load"});
   const shortcut=mobile?"#mobile-posts-chats":"#desktop-posts-chats";
   if(kind==="pending"||kind==="signed-out"){
    await visible(page,kind==="pending"?"#access-panel":"#login-card");
    assert.equal(await page.locator(shortcut).isVisible(),false);
    assert.equal(await page.locator('#navigation button[data-panel="posts-chats-panel"]').count(),0);
    await ctx.close();console.log("PASS denied "+profile+" "+kind);continue;
   }
   await visible(page,"#dashboard-panel");
   await visible(page,shortcut);await page.locator(shortcut).click();
   await visible(page,"#posts-chats-panel");await visible(page,"#pc-feed");
   await page.waitForFunction(()=>document.getElementById("pc-post-list").textContent.includes("Welcome to the fictional shared feed")&&!document.getElementById("pc-post-text").disabled,null,{timeout:15000});
   assert.equal(await page.locator('#pc-room-list [data-room-id="pilot-testing-group"]').count(),0);
   const message="Fictional "+kind+" shared post";
   await page.locator("#pc-post-text").fill(message);
   await page.locator('#pc-post-form button[type="submit"]').click();
   await page.waitForFunction(msg=>document.getElementById("pc-post-list").textContent.includes(msg),message,{timeout:15000});
   if(mobile){
    await page.locator("button.pc-mobile-chat-toggle").click();
    await visible(page,"#pc-room-list");
   }
   if(kind!=="parent"){
    await page.locator("#pc-room-list button.pc-room-link").first().click();
    await visible(page,"#cr-managed-conversation");
    await page.waitForFunction(()=>document.getElementById("cr-messages").textContent.includes("Fictional supervised chat")&&!document.getElementById("cr-message").disabled,null,{timeout:15000});
    assert.equal(await page.locator("#cr-current-title").textContent(),"Fictional supervised group");
    await page.locator("#cr-message").fill("Fictional group message");
    await page.locator("#cr-send").click();
    await page.waitForFunction(()=>document.getElementById("cr-messages").textContent.includes("Fictional group message"),null,{timeout:15000});
   }else{
    await visible(page,"#pc-room-list .pc-room-empty");
    assert.equal(await page.locator("#cr-managed-conversation").isVisible(),false);
   }
   const calls=await page.evaluate(()=>window.__fixtureCalls.slice());
   assert.ok(calls.includes("rpc:get_toolbox_communication_access")&&calls.includes("rpc:list_toolbox_troop_posts")&&calls.includes("rpc:send_toolbox_troop_posts"));
   assert.ok(!calls.some(x=>x.startsWith("FORBIDDEN_LEGACY:")),"Legacy pilot requested by an ordinary member");
   await ctx.close();console.log("PASS "+profile+" "+kind);
  }
  assert.deepEqual(unexpected,[],"External requests attempted");assert.deepEqual(errors,[],"Unhandled browser exceptions");
  console.log("PASS approved-member shared posts and assigned chat desktop/mobile");
 }catch(err){console.error(String(err.stack||err.message).slice(0,4500));process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})();
