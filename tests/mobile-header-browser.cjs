"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const {linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const styles=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const header=html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0];
assert.ok(header,"Expected the real header markup");
const shell=fs.readFileSync(path.join("docs",activeAsset("mobile-shell","js")),"utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:850}});
  await page.setContent(fixture);
  for(const content of styles)await page.addStyleTag({content});
  const desktop=await page.locator(".basecamp-logo-wrap").evaluate(el=>getComputedStyle(el).display);
  assert.equal(desktop,"block","Desktop wrapper remains unchanged");
  await page.evaluate(()=>{
   document.documentElement.dataset.mobilePreview="true";
   document.getElementById("workspace").hidden=false;
   document.getElementById("troop-sidebar").hidden=false;
   document.getElementById("dashboard-panel").hidden=false;
   const route=document.createElement("button");route.dataset.panel="dashboard-panel";route.textContent="Dashboard";document.getElementById("navigation").append(route);
   const control=document.getElementById("account-control");control.hidden=false;
   const chat=document.createElement("button");chat.id="mobile-posts-chats";chat.textContent="Chat";control.prepend(chat);
  });
  await page.addScriptTag({content:shell});
  await page.locator("#mobile-troop-menu-toggle").waitFor({state:"visible"});
  assert.equal(await page.locator("#mobile-troop-menu-toggle").evaluate(el=>el.parentElement.classList.contains("header-inner")&&el.nextElementSibling.classList.contains("basecamp-logo-wrap")),true,"Real mobile script places menu beside logo wrapper");
  // Simulate old mobile markup, saved BAND tile, and event links generated at runtime.
  await page.evaluate(()=>{
   const add=(parent,id,cls,href)=>{const a=document.createElement("a");a.id=id;a.className=cls;a.href=href;a.textContent="Open BAND";document.getElementById(parent).append(a);return a;};
   add("dashboard-events","legacy-mobile-band","mobile-band-link","https://band.us/band/example");
   add("dashboard-quick-grid","legacy-quick-band","dashboard-quick-tile","https://band.us/band/example");
   add("band-home-events","legacy-home-band","band-event-open","https://band.us/band/example");
   add("band-admin-events","legacy-admin-band","band-event-open","https://band.us/band/example").dataset.fallback="true";
   document.getElementById("next-outing-link").hidden=false;
   document.getElementById("event-detail-source-link").hidden=false;
  });
  const noBand=async()=>{for(const id of ["legacy-mobile-band","legacy-quick-band","legacy-home-band","legacy-admin-band","next-outing-link","event-detail-source-link"]){assert.equal(await page.locator("#"+id).evaluate(el=>getComputedStyle(el).display),"none",id+" must be suppressed");}};
  for(const width of [320,360,390,430,600,768]){
   await noBand();
   await page.setViewportSize({width,height:850});
   const a=await page.evaluate(()=>{
    const box=id=>{const r=document.getElementById(id).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,center:r.top+r.height/2}};
    return {menu:box("mobile-troop-menu-toggle"),logo:box("brand-home"),chat:box("mobile-posts-chats"),gear:box("account-toggle"),header:document.querySelector(".header-inner").getBoundingClientRect().right,wrap:getComputedStyle(document.querySelector(".header-inner")).flexWrap};
   });
   assert.equal(a.wrap,"nowrap",width+"px: no wrapping");
   assert.ok(a.menu.width>=40&&a.logo.width>0,width+"px: visible menu and logo");
   assert.ok(Math.abs(a.menu.center-a.logo.center)<=1,width+"px: vertically aligned");
   assert.ok(a.menu.right<=a.logo.left+1&&a.logo.right<=a.chat.left+1&&a.chat.right<=a.gear.left+1,width+"px: no overlapping controls");
   assert.ok(a.gear.right<=a.header+1,width+"px: header fits");
  }
  await page.evaluate(()=>{document.body.classList.remove("mobile-basecamp");delete document.documentElement.dataset.mobilePreview;});
  await page.setViewportSize({width:1440,height:850});
  assert.equal(await page.locator(".basecamp-logo-wrap").evaluate(el=>getComputedStyle(el).display),desktop);
  assert.equal(await page.locator("#mobile-troop-menu-toggle").evaluate(el=>getComputedStyle(el).display),"none");
  await noBand();
  console.log("Mobile header alignment and retired BAND controls verified at six mobile widths and desktop.");
  const loadingLogo=page.locator("#access-loading .access-loading-logo");
  assert.equal(await loadingLogo.getAttribute("src"),await page.locator(".basecamp-banner-logo").getAttribute("src"),"Loading logo matches the current header");
  assert.equal(await page.locator("#access-loading .unit-brand-logo,#access-loading .access-loading-brand").count(),0,"No old emblem or duplicate title");
  const logoData="data:image/png;base64,"+fs.readFileSync("docs/base-camp-simple.png").toString("base64");
  await loadingLogo.evaluate(async (img,src)=>{img.src=src;await img.decode();},logoData);
  await page.locator("#access-loading").evaluate(el=>{el.hidden=false;el.dataset.stage="60";});
  for(const [width,height] of [[320,640],[390,850],[740,360],[1440,900]]){
   await page.setViewportSize({width,height});
   const layout=await page.locator("#access-loading").evaluate(el=>{
    const logo=el.querySelector(".access-loading-logo"),r=logo.getBoundingClientRect();
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,loaded:logo.naturalWidth>0,progress:getComputedStyle(el).getPropertyValue("--loaded").trim(),trailer:el.querySelector(".access-loading-picture img").getAttribute("src"),unit:el.querySelector("#access-loading-unit").dataset.unitBrandText,caption:el.querySelector(".access-loading-caption").textContent};
   });
   assert.ok(layout.loaded&&layout.left>=0&&layout.right<=width&&layout.top>=0&&layout.bottom<=height,width+"x"+height+" loading logo fits");
   assert.equal(layout.progress,"60%");assert.equal(layout.trailer,"./access-packed-trailer-v2.webp");assert.equal(layout.unit,"{unit}");assert.match(layout.caption,/Loading BASE C\.A\.M\.P\./);
  }
  console.log("Current loading-screen logo, trailer, unit label and progress verified at four viewport sizes.");
  // A separate fixture exercises the real dashboard markup, stylesheet and
  // route handler without network requests, accounts or production records.
  const eventsPage=await browser.newPage({viewport:{width:1440,height:850}});
  await eventsPage.route("**/*",r=>r.abort());
  await eventsPage.setContent(fixture);
  for(const content of styles)await eventsPage.addStyleTag({content});
  await eventsPage.addScriptTag({content:fs.readFileSync("docs/"+activeAsset("dashboard"),"utf8")});
  await eventsPage.evaluate(()=>{
   const el=id=>document.getElementById(id);
   el("workspace").hidden=false;el("troop-sidebar").hidden=false;el("dashboard-panel").hidden=false;
   el("access-panel").hidden=true;el("access-loading").hidden=true;
   const b=el("dashboard-panel").querySelector('[data-dashboard-route="annual-calendar"]');b.hidden=false;
   window.__routes=[];
   window.createBasecampDashboard({client:{},el,icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),getUnit:()=>"fixture",getGeneration:()=>1,canOpen:()=>true,navigate:id=>window.__routes.push(id)});
  });
  const title=eventsPage.locator("#dashboard-panel h3").getByRole("button",{name:"Upcoming Events",exact:true});
  const annual=eventsPage.getByRole("button",{name:"Open Troop Annual Calendar",exact:true});
  for(const [width,mobile] of [[1440,false],[390,true],[320,true]]){
   await eventsPage.setViewportSize({width,height:850});
   await eventsPage.evaluate(m=>{document.body.classList.toggle("mobile-basecamp",m);document.documentElement.dataset.mobilePreview=String(m);},mobile);
   await title.waitFor({state:"visible"});
   assert.equal(await title.evaluate(el=>getComputedStyle(el).fontSize),await title.evaluate(el=>getComputedStyle(el.parentElement).fontSize),"Title retains heading size");
   assert.ok(await title.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest("header").getBoundingClientRect();return a.width>0&&a.left>=b.left-1&&a.right<=b.right+1;}),"Title fits its card");
   await title.click();assert.equal(await eventsPage.evaluate(()=>window.__routes.at(-1)),"overview-panel");
   await title.focus();await eventsPage.keyboard.press("Enter");assert.equal(await eventsPage.evaluate(()=>window.__routes.at(-1)),"overview-panel");
   await annual.click();assert.equal(await eventsPage.evaluate(()=>window.__routes.at(-1)),"annual-calendar-panel");
  }
  await eventsPage.close();
  console.log("Upcoming Events title routes by click and keyboard; annual shortcut remains independent on desktop and phone.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
