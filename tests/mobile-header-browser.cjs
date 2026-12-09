"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const {linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const styles=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const screenshotDir=process.env.SIGNIN_SCREENSHOT_DIR;
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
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
  const loginArt=page.locator(".login-artwork");
  assert.equal(await loginArt.getAttribute("src"),"./campfire-signin-logo-v1.webp");
  const embedArt=async (art,file)=>{
   const data="data:image/webp;base64,"+fs.readFileSync("docs/"+file).toString("base64");
   await art.evaluate(async (img,src)=>{img.src=src;await img.decode();},data);
  };
  assert.equal(await page.locator(".login-artwork-picture source").count(),0,"The same compact logo is used on all devices");
  assert.equal(await loginArt.getAttribute("width"),"720");
  assert.equal(await loginArt.getAttribute("height"),"252");
  await embedArt(loginArt,"campfire-signin-logo-v1.webp");
  // Signed-out redesign: verify real layout, keyboard-friendly account options and email
  // behavior against a fake client; never send production email during CI.
  const loginAuth=fs.readFileSync(path.join("docs",activeAsset("email-auth","js")),"utf8");
  await page.addScriptTag({content:loginAuth});
  await page.evaluate(()=>{
   document.getElementById("signed-out").hidden=false;
   window.BASECAMP_EMAIL_AUTH_ENABLED=true;
   window.loginCalls=[];
   const session={user:{id:"fake"}};
   const client={auth:{
    async signInWithOtp(args){window.loginCalls.push({method:"otp",...args});return {error:null};},
    async verifyOtp(args){window.loginCalls.push({method:"verify",...args});return {data:{session},error:null};},
    async signInWithPassword(args){window.loginCalls.push({method:"password",...args});return {data:{session},error:null};}
   }};
   const el=id=>document.getElementById(id);
   window.loginTest=window.createBasecampEmailAuth({client,el,message:(id,msg)=>el(id).textContent=msg,getGeneration:()=>1,getCurrentUser:()=>null,onSignedIn:async()=>{window.loginCalls.push({method:"signed-in"});}});
   window.loginTest.resetLogin();
   el("status").textContent="Ready to sign in.";
  });
  for(const [width,height] of [[1920,1080],[1590,740],[1366,768],[1440,900],[1024,768],[390,844],[360,640],[320,568],[320,640]]){
   await page.setViewportSize({width,height});
   await page.waitForFunction(()=>{const img=document.querySelector(".login-artwork");return img.complete&&img.naturalWidth===720&&img.naturalHeight===252;});
   const layout=await page.evaluate(()=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    const hero=document.querySelector(".login-hero").getBoundingClientRect(),panel=document.querySelector(".login-panel").getBoundingClientRect();
    const card=rect("login-card"),field=rect("login-email-address"),emailButton=rect("email-auth-send-code"),googleButton=rect("google-sign-in"),unit=document.querySelector(".login-brand-unit").getBoundingClientRect(),logo=document.querySelector(".login-artwork").getBoundingClientRect(),footerUnit=document.querySelector(".login-footer > span").getBoundingClientRect();
    return {hero:hero.toJSON(),panel:panel.toJSON(),card:card.toJSON(),field:field.toJSON(),emailButton:emailButton.toJSON(),googleButton:googleButton.toJSON(),unit:unit.toJSON(),logo:logo.toJSON(),footerUnit:footerUnit.toJSON(),email:field.top,google:googleButton.top,create:rect("email-auth-create-choice").top,mobile:rect("login-mobile-app").top,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,footer:document.querySelector(".login-footer").getBoundingClientRect().bottom,header:getComputedStyle(document.querySelector(".site-header")).display};
   });
   assert.ok(layout.email<layout.google&&layout.google<layout.create&&layout.create<layout.mobile,"Sign-in controls and mobile entry are in order");
   assert.ok(layout.scrollWidth<=width+1,"No horizontal scrolling at "+width);
   assert.equal(layout.header,"none");
   const center=r=>r.left+r.width/2;
   assert.ok(layout.hero.bottom<=layout.panel.top+1&&layout.logo.bottom<=layout.email,"Logo above the login form at every width");
   assert.ok(Math.abs(center(layout.logo)-center(layout.field))<=1,"Logo centered with the sign-in form");
   assert.ok(layout.hero.height<=Math.min(180,height*.30),"Compact logo, not a scenic hero");
   if(width>800){
    assert.ok(layout.footerUnit.width>0&&layout.unit.width===0,"Desktop unit identity retained in the footer");
    assert.ok(layout.footer<=height+1,width+"x"+height+" footer fits: "+JSON.stringify(layout));
    assert.ok(layout.scrollHeight<=height+1,width+"x"+height+" no vertical scrolling: "+layout.scrollHeight);
    assert.ok(layout.card.width>=400&&layout.card.width<=510.5,"Desktop single-column card has a compact maximum width");
    assert.ok(layout.card.top>=11&&layout.card.bottom<=height-11&&layout.card.left>=16&&layout.card.right<=width-16,"Visible cream margins on all four sides");
    assert.ok(Math.abs(layout.card.left-(width-layout.card.right))<=1,"Balanced horizontal margins");
    assert.ok(layout.field.width<=420.5&&layout.emailButton.width<=350.5&&layout.googleButton.width<=350.5,"Shorter email and buttons");
    assert.ok(Math.abs(layout.emailButton.width-layout.googleButton.width)<=1&&Math.abs(layout.emailButton.left-layout.googleButton.left)<=1,"Equal, aligned buttons");
    assert.ok(Math.abs(center(layout.emailButton)-center(layout.field))<=1,"Buttons centered beneath email");
    assert.ok(layout.emailButton.height>=48&&layout.googleButton.height>=48,"Existing accessible button height retained");
   }else{
    assert.ok(layout.unit.top>layout.hero.top&&layout.unit.bottom<=layout.hero.bottom&&layout.footerUnit.width===0,"Mobile unit label stays visible below the logo without duplication");
    assert.ok(layout.hero.height<=Math.min(160,height*.27),"Mobile logo replaces the large scenic hero");
    assert.ok(layout.footer<=height+1,width+"x"+height+" mobile help fits: "+JSON.stringify(layout));
    assert.ok(layout.scrollHeight<=height+1,width+"x"+height+" mobile sign-in fits without scrolling: "+layout.scrollHeight);
    assert.ok(layout.emailButton.height>=44&&layout.googleButton.height>=44,"Mobile primary controls remain touch friendly");
   }
   if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,"signin-"+width+"x"+height+".png"),fullPage:true,animations:"disabled"});
  }
  // Mobile browser install mode includes the persistent-session choice and install guidance.
  await page.evaluate(()=>{
   document.documentElement.dataset.mobilePreview="true";
   document.getElementById("mobile-stay-signed-in-choice").hidden=false;
   document.getElementById("mobile-install-panel").hidden=false;
  });
  for(const [width,height] of [[320,640],[360,640],[390,844],[430,932]]){
   await page.setViewportSize({width,height});
   const bounds=await page.evaluate(()=>{
    const bottom=id=>document.getElementById(id).getBoundingClientRect().bottom;
    return {scroll:document.documentElement.scrollHeight,wide:document.documentElement.scrollWidth,
     stay:bottom("mobile-stay-signed-in-note"),install:bottom("mobile-install-button"),
     help:document.querySelector(".login-help summary").getBoundingClientRect().bottom};
   });
   assert.ok(bounds.scroll<=height+1&&bounds.wide<=width+1,width+"x"+height+" mobile app login fits: "+JSON.stringify(bounds));
   assert.ok(bounds.stay>0&&bounds.install<=height+1&&bounds.help<=height+1,"Session safety note, install and help remain visible");
  }
  await page.evaluate(()=>{
   delete document.documentElement.dataset.mobilePreview;
   document.getElementById("mobile-stay-signed-in-choice").hidden=true;
   document.getElementById("mobile-install-panel").hidden=true;
  });
  await page.setViewportSize({width:1590,height:740});
  await page.locator(".login-mobile-qr summary").click();
  await page.locator(".login-mobile-qr img").waitFor({state:"visible"});
  await page.locator(".login-mobile-qr summary").click();
  await page.locator(".login-help summary").click();
  await page.locator(".login-beta-notice").waitFor({state:"visible"});
  await page.locator(".login-help summary").click();
  await page.setViewportSize({width:320,height:640});
  await page.locator("#login-email-address").fill("member@example.com");
  await page.locator("#email-auth-send-code").click();
  await page.locator("#email-auth-code").waitFor({state:"visible"});
  assert.equal(await page.evaluate(()=>window.loginCalls[0].options.shouldCreateUser),false,"Existing sign-in cannot create an account");
  await page.locator("#email-auth-code").fill("123456");
  await page.locator("#email-auth-submit").click();
  assert.ok(await page.evaluate(()=>window.loginCalls.some(x=>x.method==="signed-in")));
  await page.evaluate(()=>window.loginTest.resetLogin());
  await page.locator("#email-auth-create-choice").click();
  await page.locator("#email-auth-name").fill("Test Member");
  await page.locator("#email-auth-address").fill("new@example.com");
  await page.locator("#email-auth-submit").click();
  await page.locator("#email-auth-code").waitFor({state:"visible"});
  assert.equal(await page.evaluate(()=>window.loginCalls.filter(x=>x.method==="otp").at(-1).options.shouldCreateUser),true,"Registration remains explicit");
  await page.locator("#email-auth-cancel-code").click();
  await page.locator("#email-auth-password-choice").click();
  await page.locator("#email-auth-password").waitFor({state:"visible"});
  await page.locator("#email-auth-address").fill("member@example.com");
  await page.locator("#email-auth-password").fill("test-only-password");
  await page.locator("#email-auth-submit").click();
  assert.ok(await page.evaluate(()=>window.loginCalls.some(x=>x.method==="password")));
  await page.evaluate(()=>{window.loginTest.resetLogin();document.documentElement.dataset.basecampAppearance="dark";});
  assert.ok(await page.locator("#title").evaluate(el=>getComputedStyle(el).color!=="rgb(9, 43, 27)"),"Dark sign-in text changes with appearance");
  await page.evaluate(()=>{delete document.documentElement.dataset.basecampAppearance;document.getElementById("login-card").hidden=true;document.getElementById("signed-out").hidden=true;document.getElementById("workspace").hidden=false;});
  await page.setViewportSize({width:1440,height:850});
  console.log("Sign-in layout, mock email-code and password sign-in, account creation, and dark appearance verified.");
  const desktop=await page.locator(".basecamp-logo-wrap").evaluate(el=>getComputedStyle(el).display);
  assert.notEqual(desktop,"none","The signed-in desktop wrapper is visible");
  await page.evaluate(()=>{
   document.documentElement.dataset.mobilePreview="true";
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
  // Exercise the real messaging module with a fake context, without production traffic.
  await page.setViewportSize({width:390,height:844});
  await page.addScriptTag({content:fs.readFileSync(path.join("docs",activeAsset("scoutmaster-messages","js")),"utf8")});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id);
   window.mockScoutmaster=false;
   window.messageTest=window.createBasecampScoutmasterMessages({
    client:{rpc:async()=>({data:{recipients:[],can_send:!window.mockScoutmaster,is_scoutmaster:window.mockScoutmaster,unread:2},error:null})},
    el,icon:()=>document.createElement("span"),closeAccount:()=>{el("account-menu").hidden=true;},
    getUnit:()=>"test-unit",getActor:()=>"test-member",getGeneration:()=>1
   });
   window.messageTest.start();
   el("account-menu").hidden=false;
  });
  const send=page.locator("#scoutmaster-message-menu-send"),read=page.locator("#scoutmaster-message-menu-read");
  await send.waitFor({state:"visible"});
  await read.waitFor({state:"visible"});
  assert.equal(await send.textContent(),"Send Scoutmaster a Msg");
  assert.match(await read.textContent(),/Read Messages/);
  await page.evaluate(()=>{document.getElementById("account-menu").hidden=true;});
  await page.locator("#mobile-troop-menu-toggle").click();
  assert.equal(await page.locator("#mobile-troop-menu").getByRole("button",{name:"Send Scoutmaster a Msg",exact:true}).count(),0);
  assert.equal(await page.locator("#mobile-troop-menu").getByRole("button",{name:/Read Messages/}).count(),0);
  await page.locator("#mobile-troop-menu").getByRole("button",{name:"Close troop menu"}).click();
  await page.evaluate(async()=>{
   document.getElementById("account-menu").hidden=false;
   window.mockScoutmaster=true;
   await window.messageTest.refreshCount();
  });
  await send.waitFor({state:"hidden"});
  await read.waitFor({state:"visible"});
  await page.evaluate(()=>{window.messageTest.reset();document.getElementById("account-menu").hidden=true;});
  console.log("Scout messaging shortcuts stay together in the mobile cogwheel; Scoutmaster self-send stays hidden.");
  await noBand();
  // Opening the desktop app starts a new document with no mobile observers.
  await page.goto("about:blank");
  await page.setViewportSize({width:1440,height:850});
  await page.setContent(fixture);
  for(const content of styles)await page.addStyleTag({content});
  await page.evaluate(()=>{document.getElementById("login-card").hidden=true;document.getElementById("workspace").hidden=false;});
  assert.equal(await page.locator(".basecamp-logo-wrap").evaluate(el=>getComputedStyle(el).display),desktop);
  assert.equal(await page.locator("#mobile-troop-menu-toggle").count(),0);
  console.log("Mobile header alignment and retired BAND controls verified at six mobile widths and desktop.");
  const loadingArt=page.locator("#access-loading .access-loading-artwork");
  assert.equal(await loadingArt.getAttribute("src"),"./campfire-loading-art-v1.webp");
  await embedArt(loadingArt,"campfire-loading-art-v1.webp");
  await page.locator("#access-loading").evaluate(el=>{
   el.hidden=false;el.dataset.stage="60";el.querySelector("[role=progressbar]").setAttribute("aria-valuenow","60");
  });
  for(const [width,height] of [[320,640],[390,850],[740,360],[1440,900]]){
   await page.setViewportSize({width,height});
   const layout=await page.locator("#access-loading").evaluate(el=>{
    const art=el.querySelector(".access-loading-artwork"),r=art.getBoundingClientRect(),frame=getComputedStyle(art.parentElement);
    const unit=el.querySelector("#access-loading-unit"),bar=el.querySelector("[role=progressbar]"),fill=bar.firstElementChild;
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,loaded:art.naturalWidth>0,progress:getComputedStyle(el).getPropertyValue("--loaded").trim(),color:getComputedStyle(fill).backgroundColor,unit:unit.dataset.unitBrandText,unitText:unit.textContent,frameWidth:parseFloat(frame.borderLeftWidth),frameColor:frame.borderLeftColor,unitBottom:unit.getBoundingClientRect().bottom,barTop:bar.getBoundingClientRect().top,caption:el.querySelector(".access-loading-caption")?.textContent};
   });
   assert.ok(layout.loaded&&layout.left>=0&&layout.right<=width&&layout.top>=0&&layout.bottom<=height,width+"x"+height+" loading artwork fits");
   assert.ok(layout.unitBottom<layout.top+.19*(layout.bottom-layout.top),"Unit number clears the wordmark");
   assert.ok(layout.barTop>layout.top+.44*(layout.bottom-layout.top),"Progress bar clears the tagline");
   assert.equal(layout.progress,"60%");assert.equal(layout.color,"rgb(21, 87, 44)");
   assert.equal(layout.unit,"{unit}");assert.equal(layout.unitText,"Troop 120");assert.equal(layout.caption,undefined);
   assert.ok(layout.left>layout.frameWidth&&layout.right<width-layout.frameWidth,"Frame is inset from the viewport");
   assert.ok(layout.frameWidth>=12&&layout.frameColor==="rgb(255, 248, 234)","A thick cream border frames the artwork");
   if(width>=1000)assert.ok(layout.right-layout.left<=850,"Artwork is capped on wide screens");
   if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,"loading-"+width+"x"+height+".png"),animations:"disabled"});
  }
  console.log("C.A.M.P.fire loading artwork, full unit label and progress verified at four viewport sizes.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
