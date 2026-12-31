"use strict";
// Run only with the external network namespace disabled, on fictional records.
const fs=require("node:fs"),path=require("node:path"),http=require("node:http"),assert=require("node:assert/strict");
const {chromium}=require(process.env.BASECAMP_PLAYWRIGHT);
const docs=path.resolve("docs"),fixture=fs.readFileSync("stabilization/view-as-outer-fixture.cjs","utf8");
const index=fs.readFileSync(path.join(docs,"index.html"),"utf8");
const sdk=/<script\b[^>]*src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[^"]+"[^>]*><\/script>/g;
assert.equal([...index.matchAll(sdk)].length,1);
const html=index.replace(sdk,'<script defer src="./__fixture-sdk.js"></script>');
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".webmanifest":"application/manifest+json"};
const csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob: data:; manifest-src 'self'; base-uri 'none'; frame-src blob:; object-src 'none'; form-action 'none'";
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1"),name=url.pathname.slice(1),file=path.resolve(docs,name);
 res.setHeader("Content-Security-Policy",csp);res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Cache-Control","no-store");
 if(!name){res.setHeader("Content-Type","text/html");return res.end(html);}
 if(name==="__fixture-sdk.js"){res.setHeader("Content-Type","text/javascript");return res.end(fixture);}
 if(!file.startsWith(docs+path.sep)||!Object.hasOwn(types,path.extname(file))||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end("Not found");}
 res.setHeader("Content-Type",types[path.extname(file)]);fs.createReadStream(file).pipe(res);
});
(async()=>{
 let browser;
 try{
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const base="http://127.0.0.1:"+server.address().port+"/",origin=new URL(base).origin;
  browser=await chromium.launch({executablePath:process.env.BASECAMP_CHROME,headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]});
  const unexpected=[];
  for(const profile of ["desktop","mobile"]){
   const mobile=profile==="mobile",ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},deviceScaleFactor:1,isMobile:mobile,hasTouch:mobile});
   await ctx.route("**/*",route=>{const u=new URL(route.request().url());if(u.origin!==origin){unexpected.push(u.origin);return route.abort();}return route.continue();});
   const page=await ctx.newPage();
   page.on("pageerror",e=>console.log("PAGE ERROR: "+e.message.slice(0,400)));
   page.on("console",e=>{if(e.type()==="error")console.log("BROWSER: "+e.text().slice(0,350));});
   const navigate=async (role,seniorRanks=false,multiScout=false,committeeFixture=false)=>{
    await page.goto(base+"?fixture="+role+"&mobile="+(mobile?"1":"0")+(seniorRanks?"&senior-ranks=1":"")+(multiScout?"&multi-scout=1":"")+(committeeFixture?"&committee-fixture=1":""),{waitUntil:"load"});
    await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:20000});
    await page.locator("#account-toggle").click();
   };
   const checkAccessLoader=async()=>{
    const splash=page.locator("#access-loading"),progress=splash.locator("#access-loading-progress");
    // Test an ordinary fast verification after a deliberately paused session restore.
    await page.goto(base+"?fixture=parent&mobile="+(mobile?"1":"0")+"&loading-boot=1",{waitUntil:"load"});
    await splash.waitFor({state:"visible"});
    await page.waitForFunction(()=>document.getElementById("access-loading-unit").textContent==="Troop 450");
    assert.equal(await progress.getAttribute("aria-valuenow"),"8");
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),true);
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    const releasedAt=await page.evaluate(()=>{const t=performance.now();window.__releaseAccessSession();return t;});
    await page.locator("#dashboard-panel").waitFor({state:"visible"});
    await splash.waitFor({state:"hidden"});
    const elapsed=await page.evaluate(t=>performance.now()-t,releasedAt);
    assert.equal(await progress.getAttribute("aria-valuenow"),"100");
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),false);
    const timing=await page.evaluate(()=>performance.getEntriesByName("basecamp-auth-to-dashboard").at(-1)?.duration);
    assert.ok(Number.isFinite(timing));
    console.log("PASS "+profile+" session restore; fixture auth-to-dashboard "+Math.round(timing)+" ms; release-to-visible "+Math.round(elapsed)+" ms");
    await page.locator('#navigation button[data-panel="overview-panel"]').evaluate(button=>button.click());
    await page.locator("#overview-panel").waitFor({state:"visible"});
    await page.goBack();await page.locator("#dashboard-panel").waitFor({state:"visible"});
    await page.goForward();await page.locator("#overview-panel").waitFor({state:"visible"});
    await page.goBack();await page.locator("#dashboard-panel").waitFor({state:"visible"});
    const load=role=>page.goto(base+"?fixture="+role+"&mobile="+(mobile?"1":"0")+"&loading-fixture=1",{waitUntil:"load"});
    await load("parent");
    await splash.waitFor({state:"visible"});
    await page.waitForFunction(()=>document.getElementById("access-loading-unit").textContent==="Troop 450");
    await page.waitForFunction(()=>document.querySelector("#access-loading .access-loading-picture img").naturalWidth===360);
    assert.equal(await progress.getAttribute("aria-valuenow"),"8");
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    assert.equal(await page.locator("#access-panel").isVisible(),false);
    assert.equal(await page.locator("#workspace-status").textContent(),"");
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),true);
    const r=await splash.boundingBox(),art=await splash.locator(".access-loading-picture").boundingBox(),bar=await progress.boundingBox();
    assert.ok(r&&art&&bar&&Math.abs(r.width-(mobile?390:1440))<=1&&art.x>=0&&art.x+art.width<=r.width&&bar.y>=art.y+art.height&&bar.y+bar.height<=r.height,"Splash and artwork fit the viewport");
    await page.evaluate(()=>window.__releaseAccessUser());
    await page.waitForFunction(()=>document.getElementById("access-loading-progress").getAttribute("aria-valuenow")==="74");
    assert.equal(await splash.isVisible(),true);
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    await page.evaluate(()=>window.__releaseAccessCommunication());
    await page.locator("#dashboard-panel").waitFor({state:"visible"});
    await splash.waitFor({state:"hidden"});
    assert.equal(await progress.getAttribute("aria-valuenow"),"100");
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),false);
    await load("pending");
    await splash.waitFor({state:"visible"});
    await page.evaluate(()=>window.__releaseAccessUser());
    await page.locator("#access-panel").waitFor({state:"visible"});
    await splash.waitFor({state:"hidden"});
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),false);
    await load("access-error");
    await splash.waitFor({state:"visible"});
    await page.evaluate(()=>window.__releaseAccessUser());
    await splash.waitFor({state:"hidden"});
    assert.match(await page.locator("#workspace-status").textContent(),/Unable to verify the account/);
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    assert.equal(await page.locator("#main").evaluate(el=>el.inert),false);
    await load("signed-out");
    await page.locator("#signed-out").waitFor({state:"visible"});
    assert.equal(await splash.isVisible(),false);
    const google=page.locator("#google-sign-in"),methods=page.locator("#email-auth-methods"),password=page.locator("#email-auth-password-choice"),code=page.locator("#email-auth-code-choice"),start=page.locator("#login-email-address"),address=page.locator("#email-auth-address"),secret=page.locator("#email-auth-password"),eye=page.locator("#email-auth-password-toggle"),create=page.locator("#email-auth-create-choice");
    await methods.waitFor({state:"visible"});
    assert.equal(await password.getAttribute("aria-pressed"),"true","Password remains the default");
    assert.equal(await code.getAttribute("aria-pressed"),"false");
    assert.equal(await start.isVisible(),false);
    assert.equal(await secret.isVisible(),true);
    await code.click();
    assert.equal(await start.isVisible(),true);
    assert.equal(await secret.isVisible(),false);
    assert.equal(await page.locator("#login-card .intro").count(),0);
    assert.equal(await page.locator("#title").evaluate(el=>getComputedStyle(el).textAlign),"center");
    const googleBox=await google.boundingBox(),methodsBox=await methods.boundingBox(),sendBox=await page.locator("#email-auth-send-code").boundingBox();
    assert.ok(googleBox&&methodsBox&&sendBox&&googleBox.y+googleBox.height<methodsBox.y,"Google is above the email methods");
    assert.ok(googleBox.width<sendBox.width&&googleBox.height>=44,"Smaller Google action remains touch accessible");
    assert.ok(await page.locator("#email-auth-new-account").evaluate(el=>parseFloat(getComputedStyle(el).borderTopWidth)>=1),"Account creation is visually separated");
    await start.fill("fixture@example.invalid");await password.click();
    assert.equal(await password.getAttribute("aria-pressed"),"true");
    assert.equal(await code.getAttribute("aria-pressed"),"false");
    assert.equal(await address.inputValue(),"fixture@example.invalid");
    assert.equal(await google.isVisible(),true);assert.equal(await create.isVisible(),true);
    await secret.fill("fictional-password");
    await eye.click();assert.equal(await secret.getAttribute("type"),"text");
    assert.equal(await eye.getAttribute("aria-pressed"),"true");
    await code.click();assert.equal(await start.inputValue(),"fixture@example.invalid");
    assert.equal(await secret.inputValue(),"");assert.equal(await secret.getAttribute("type"),"password");
    await password.click();await page.locator("#email-auth-forgot").click();
    assert.equal(await code.getAttribute("aria-pressed"),"true");
    await create.click();assert.equal(await methods.isVisible(),false);assert.equal(await google.isVisible(),false);
    assert.equal(await page.locator("#email-auth-name").isVisible(),true);
    await page.locator("#email-auth-cancel-code").click();assert.equal(await methods.isVisible(),true);
    assert.equal(await code.getAttribute("aria-pressed"),"true");
    console.log("PASS "+profile+" centered sign-in, smaller Google action, email method switching, password visibility reset, account creation and return");
    console.log("PASS "+profile+" dynamic Troop 450 trailer splash, artwork, real progress, approved/pending/error/signed-out outcomes");
   };
   await checkAccessLoader();
   const checkReportToolbar=async()=>{
    await page.goto(base+"?fixture=parent&mobile="+(mobile?"1":"0")+"&reports-fixture=1",{waitUntil:"load"});
    await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:20000});
    await page.evaluate(()=>document.querySelector('#navigation button[data-panel="leadership-reports-panel"]').click());
    await page.locator('#leadership-center [data-leadership-card="reports"]').click();
    const root=page.locator("#leadership-report-content"),toolbar=root.locator(".leadership-report-toolbar"),title=toolbar.locator("h2"),submit=page.locator("#leadership-new"),refresh=page.locator("#leadership-refresh"),summary=page.locator("#leadership-summary");
    await submit.waitFor({state:"visible"});
    await page.waitForFunction(()=>document.getElementById("leadership-summary").textContent==="1–1 reports");
    assert.equal(await submit.isEnabled(),true);
    assert.equal(await refresh.isEnabled(),true);
    const checkMobile=async()=>{
     const [t,h,s,r]=await Promise.all([toolbar.boundingBox(),title.boundingBox(),submit.boundingBox(),refresh.boundingBox()]);
     assert.ok(t&&h&&s&&r);
     assert.ok(Math.abs(t.x+t.width-(r.x+r.width))<=2,"Refresh at far right");
     assert.ok(Math.abs(t.x+t.width-(s.x+s.width))<=2,"Submit New Report at far right");
     assert.ok(Math.abs(r.y-t.y)<=2&&s.y>=r.y+r.height&&s.y>=h.y+h.height,"Refresh on top row, Submit New Report below");
     assert.ok(h.x+h.width<=r.x&&h.width>=150,"Readable report title");
     assert.equal(await title.evaluate(el=>getComputedStyle(el).overflowWrap),"normal");
     assert.equal(await summary.evaluate(el=>getComputedStyle(el).clipPath),"inset(50%)");
     assert.ok(await toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),"No toolbar overflow");
    };
    if(mobile){
     await checkMobile();
     await page.setViewportSize({width:320,height:740});await checkMobile();
     await page.setViewportSize({width:390,height:844});
    }else{
     assert.equal(await toolbar.evaluate(el=>getComputedStyle(el).display),"flex");
     assert.equal(await summary.evaluate(el=>getComputedStyle(el).clipPath),"none");
     assert.ok((await summary.boundingBox()).width>20,"Desktop report count remains visible");
    }
    const before=await page.evaluate(()=>window.__fixtureCalls.filter(x=>x==="rpc:get_toolbox_leadership_report_access").length);
    await refresh.click();
    await page.waitForFunction(n=>window.__fixtureCalls.filter(x=>x==="rpc:get_toolbox_leadership_report_access").length>n,before);
    await page.waitForFunction(()=>document.getElementById("leadership-summary").textContent==="1–1 reports");
    assert.equal(await submit.isEnabled(),true);
    console.log("PASS "+profile+" Leadership Reports toolbar, report count, refresh, and submission action");
   };
   await checkReportToolbar();
   const checkDashboardOverview=async(hasPersonal)=>{
    const panel=page.locator("#dashboard-panel"),metrics=panel.locator(".dashboard-metrics"),personal=metrics.locator("#home-family-dashboard"),stats=metrics.locator(".dashboard-troop-stat"),leaderboard=metrics.locator("#dashboard-login-race");
    assert.equal(await stats.count(),3);
    assert.equal(await leaderboard.count(),1,"The leaderboard card is present in the metrics row");
    await personal.waitFor({state:hasPersonal?"visible":"hidden"});
    await leaderboard.waitFor({state:"visible"});
    for(let i=0;i<3;i++)assert.equal(await stats.nth(i).isVisible(),!mobile,"Troop counts remain on desktop only");
    assert.equal(await metrics.isVisible(),true,"The approved account's leaderboard keeps the metrics row visible");
    assert.equal(await panel.locator(".dashboard-main-row").isVisible(),true);
    if(mobile){
     const layout=await metrics.evaluate(el=>{
      const rect=node=>{const r=node.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
      const visible=[...el.querySelectorAll(":scope > .dashboard-stat")].filter(node=>getComputedStyle(node).display!=="none"&&node.getBoundingClientRect().height>0);
      return {row:rect(el),cards:visible.map(node=>({id:node.id,...rect(node)})),gap:parseFloat(getComputedStyle(el).rowGap)||0,overflow:el.scrollWidth-el.clientWidth};
     });
     assert.deepEqual(layout.cards.map(card=>card.id),hasPersonal?["home-family-dashboard","dashboard-login-race"]:["dashboard-login-race"],"Only the intended mobile metric cards are visible, in order");
     assert.ok(layout.overflow<=2,"Metrics row has no horizontal overflow");
     for(const card of layout.cards){
      assert.ok(Math.abs(card.left-layout.row.left)<=2&&Math.abs(card.width-layout.row.width)<=2,"Each visible mobile metric card occupies its full row width");
      assert.ok(card.top>=layout.row.top-2&&card.bottom<=layout.row.bottom+2,"Each visible card fits the metrics row vertically");
     }
     assert.ok(Math.abs(layout.cards[0].top-layout.row.top)<=2&&Math.abs(layout.cards.at(-1).bottom-layout.row.bottom)<=2,"No empty space at either end of the metrics row");
     if(hasPersonal)assert.ok(Math.abs(layout.cards[1].top-layout.cards[0].bottom-layout.gap)<=2,"Leaderboard and personal card use the intended gap without overlap");
    }
    console.log("PASS "+profile+" troop overview layout with leaderboard ("+(hasPersonal?"personal card":"no personal card")+")");
   };
   const checkProgressLayout=async()=>{
    const p=await page.locator("#dashboard-personal-summary .dashboard-personal-identity").evaluate(el=>{
     const rect=n=>{const r=n.getBoundingClientRect();return {width:r.width,height:r.height,midY:(r.top+r.bottom)/2};};
     const bar=el.querySelector("progress"),ratio=el.querySelector(".dashboard-personal-progress-ratio"),row=el.querySelector(".dashboard-personal-progress-row");
     return {identity:rect(el),bar:rect(bar),ratio:rect(ratio),row:rect(row),font:parseFloat(getComputedStyle(ratio).fontSize)};
    });
    assert.ok(p.bar.width>=(mobile?30:38)&&p.bar.height>=(mobile?7:8)&&p.font>=(mobile?13:14),"rank progress should be more legible");
    assert.ok(Math.abs(p.bar.midY-p.ratio.midY)<=2&&Math.abs(p.row.midY-p.identity.midY)<=2,"rank progress bar and percentage should be vertically centered");
   };
   const checkPartials=async()=>{
    const card=page.locator("#home-family-dashboard");
    const row=card.locator(".dashboard-personal-badges");
    await page.waitForFunction(()=>document.querySelector("#dashboard-personal-summary .dashboard-personal-partials-count")?.textContent==="2",null,{timeout:10000});
    assert.deepEqual(await row.locator(".dashboard-personal-metric-label").allTextContents(),["Merit Badges Earned","Merit Badge Partials","Eagle Required"]);
    assert.deepEqual(await row.locator(".dashboard-personal-metric-count").allTextContents(),["1","2","1/13"]);
    assert.equal(await card.locator(".dashboard-personal-progress-ratio").textContent(),"50%");
    assert.equal(await card.locator(".dashboard-personal-progress-row").getAttribute("title"),"1 of 2 next-rank requirements with recorded dates");
    assert.equal(await card.locator("progress").evaluate(el=>el.value/el.max),.5);
    await checkProgressLayout();
    assert.doesNotMatch(await card.textContent(),/Open dashboard/i);
    assert.equal(await card.locator("#dashboard-personal-open").getAttribute("type"),"button");
    assert.equal(await card.locator("#dashboard-personal-arrows").isVisible(),false,"single Scout or My Trail has no arrows");
    const bounds=await row.evaluate(el=>{
     const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};};
     const card=el.closest("#home-family-dashboard");
     const identity=el.previousElementSibling;
     return {row:rect(el),identity:rect(identity),name:rect(identity.querySelector(".dashboard-personal-name")),rank:rect(identity.querySelector(".dashboard-personal-rank")),progress:rect(identity.querySelector(".dashboard-personal-progress-row")),card:rect(card),numberSize:parseFloat(getComputedStyle(el.firstElementChild.firstElementChild).fontSize),overflow:card.scrollWidth-card.clientWidth,metrics:[...el.children].map(e=>({box:rect(e),count:rect(e.firstElementChild),label:rect(e.lastElementChild)}))};
    });
    assert.ok(bounds.row.right<=bounds.card.right+1&&bounds.overflow<=2,"Metrics must fit inside the personal card");
    assert.ok(bounds.row.top>=bounds.identity.bottom-1,"Badge statistics must appear below rank progress");
    assert.ok(bounds.rank.left>=bounds.name.right-1&&bounds.progress.left>=bounds.rank.right-1,"Name, rank and percentage must be arranged horizontally");
    assert.ok(bounds.numberSize<=18&&bounds.card.bottom-bounds.card.top<=125,"Personal card must be compact");
    for(const m of bounds.metrics)assert.ok(m.count.bottom<=m.label.top+1,"Count must appear above its label");
    assert.ok(bounds.metrics[0].box.right<=bounds.metrics[1].box.left+1&&bounds.metrics[1].box.right<=bounds.metrics[2].box.left+1,"Statistics must be side by side");
    await checkDashboardOverview(true);
    console.log("PASS "+profile+" personal advancement snapshot count, rank progress and layout");
   };
   const checkDesktopPersonalHover=async()=>{
    if(mobile)return;
    await page.locator("#account-toggle").click();
    await page.mouse.move(0,0);
    const card=page.locator("#home-family-dashboard");
    const before=await card.evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
    assert.equal(before.background,"rgb(255, 255, 255)");
    const expected=await page.evaluate(()=>{
     const value=getComputedStyle(document.documentElement).getPropertyValue("--theme-surface").trim()||"#f1f5ef";
     const probe=document.createElement("span");probe.style.color=value;document.body.append(probe);
     const result=getComputedStyle(probe).color;probe.remove();return result;
    });
    await card.hover();
    await page.waitForFunction(expected=>getComputedStyle(document.getElementById("home-family-dashboard")).backgroundColor===expected,expected,{timeout:3000});
    assert.equal(await card.evaluate(el=>getComputedStyle(el).color),before.color);
    await page.locator("#account-toggle").click();
    console.log("PASS desktop personal card light hover");
   };
   const checkPreviewLayout=async running=>{
    const layout=await page.evaluate(()=>{
     const dialog=document.getElementById("view-as-dialog"),title=document.getElementById("view-as-title"),exit=document.getElementById("view-as-exit"),chooser=document.getElementById("view-as-chooser"),frame=document.getElementById("view-as-frame");
     const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};};
     return {viewport:{w:innerWidth,h:innerHeight},dialog:rect(dialog),title:rect(title),exit:rect(exit),chooser:rect(chooser),frame:rect(frame),lineHeight:parseFloat(getComputedStyle(title).lineHeight),chooserScroll:chooser.scrollHeight-chooser.clientHeight};
    });
    console.log("LAYOUT "+profile+" "+(running?"active":"chooser")+" "+JSON.stringify(layout));
    assert.ok(layout.exit.w<layout.dialog.w*.55,"Exit must not fill the header");
    assert.ok(layout.title.w>100,"Title must not collapse");
    assert.ok(layout.title.h<=layout.lineHeight*(mobile?4:2)+2,"Title must wrap naturally, not letter by letter");
    assert.ok(layout.exit.right<=layout.dialog.right+1&&layout.title.right<=layout.exit.x+1,"Header contents must fit");
    assert.ok(layout.dialog.x>=-1&&layout.dialog.right<=layout.viewport.w+1,"Dialog must fit horizontally");
    if(running){
     assert.ok(layout.frame.h>layout.viewport.h*.65&&layout.frame.w>layout.dialog.w*.85,"Running preview must retain usable viewport");
    }else{
     assert.ok(layout.dialog.w<=640+1&&layout.dialog.h<layout.viewport.h*.85,"Chooser should be compact");
     assert.ok(layout.chooserScroll<=2,"Chooser should not scroll at the standard viewport");
    }
    console.log("PASS "+profile+" "+(running?"active preview":"role chooser")+" layout");
   };
   const checkScoutSwitcher=async()=>{
    await navigate("parent",false,true);
    await page.locator("#account-toggle").click();
    const card=page.locator("#home-family-dashboard"),summary=card.locator("#dashboard-personal-summary"),arrows=card.locator("#dashboard-personal-arrows"),open=card.locator("#dashboard-personal-open");
    const previous=arrows.getByRole("button",{name:"Previous Scout",exact:true}),next=arrows.getByRole("button",{name:"Next Scout",exact:true});
    await arrows.waitFor({state:"visible"});
    await page.waitForFunction(()=>document.querySelector("#dashboard-personal-summary .dashboard-personal-earned-count")?.textContent==="1");
    assert.match(await summary.textContent(),/Fictional Linked Scout/);
    assert.equal(await summary.locator(".dashboard-personal-entry").count(),1);
    const layout=await card.evaluate(el=>{
     const icon=el.querySelector(".dashboard-stat-icon").getBoundingClientRect(),arrows=el.querySelector("#dashboard-personal-arrows").getBoundingClientRect(),copy=el.querySelector(".dashboard-personal-copy").getBoundingClientRect(),r=el.getBoundingClientRect();
     return {below:arrows.top>=icon.bottom-1,center:Math.abs((arrows.left+arrows.right)-(icon.left+icon.right))/2,inside:arrows.right<=copy.left+1&&arrows.bottom<=r.bottom+1,overflow:el.scrollWidth-el.clientWidth};
    });
    assert.ok(layout.below&&layout.center<=2&&layout.inside&&layout.overflow<=2,"arrows must fit centered beneath the emblem");
    await next.click();
    await page.waitForFunction(()=>document.querySelector("#dashboard-personal-summary .dashboard-personal-earned-count")?.textContent==="2");
    assert.equal(await page.locator("#dashboard-panel").isVisible(),true,"arrow must not navigate");
    assert.match(await summary.textContent(),/Fictional Second Scout/);
    await checkProgressLayout();
    assert.doesNotMatch(await summary.textContent(),/Fictional Linked Scout|Other Scout|Inactive Scout/);
    await previous.click();
    await page.waitForFunction(()=>document.querySelector("#dashboard-personal-summary .dashboard-personal-earned-count")?.textContent==="1");
    await previous.click();
    await page.waitForFunction(()=>document.querySelector("#dashboard-personal-summary .dashboard-personal-earned-count")?.textContent==="2");
    assert.equal(await open.getAttribute("aria-label"),"Open My Scout: Fictional Second Scout");
    // Click the emblem, not the text: the entire card surface still opens.
    const emblem=await card.locator(".dashboard-stat-icon").boundingBox();
    assert.ok(emblem,"emblem must be visible");
    await page.mouse.click(emblem.x+emblem.width/2,emblem.y+emblem.height/2);
    await page.locator("#my-scouts-panel").waitFor({state:"visible"});
    await page.locator("#family-personal-dashboard .personal-dashboard-heading h2").filter({hasText:"Fictional Second Scout"}).waitFor({state:"visible"});
    assert.equal(await page.locator("#family-personal-dashboard select").inputValue(),"00000000-0000-4000-8000-000000000010");
    await page.locator("#family-personal-dashboard .personal-dashboard-card").first().waitFor({state:"visible"});
    console.log("PASS "+profile+" single visible Scout, independent arrows, wraparound and selected-Scout detail navigation");
   };
   const checkPostFeed=async()=>{
    await navigate("parent");
    await page.locator("#account-toggle").click();
    await page.evaluate(()=>document.querySelector('#navigation button[data-panel="posts-chats-panel"]').click());
    const feed=page.locator("#pc-feed"),posts=feed.locator("#pc-post-list>.pc-post"),composer=feed.locator("#pc-post-form"),newPost=feed.locator("#pc-new-post");
    await posts.first().waitFor({state:"visible",timeout:10000});
    await page.waitForFunction(()=>!document.querySelector("#pc-new-post").disabled);
    assert.equal(await posts.count(),2);assert.equal(await composer.isVisible(),false);
    assert.equal(await posts.first().locator(".pc-post-avatar").textContent(),"FL");
    assert.equal(await posts.first().locator(".pc-post-identity strong").textContent(),"Fictional Leader");
    assert.match(await posts.first().locator(".pc-post-avatar").getAttribute("data-tone"),/^[0-4]$/);
    assert.equal(await feed.locator(".pc-feed-heading p").textContent(),"News, updates & conversations");
    const polish=await feed.evaluate(root=>{
     const cs=e=>getComputedStyle(e),header=root.querySelector(".pc-feed-header"),card=root.querySelector(".pc-post"),button=root.querySelector("#pc-new-post"),actions=card.querySelector(".pc-post-actions");
     return {header:cs(header).backgroundImage,headerColor:cs(header).backgroundColor,shadow:cs(card).boxShadow,radius:parseFloat(cs(card).borderTopLeftRadius),border:parseFloat(cs(card).borderTopWidth),bottomBorder:parseFloat(cs(card).borderBottomWidth),leftBorder:parseFloat(cs(card).borderLeftWidth),leftColor:cs(card).borderLeftColor,theme:cs(card).getPropertyValue("--theme-primary").trim(),gap:root.querySelectorAll(".pc-post")[1].getBoundingClientRect().top-card.getBoundingClientRect().bottom,gold:cs(button).backgroundColor,footer:cs(actions).backgroundColor};
    });
    assert.equal(polish.gold,"rgb(231, 198, 109)","Gold composer action must remain");
    if(mobile){
     assert.ok(polish.radius>=8&&polish.border>=1&&polish.bottomBorder>=1&&polish.leftBorder>=4&&polish.gap>=8,"Full-screen feed has distinct rounded cards, accent borders, and spacing: "+JSON.stringify(polish));
     assert.equal(await page.locator("#mobile-bottom-nav").isVisible(),false);
    }else assert.ok(polish.radius>=12&&polish.shadow!=="none"&&polish.gap>=8,"Polished desktop post cards must remain");
    assert.equal(await newPost.getAttribute("aria-label"),"New post");
    if(mobile){
     const fabLayout=async()=>newPost.evaluate(el=>{
      const r=el.getBoundingClientRect(),h=el.closest(".pc-feed-header"),icon=el.querySelector("svg").getBoundingClientRect(),cs=getComputedStyle(el);
      return {x:r.x,y:r.y,w:r.width,h:r.height,position:cs.position,radius:cs.borderRadius,gap:innerHeight-r.bottom,rightGap:innerWidth-r.right,heading:getComputedStyle(h.querySelector(".pc-feed-heading")).display,headerHeight:h.getBoundingClientRect().height,label:getComputedStyle(el.querySelector("span")).display,icon:icon.width};
     });
     const first=await fabLayout();
     assert.equal(first.heading,"none");assert.equal(first.headerHeight,0);assert.equal(first.label,"none");
     assert.ok(first.position==="fixed"&&first.w===56&&first.h===56&&first.radius==="50%"&&first.icon>=24,"Mobile compose action must be a round pencil button");
     assert.ok(first.gap>=6&&first.gap<=32&&first.rightGap>=12&&first.rightGap<=32,"Button must sit near the bottom-right of the full-screen viewport: "+JSON.stringify(first));
     const body=posts.last().locator(".pc-body"),original=await body.textContent();
     await body.evaluate(el=>{el.textContent+="\n"+("Fictional scroll test line.\n").repeat(60);});
     await feed.evaluate(el=>{el.scrollTop=el.scrollHeight;});
     await page.waitForFunction(()=>document.getElementById("pc-feed").scrollTop>100);
     assert.equal(await page.evaluate(()=>scrollY),0,"Full-screen feed scrolls without scrolling the document");
     const scrolled=await fabLayout();
     assert.ok(Math.abs(scrolled.x-first.x)<=1&&Math.abs(scrolled.y-first.y)<=1,"The pencil stays fixed as Posts scroll");
     await newPost.click();
     assert.equal(await composer.isVisible(),true);assert.equal(await newPost.isVisible(),false);
     assert.equal(await composer.locator("#pc-post-text").evaluate(el=>document.activeElement===el),true);
     await composer.locator("#pc-cancel-post").click();
     assert.equal(await newPost.isVisible(),true);
     await body.evaluate((el,value)=>{el.textContent=value;},original);
     await feed.evaluate(el=>{el.scrollTop=0;});
     console.log("PASS mobile floating pencil, no redundant feed heading, fixed placement, and compose from scrolled feed");
    }else{
     assert.ok(polish.headerColor!=="rgba(0, 0, 0, 0)"||polish.header.includes("linear-gradient"),"Desktop Posts header retains its colored surface");
     assert.equal(await feed.locator(".pc-feed-heading").isVisible(),true);
     assert.equal(await newPost.locator("span").isVisible(),true);
     assert.notEqual(await newPost.evaluate(el=>getComputedStyle(el).position),"fixed");
    }
    assert.equal(await posts.first().locator(".pc-post-identity time").getAttribute("datetime")!==null,true);
    assert.match(await posts.first().locator(".pc-body").textContent(),/Fictional meeting update/);
    const layout=await posts.first().evaluate(card=>{
     const rect=e=>e.getBoundingClientRect(),head=rect(card.querySelector(".pc-entry-head")),avatar=rect(card.querySelector(".pc-post-avatar")),name=rect(card.querySelector("strong")),time=rect(card.querySelector("time")),body=rect(card.querySelector(".pc-body")),action=rect(card.querySelector(".pc-comment-toggle")),bounds=rect(card);
     const footer=card.querySelector(".pc-post-actions"),footerStyle=getComputedStyle(footer);
     return {stacked:time.top>=name.bottom-1&&name.left>=avatar.right-1,bodyBelow:body.top>=head.bottom,actionBelow:action.top>=body.bottom,actionHeight:action.height,actionWidth:action.width,cardWidth:bounds.width,footerHeight:rect(footer).height,footerContentWidth:footer.clientWidth-parseFloat(footerStyle.paddingLeft)-parseFloat(footerStyle.paddingRight),footerPaddingTop:parseFloat(footerStyle.paddingTop),actionLeftGap:action.left-rect(footer).left-parseFloat(footerStyle.paddingLeft),iconWidth:rect(card.querySelector(".pc-comment-icon")).width,overflow:card.scrollWidth-card.clientWidth,inside:action.left>=bounds.left-1&&action.right<=bounds.right+1};
    });
    assert.ok(layout.stacked&&layout.bodyBelow&&layout.actionBelow&&layout.inside&&layout.overflow<=2,"Feed card layout must fit and read naturally");
    if(mobile){
     assert.ok(layout.actionHeight>=32&&layout.actionHeight<=36&&layout.actionWidth<=150&&layout.actionWidth<layout.cardWidth/2&&layout.footerHeight<=42&&layout.iconWidth===16,"Mobile Comment button and footer must be compact: "+JSON.stringify(layout));
     console.log("PASS mobile compact Comment button and footer");
    }else assert.ok(layout.actionHeight>=32&&layout.actionHeight<=44&&layout.actionWidth<layout.footerContentWidth&&Math.abs(layout.actionLeftGap)<=2&&layout.footerPaddingTop<=8&&layout.iconWidth>=16,"Desktop Comment button is compact and left-aligned: "+JSON.stringify(layout));
    assert.equal(await posts.first().locator(".pc-comment-label").textContent(),"Comment");
    assert.equal(await posts.first().locator(".pc-comment-count").textContent(),"1");
    await posts.first().getByRole("button",{name:/Comment on post by Fictional Leader/}).click();
    await posts.first().locator("#pc-comments .pc-bubble").first().waitFor({state:"visible",timeout:10000});
    assert.match(await posts.first().locator("#pc-comments").textContent(),/Fictional comment/);
    await page.waitForFunction(()=>!document.querySelector("#pc-new-post").disabled);
    assert.equal(await posts.count(),1,"Opening a comment thread focuses the selected post");
    assert.equal(await feed.locator("#pc-post-back").isVisible(),true,"Detail view provides return navigation");
    await feed.locator("#pc-post-back").click();
    assert.equal(await feed.locator("#pc-comments").isVisible(),false);
    assert.equal(await posts.count(),2,"Returning restores both feed cards");
    await newPost.click();assert.equal(await composer.isVisible(),true);if(mobile)assert.equal(await newPost.isVisible(),false);
    await composer.locator("#pc-post-text").fill("Draft to cancel");
    page.once("dialog",d=>d.accept());
    await composer.locator("#pc-cancel-post").click();
    assert.equal(await composer.isVisible(),false);assert.equal(await composer.locator("#pc-post-text").inputValue(),"");
    await newPost.click();await composer.locator("#pc-post-text").fill("Fictional new post");
    await composer.locator("button[type=submit]").click();
    await posts.first().locator(".pc-body").filter({hasText:"Fictional new post"}).waitFor({state:"visible",timeout:10000});
    assert.equal(await composer.isVisible(),false);
    assert.equal(await posts.count(),3);
    assert.equal(await posts.first().locator(".pc-post-avatar").count(),1);
    assert.equal(await posts.first().locator(".pc-post-mine").textContent(),"You");
    assert.equal(await posts.nth(1).locator(".pc-post-mine").count(),0);
    assert.equal(await newPost.isVisible(),true);
    console.log("PASS "+profile+" clean post feed, comment thread, draft cancellation, and publish flow");
   };
   const checkFullscreenChat=async()=>{
    await page.goto(base+"?fixture=parent&mobile="+(mobile?"1":"0")+"&chat-fixture=1",{waitUntil:"load"});
    await page.locator("#dashboard-panel").waitFor({state:"visible",timeout:20000});
    await page.evaluate(()=>document.querySelector('#navigation button[data-panel="posts-chats-panel"]').click());
    await page.locator("#pc-feed").waitFor({state:"visible"});
    const picker=page.locator("#pc-room-list"),feed=page.locator("#pc-feed");
    await page.waitForFunction(()=>!document.querySelector("#pc-new-post").disabled);
    const checkTopTabs=async()=>{
     const layout=await page.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      return {gap:rect("#pc-tabs").top-rect(".site-header").bottom,postTop:rect("#pc-tab-post").top,chatTop:rect("#pc-tab-chat").top,heading:getComputedStyle(document.querySelector("#posts-chats-panel .pc-header")).display};
     });
     assert.equal(layout.heading,"none","Redundant mobile heading must be hidden");
     assert.ok(Math.abs(layout.gap)<=2,"Mobile Posts and Chats tabs must start directly below app bar: "+JSON.stringify(layout));
     assert.ok(Math.abs(layout.postTop-layout.chatTop)<=2,"Posts and Chats buttons share the top row");
    };
    if(mobile)await checkTopTabs();
    else assert.equal(await page.locator("#posts-chats-panel .pc-header").isVisible(),true,"Desktop heading remains visible");
    if(mobile){
     const toggle=page.locator("#pc-tab-chat"),postsTab=page.locator("#pc-tab-post");
     await page.locator("#pc-new-post").click();
     await page.locator("#pc-post-text").fill("Fictional retained draft");
     await toggle.click();
     assert.equal(await picker.isVisible(),true);assert.equal(await feed.isVisible(),false,"Posts must disappear while choosing a room");
     assert.equal(await page.locator("#pc-new-post").isVisible(),false);
     await checkTopTabs();
     assert.equal(await feed.getAttribute("hidden"),null,"Keep the underlying Posts controller open");
     assert.equal(await postsTab.isVisible(),true);
     const postReads=await page.evaluate(()=>window.__fixtureCalls.filter(x=>x==="rpc:list_toolbox_troop_posts").length);
     await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
     assert.equal(await page.evaluate(()=>window.__fixtureCalls.filter(x=>x==="rpc:list_toolbox_troop_posts").length),postReads,"Covered feed should not make a foreground refresh");
     await toggle.click();assert.equal(await feed.isVisible(),true);assert.equal(await picker.isVisible(),false);
     await page.waitForFunction(n=>window.__fixtureCalls.filter(x=>x==="rpc:list_toolbox_troop_posts").length>n,postReads);
     assert.equal(await page.locator("#pc-post-text").inputValue(),"Fictional retained draft");
     await toggle.click();assert.equal(await feed.isVisible(),false);
     await postsTab.click();assert.equal(await feed.isVisible(),true);assert.equal(await picker.isVisible(),false);
     await toggle.click();await toggle.press("Escape");assert.equal(await feed.isVisible(),true);assert.equal(await picker.isVisible(),false);
     await page.locator("#pc-post-text").fill("");
     await page.locator("#pc-cancel-post").click();
     await toggle.click();assert.equal(await feed.isVisible(),false);
     console.log("PASS mobile chat picker replaces Posts, restores draft, and suspends hidden feed refresh");
    }else{
     assert.equal(await picker.isVisible(),true);assert.equal(await feed.isVisible(),true,"Desktop side-by-side navigation remains unchanged");
    }
    await picker.getByRole("button",{name:"Fictional Group A",exact:true}).click();
    const history=page.locator("#cr-messages"),composer=page.locator("#cr-form");
    await history.locator(".pc-bubble").first().waitFor({state:"visible",timeout:10000});
    await page.waitForFunction(()=>!document.querySelector("#cr-send").disabled);
    assert.equal(await page.locator("#cr-current-title").textContent(),"Fictional Group A");
    if(mobile){
     const full=async()=>{
      const layout=await page.evaluate(()=>{
       const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,height:r.height};};
       const history=document.querySelector("#cr-messages");
       return {header:rect(".site-header"),main:rect("#main"),list:rect("#cr-messages"),composer:rect("#cr-form"),viewport:visualViewport?.height||innerHeight,width:innerWidth,scrollable:history.scrollHeight>history.clientHeight,bodyScroll:document.documentElement.scrollHeight,nav:getComputedStyle(document.querySelector("#mobile-bottom-nav")).display};
      });
      assert.ok(Math.abs(layout.main.top-layout.header.bottom)<=2,"Chat must begin below the app header");
      assert.ok(Math.abs(layout.composer.bottom-layout.viewport)<=2,"Composer must end at the viewport bottom: "+JSON.stringify(layout));
      assert.ok(layout.list.left<=1&&layout.list.right>=layout.width-1&&layout.list.height>40&&layout.scrollable,"Messages must use the available full width and scroll");
      assert.ok(Math.abs(layout.list.bottom-layout.composer.top)<=2&&layout.nav==="none"&&layout.bodyScroll<=Math.ceil(layout.viewport)+2,"Only conversation scrolls; bottom nav hidden");
     };
     await page.waitForFunction(()=>document.body.classList.contains("pc-fullscreen-chat"));await full();
     assert.equal(await page.locator("#pc-new-post").isVisible(),false,"No floating post button in Chats");
     await checkTopTabs();
     const safety=page.locator(".pc-mobile-chat-details");
     await safety.locator("summary").click();assert.match(await safety.locator(".cr-safety").textContent(),/No direct messages or private replies/);
     assert.match(await safety.locator("#cr-members").textContent(),/Fictional Supervisor/);
     await safety.locator("summary").click();
     // A smaller visible viewport exercises keyboard-height adaptation.
     await page.setViewportSize({width:390,height:500});
     await page.waitForFunction(()=>parseFloat(document.body.style.getPropertyValue("--pc-chat-viewport-height"))<=500);
     await full();
     await page.setViewportSize({width:390,height:844});
     await page.waitForFunction(()=>parseFloat(document.body.style.getPropertyValue("--pc-chat-viewport-height"))>500);
     await full();
    }else{
     assert.equal(await page.locator("body").evaluate(el=>el.classList.contains("pc-fullscreen-chat")),false);
     assert.equal(await page.locator(".cr-safety").isVisible(),true,"Desktop safety notice remains visible");
    }
    await composer.locator("#cr-message").fill("Fictional chat reply");
    await composer.locator("#cr-send").click();
    await history.locator(".pc-body").filter({hasText:"Fictional chat reply"}).waitFor({state:"visible"});
    if(mobile)await page.locator("#pc-tab-chat").click();
    await picker.getByRole("button",{name:"Fictional Locked, locked",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#cr-current-title").textContent==="Fictional Locked");
    assert.equal(await composer.locator("#cr-send").isDisabled(),true);
    if(mobile)await page.locator("#pc-tab-chat").click();
    await picker.getByRole("button",{name:"Fictional Group B",exact:true}).click();
    await history.locator(".pc-body").filter({hasText:"Fictional Group B example message 28"}).waitFor({state:"visible"});
    await page.locator("#pc-tab-post").click();
    await page.locator("#pc-feed").waitFor({state:"visible"});
    if(mobile){
     await page.waitForFunction(()=>!document.body.classList.contains("pc-fullscreen-chat"));
     assert.equal(await page.locator("#mobile-bottom-nav").isVisible(),false,"Full-screen Posts also hide the bottom navigation");
     assert.equal(await page.locator("#pc-new-post").isVisible(),true);
     await page.evaluate(()=>document.querySelector('#navigation button[data-panel="dashboard-panel"]').click());
     await page.locator("#dashboard-panel").waitFor({state:"visible"});
     await page.waitForFunction(()=>!document.body.classList.contains("pc-fullscreen-communications"));
     await page.locator("#mobile-bottom-nav").waitFor({state:"visible"});
    }
    console.log("PASS "+profile+" chat layout, scrolling, safety details, send, locked room, switching and normal navigation restored");
   };
   const checkCommitteeMinutes=async()=>{
    await navigate("leader",false,false,true);
    await page.evaluate(()=>document.querySelector('#navigation button[data-panel="leadership-reports-panel"]').click());
    const home=page.locator("#leadership-center"),card=home.locator('[data-administration-destination="00000000-0000-4000-8000-000000000023"]'),minutes=page.locator("#leadership-committee-minutes-content");
    assert.equal(await home.locator('[data-leadership-card="committee-minutes"]').count(),0,"Retired native card absent");
    await card.waitFor({state:"visible"});
    assert.equal(await card.textContent(),"Troop Committee Minutes");
    await card.click();
    await minutes.waitFor({state:"visible"});
    assert.equal(await minutes.locator("h2").textContent(),"Troop Committee Minutes");
    assert.equal(await minutes.locator("p").textContent(),"No minutes have been added yet.");
    assert.equal(await minutes.locator("form,input,textarea,button,a").count(),0);
    assert.equal(await home.isVisible(),false);
    for(const id of ["report","attendance","quartermaster","plc","minutes","meetings"])assert.equal(await page.locator("#leadership-"+id+"-content").isVisible(),false);
    assert.equal(await page.locator('#leadership-navigation [data-section="committee-minutes"]').getAttribute("aria-current"),"page");
    await page.locator("#leadership-center-back").click();
    await home.waitFor({state:"visible"});
    assert.equal(await minutes.isVisible(),false);
    console.log("PASS "+profile+" empty Troop Committee Minutes page and return navigation");
   };
   if(process.env.BASECAMP_PERSONAL_ONLY==="1"){
    await checkCommitteeMinutes();
    await checkFullscreenChat();
    await checkPostFeed();
    await checkScoutSwitcher();
    await navigate("parent");await checkPartials();
    await navigate("scout");await checkPartials();
    await navigate("leader");assert.equal(await page.locator("#home-family-dashboard").isVisible(),false);await checkDashboardOverview(false);
    await ctx.close();continue;
   }
   await checkScoutSwitcher();
   await navigate("parent");
   await page.waitForFunction(()=>document.getElementById("dashboard-personal-summary").textContent.includes("Tenderfoot"),null,{timeout:10000});
   assert.equal(await page.locator("#dashboard-personal-title").textContent(),"My Scout");
   assert.match(await page.locator("#dashboard-personal-summary").textContent(),/Fictional Linked Scout/);
   assert.doesNotMatch(await page.locator("#dashboard-personal-summary").textContent(),/Other Scout|Inactive Scout/);
   assert.equal(await page.locator("#dashboard-event-count,#dashboard-online-count").count(),0);
   assert.equal(await page.locator("#dashboard-panel .dashboard-metrics .dashboard-stat").count(),5);
   await checkPartials();
   await checkDesktopPersonalHover();
   await page.waitForFunction(()=>document.querySelector("#navigation [data-patrol-id]")?.textContent.trim()==="Fictional Patrol (2)",null,{timeout:10000});
   console.log("PASS "+profile+" parent patrol navigation label and Scout count");
   await page.locator("#view-as-menu").click();
   await page.locator('#view-as-role option').nth(1).waitFor({state:"attached"});
   assert.deepEqual(await page.locator("#view-as-role option").allTextContents(),["Choose a view","Fictional Linked Scout — linked Scout"]);
   await checkPreviewLayout(false);
   if(!mobile){
    await page.setViewportSize({width:1590,height:727});
    await checkPreviewLayout(false);
    await page.setViewportSize({width:1440,height:900});
   }
   await page.locator("#view-as-role").selectOption({label:"Fictional Linked Scout — linked Scout"});
   const before=await page.locator("#account-email").textContent();
   await page.locator("#view-as-launch").click();
   const frame=page.frameLocator("#view-as-frame");
   await frame.locator("#dashboard-panel").waitFor({state:"visible",timeout:25000});
   await page.waitForFunction(()=>document.querySelector("#view-as-status").textContent.includes("Fictional data"),null,{timeout:10000});
   await checkPreviewLayout(true);
   assert.equal(await page.locator("#view-as-frame").getAttribute("sandbox"),"allow-scripts");
   assert.match(await frame.locator("#profile-name").textContent(),/Example Scout/);
   assert.match(await frame.locator("#profile-roles").textContent(),/Scout/);
   assert.match(await frame.locator("#brand-member-subtitle").textContent(),/Senior Patrol Leader/);
   assert.equal(await frame.locator('#account-navigation button[data-panel="admin-panel"]').count(),0);
   await frame.locator("#home-family-dashboard").waitFor({state:"visible"});
   assert.equal(await frame.locator("#dashboard-personal-title").textContent(),"My Trail");
   await frame.locator(".dashboard-personal-partials-count").filter({hasText:/^0$/}).waitFor({state:"visible",timeout:10000});
   assert.equal(await frame.locator('#navigation button[data-panel="my-scouts-panel"]').textContent(),"My Scouting Trail");
   const child=page.frames().find(f=>f.url().startsWith("blob:"));
   assert.ok(child,"Opaque preview frame must exist");
   const restrictions=await child.evaluate(async()=>{
    let storageBlocked=false,parentBlocked=false,networkBlocked=false;
    try{void parent.document.body;}catch{parentBlocked=true;}
    try{void sessionStorage.getItem("troop120-toolbox-auth");}catch{storageBlocked=true;}
    try{await fetch("http://127.0.0.1:1/forbidden");}catch{networkBlocked=true;}
    const client=window.supabase.createClient(),write=await client.rpc("save_toolbox_personal_theme",{}),insert=await client.from("members").insert({display_name:"Should fail"});
    return {parentBlocked,storageBlocked,networkBlocked,rpcDenied:write.error?.code==="PREVIEW_READ_ONLY",insertDenied:insert.error?.code==="PREVIEW_READ_ONLY"};
   });
   assert.deepEqual(restrictions,{parentBlocked:true,storageBlocked:true,networkBlocked:true,rpcDenied:true,insertDenied:true});
   assert.equal(await frame.locator("#sign-out").isDisabled(),true);
   await page.locator("#view-as-exit").click();await page.locator("#view-as-dialog").waitFor({state:"hidden"});
   assert.equal(await page.locator("#account-email").textContent(),before);
   assert.equal(await page.locator("#view-as-frame").getAttribute("src"),null);
   await navigate("unlinked");await page.locator("#view-as-menu").click();
   await page.waitForFunction(()=>document.querySelector("#view-as-status").textContent==="No verified preview choices available.");
   assert.equal(await page.locator("#view-as-launch").isDisabled(),true);
   await page.locator("#view-as-exit").click();
   await navigate("scout");assert.equal(await page.locator("#view-as-menu").isVisible(),false);
   assert.equal(await page.locator("#dashboard-personal-title").textContent(),"My Trail");
   await page.waitForFunction(()=>document.getElementById("dashboard-personal-summary").textContent.includes("Tenderfoot"),null,{timeout:10000});
   await checkDesktopPersonalHover();
   await checkPartials();
   await navigate("scout",true);
   await page.waitForFunction(()=>document.querySelector(".dashboard-personal-progress-ratio")?.textContent==="57%",null,{timeout:10000});
   assert.equal(await page.locator("#home-family-dashboard progress").evaluate(el=>el.max),14);
   await page.evaluate(()=>document.querySelector('#navigation button[data-panel="advancement-panel"]').click());
   await page.locator(".rank-overview-row").first().waitFor({state:"attached",timeout:10000});
   for(const [rank,percent,count] of [["Star","57%","8 of 14 completion items"],["Life","39%","7 of 18 completion items"],["Eagle","22%","6 of 27 completion items"]]){
    const row=page.locator(".rank-overview-row").filter({has:page.locator('button[aria-label="Open '+rank+' requirements"]')});
    assert.equal(await row.locator(".rank-overview-percent").textContent({timeout:10000}),percent);
    assert.ok((await row.textContent()).includes(count));
    if(mobile){
     const card=page.locator('#advancement-navigation button[data-rank="'+rank+'"] .mobile-rank-percent');
     assert.equal(await card.textContent({timeout:10000}),percent+" complete");
    }
   }
   assert.match(await page.locator(".rank-overview-row").filter({has:page.locator('button[aria-label="Open Star requirements"]')}).textContent(),/4\/4 Eagle-required · 2\/2 other merit badges/);
   console.log("PASS "+profile+" Star, Life and Eagle merit badge credit and rank progress");
   await navigate("leader");assert.equal(await page.locator("#view-as-menu").isVisible(),false);assert.equal(await page.locator("#home-family-dashboard").isVisible(),false);await checkDashboardOverview(false);
   // Exercise the actual Attendance editor with fictional calendar/roster data.
   await page.evaluate(()=>document.querySelector('#navigation button[data-panel="leadership-reports-panel"]').click());
   await page.locator('#leadership-center [data-leadership-card="attendance"]').evaluate(el=>el.click());
   await page.locator("#attendance-new").waitFor({state:"visible",timeout:10000});
   await page.locator("#attendance-new").click();
   await page.locator("#attendance-form").waitFor({state:"visible",timeout:10000});
   assert.equal(await page.locator("#attendance-title").inputValue(),"Fictional Upcoming Activity");
   assert.equal(await page.locator("#attendance-type").inputValue(),"troop-meeting");
   await page.locator("#attendance-title").fill("Fictional Manual Title");
   await page.locator("#attendance-type").selectOption("campout");
   assert.equal(await page.locator("#attendance-title").inputValue(),"Fictional Manual Title");
   console.log("PASS "+profile+" calendar-aware attendance default and manual title");
   await navigate("admin");await page.locator("#view-as-menu").click();
   await page.locator('#view-as-role option').nth(5).waitFor({state:"attached"});
   assert.deepEqual(await page.locator("#view-as-role option").allTextContents(),["Choose a view","Adult Leader","Parent / Guardian","Scout","Senior Patrol Leader","Assistant Senior Patrol Leader"]);
   await page.locator("#view-as-role").selectOption("role:aspl");await page.locator("#view-as-launch").click();
   await frame.locator("#dashboard-panel").waitFor({state:"visible",timeout:25000});
   await page.waitForFunction(()=>document.querySelector("#view-as-status").textContent.includes("Fictional data"),null,{timeout:10000});
   assert.match(await frame.locator("#brand-member-subtitle").textContent(),/Assistant Senior Patrol Leader/);
   await page.locator("#view-as-exit").click();
   console.log("PASS View As "+profile+" — family filter, role access, isolated frame, write denials, exit");
   await ctx.close();
  }
  assert.deepEqual(unexpected,[],"No requests outside loopback are permitted");
 }catch(e){console.error(e);process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})();
