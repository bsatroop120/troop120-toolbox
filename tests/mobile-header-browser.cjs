"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const {chromium}=require("playwright");
const {linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const styles=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const screenshotDir=process.env.SIGNIN_SCREENSHOT_DIR;
const landscape="data:image/jpeg;base64,"+fs.readFileSync("docs/signin-landscape-v1.jpg").toString("base64");
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
const header=html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0];
assert.ok(header,"Expected the real header markup");
const shell=fs.readFileSync(path.join("docs",activeAsset("mobile-shell","js")),"utf8");
const nextEventWindow={BasecampRSVPRules:{key:event=>event.key}};
vm.runInNewContext(fs.readFileSync("docs/next-outing-v6.js","utf8"),{window:nextEventWindow,document:{addEventListener(){}}});
const nextEventRules=nextEventWindow.basecampNextOutingRules;
const nextEventNow=Date.parse("2027-01-01T00:00:00Z");
const headerEvent=(key,title,day,extra={})=>({key,title,starts_at:"2027-01-"+String(day).padStart(2,"0")+"T12:00:00Z",ends_at:"2027-01-"+String(day).padStart(2,"0")+"T13:00:00Z",...extra});
assert.equal(nextEventRules.selectOuting([headerEvent("meeting","Troop Meeting",2),headerEvent("first-aid","First Aid with Prisma EMS",3)],nextEventNow,{},event=>event.key)?.key,"first-aid");
for(const title of ["Troop Meeting","PLC Meeting","Parent Meeting","Committee Meeting","PLC & Parent Meeting"])assert.equal(nextEventRules.defaultVisible(headerEvent("meeting",title,2)),false,title+" defaults off");
assert.equal(nextEventRules.selectOuting([headerEvent("meeting","Troop Meeting",2)],nextEventNow,{meeting:true},event=>event.key)?.key,"meeting","Saved event choice overrides meeting default");
assert.equal(nextEventRules.selectOuting([headerEvent("canceled","Canceled hike",2),headerEvent("upcoming","Service Project",3)],nextEventNow,{},event=>event.key)?.key,"upcoming","Canceled events are excluded");
assert.equal(nextEventRules.defaultVisible(headerEvent("routine","Any title",2,{event_type:"meeting"})),false,"Canonical Troop Meeting event type defaults off");
assert.equal(nextEventRules.selectOuting([headerEvent("ongoing","Campout",-1,{ends_at:"2027-01-02T13:00:00Z"}),headerEvent("upcoming","Hike",3)],nextEventNow,{},event=>event.key)?.key,"upcoming","Events whose start is in the past are excluded");

const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.BASECAMP_CHROMIUM_EXECUTABLE?{executablePath:process.env.BASECAMP_CHROMIUM_EXECUTABLE}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:850}});
  await page.setContent(fixture);
  for(const content of styles)await page.addStyleTag({content:content.replaceAll("./signin-landscape-v1.jpg",landscape)});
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
  for(const [width,height] of [[1920,1080],[1590,740],[1366,768],[1440,900],[1024,768],[390,844],[320,640]]){
   await page.setViewportSize({width,height});
   const layout=await page.evaluate(()=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    const hero=document.querySelector(".login-hero").getBoundingClientRect(),panel=document.querySelector(".login-panel").getBoundingClientRect();
    const card=rect("login-card"),field=document.getElementById("email-auth-address").parentElement.getBoundingClientRect(),emailButton=rect("email-auth-submit"),googleButton=rect("google-sign-in"),brand=document.querySelector(".login-brand").getBoundingClientRect();
    return {hero:hero.toJSON(),panel:panel.toJSON(),card:card.toJSON(),field:field.toJSON(),emailButton:emailButton.toJSON(),googleButton:googleButton.toJSON(),brand:brand.toJSON(),email:field.top,google:googleButton.top,methods:rect("email-auth-methods").top,title:getComputedStyle(document.getElementById("title")).textAlign,create:rect("email-auth-create-choice").top,mobile:rect("login-mobile-app").top,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,footer:document.querySelector(".login-footer").getBoundingClientRect().bottom,header:getComputedStyle(document.querySelector(".site-header")).display};
   });
   assert.ok(layout.google<layout.methods&&layout.methods<layout.email&&layout.email<layout.create&&layout.create<layout.mobile,"Google, email method selector, email form, account creation, and mobile entry are in approved order");
   assert.equal(layout.title,"center");
   assert.ok(layout.googleButton.width<layout.emailButton.width,"Google button is slightly narrower than the email action: "+JSON.stringify(layout));
   assert.ok(layout.googleButton.height>=44&&layout.emailButton.height>=44,"Both actions remain touch accessible");
   assert.ok(layout.scrollWidth<=width+1,"No horizontal scrolling at "+width);
   assert.equal(layout.header,"none");
   if(width>800){
    assert.ok(Math.abs(layout.hero.right-layout.panel.left)<=1,"Desktop split panels");
    assert.ok(layout.footer<=height+1,width+"x"+height+" footer fits: "+JSON.stringify(layout));
    assert.ok(layout.scrollHeight<=height+1,width+"x"+height+" no vertical scrolling: "+layout.scrollHeight);
    assert.ok(layout.card.width/width>=.88&&layout.card.width/width<=.90,"Desktop card is inset to 88–90% width");
    assert.ok(layout.card.top>=16&&layout.card.bottom<=height-16&&layout.card.left>=16&&layout.card.right<=width-16,"Visible cream margins on all four sides");
    assert.ok(Math.abs(layout.card.left-(width-layout.card.right))<=1,"Balanced horizontal margins");
    assert.ok(layout.field.width<=420.5&&layout.emailButton.width<=350.5&&layout.googleButton.width<=350.5,"Shorter email and buttons");
    assert.ok(layout.googleButton.width>=layout.emailButton.width*.75&&layout.googleButton.width<=layout.emailButton.width-8,"Google is modestly smaller than the email action");
    const center=r=>r.left+r.width/2;
    assert.ok(Math.abs(center(layout.emailButton)-center(layout.field))<=1&&Math.abs(center(layout.googleButton)-center(layout.emailButton))<=1,"Email field and both actions share a centerline");
    assert.ok(layout.emailButton.height>=48&&layout.googleButton.height>=44,"Email and Google controls retain accessible button heights");
    assert.ok(Math.abs((layout.hero.top+layout.hero.bottom)-(layout.brand.top+layout.brand.bottom))<=3,"Hero branding vertically centered");
   }else assert.ok(layout.hero.bottom<=layout.panel.top+1,"Responsive stacked panels");
   if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,"signin-"+width+"x"+height+".png"),fullPage:true,animations:"disabled"});
  }
  await page.setViewportSize({width:1590,height:740});
  await page.locator(".login-mobile-qr summary").click();
  await page.locator(".login-mobile-qr img").waitFor({state:"visible"});
  await page.locator(".login-mobile-qr summary").click();
  await page.locator(".login-help summary").click();
  await page.locator(".login-beta-notice").waitFor({state:"visible"});
  await page.locator(".login-help summary").click();
  await page.setViewportSize({width:320,height:640});
  assert.equal(await page.locator("#email-auth-password-choice").getAttribute("aria-pressed"),"true");
  await page.locator("#email-auth-code-choice").click();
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
  await page.evaluate(()=>{delete document.documentElement.dataset.basecampAppearance;document.getElementById("login-card").hidden=true;document.getElementById("signed-out").hidden=true;});
  await page.setViewportSize({width:1440,height:850});
  console.log("Sign-in layout, mock email-code and password sign-in, account creation, and dark appearance verified.");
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
  // Exercise the actual configured layout and mobile mirror together, without production access.
  await page.addScriptTag({content:fs.readFileSync(path.join("docs",activeAsset("administration-layout","js")),"utf8")});
  await page.evaluate(async()=>{
   const el=id=>document.getElementById(id);
   const fixture={revision:1,items:[{id:"00000000-0000-4000-8000-000000000201",label:"Fixture Desk",icon:"book",sections:[
     {id:"00000000-0000-4000-8000-000000000202",label:"Fixture section",display:"both",buttons:[
       {id:"00000000-0000-4000-8000-000000000203",label:"Fixture checklist",display:"nav",icon:"list",kind:"checklist",target:"00000000-0000-4000-8000-000000000204"},
       {id:"00000000-0000-4000-8000-000000000205",label:"Page only fixture",display:"page",icon:"list",kind:"checklist",target:"00000000-0000-4000-8000-000000000206"}]}]}]};
   window.mobileLayoutFixture=fixture;window.mobileLayoutAdmin=false;window.mobileLayoutTools={};
   window.mobileLayoutTest=window.createBasecampAdministrationLayout({client:{rpc:async()=>({data:window.mobileLayoutFixture})},getUnit:()=>"fixture-unit",getAdminUnit:()=>window.mobileLayoutAdmin?"fixture-unit":null,getGeneration:()=>1,getActor:()=>"fixture-user",tools:window.mobileLayoutTools,icon:()=>document.createElement("span"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:id=>{window.openedFixture=id;}});
   await window.mobileLayoutTest.load();
  });
  await page.setViewportSize({width:390,height:844});
  await page.locator("#mobile-troop-menu-toggle").click();
  const nestedMenu=page.locator("#mobile-troop-menu");
  assert.equal(await nestedMenu.getByRole("button",{name:"Fixture Desk",exact:true}).count(),1,"Custom parent not duplicated in mobile menu");
  const fixtureParent=nestedMenu.getByRole("button",{name:"Fixture Desk sections",exact:true});
  await fixtureParent.click();
  const fixtureSection=nestedMenu.getByRole("button",{name:"Fixture section",exact:true});
  await fixtureSection.click();
  assert.equal(await nestedMenu.getByRole("button",{name:"Page only fixture",exact:true}).count(),0);
  await nestedMenu.getByRole("button",{name:"Fixture checklist",exact:true}).click();
  assert.equal(await page.evaluate(()=>window.openedFixture),"00000000-0000-4000-8000-000000000204");
  assert.equal(await nestedMenu.isVisible(),false);
  await page.evaluate(()=>window.mobileLayoutTest.reset());
  // Regression: the second sign-in layout read (after administrator access
  // resolves) must not blank an already open managed PLC or Troop Desk page.
  const reloadRegression=await page.evaluate(async()=>{
   const el=id=>document.getElementById(id);
   const button=(key,label)=>({id:"fixture-"+key,label,kind:"tool",native:key,target:key,icon:"file",display:"page"});
   const item=(anchor,label,sections)=>({id:"fixture-"+anchor,anchor,label,icon:"list",roles:["everyone"],hidden:false,sections:sections.map(([builtin,title,buttons])=>({id:"fixture-"+anchor+"-"+builtin,builtin,label:title,display:"both",hidden:false,buttons}))});
   const layout={revision:1,managedNative:["plc-minutes","reports","attendance","historian","trip-planner","trip-archive"],items:[
    item("leadership","PLC & Leadership",[
     ["plc","Patrol Leaders’ Council",[button("plc-minutes","PLC Minutes"),button("reports","Reports")]],
     ["operations","Troop Operations",[button("attendance","Attendance"),button("historian","Historian")]],
     ["planning","Program Planning",[button("trip-planner","Trip Planner")]]]),
    item("desk","Troop Desk",[["information","Troop Information",[button("trip-archive","Troop History")]]])
   ]};
   const tools=Object.fromEntries(layout.managedNative.map(key=>[key,{label:key,allowed:()=>true,open:()=>true}]));
   window.mobileLayoutFixture=layout;Object.assign(window.mobileLayoutTools,tools);
   const manager=window.mobileLayoutTest;
   const labels=(id,anchor)=>Array.from(el(id).querySelectorAll('[data-administration-extension="'+anchor+'"]'),card=>card.textContent);
   el("dashboard-panel").hidden=true;el("leadership-reports-panel").hidden=false;el("leadership-center").hidden=false;
   await manager.load();manager.renderExtension("leadership-reports-panel","home");
   const before=labels("leadership-center","leadership");
   window.mobileLayoutAdmin=true;
   await manager.load();const after=labels("leadership-center","leadership");
   manager.closeMember();el("leadership-reports-panel").hidden=true;el("resource-center-panel").hidden=false;
   manager.renderExtension("resource-center-panel",null);
   const deskBefore=labels("resource-center-panel","desk");await manager.load();const deskAfter=labels("resource-center-panel","desk");
   window.mobileLayoutAdmin=false;manager.reset();el("resource-center-panel").hidden=true;el("dashboard-panel").hidden=false;
   return {before,after,deskBefore,deskAfter};
  });
  const expectedLeadership=["PLC Minutes","Reports","Attendance","Historian","Trip Planner"];
  assert.deepEqual(reloadRegression.before,expectedLeadership);
  assert.deepEqual(reloadRegression.after,expectedLeadership,"Admin navigation reload must preserve all managed leadership cards");
  assert.deepEqual(reloadRegression.deskBefore,["Troop History"]);
  assert.deepEqual(reloadRegression.deskAfter,["Troop History"],"Admin navigation reload must preserve managed Troop Desk cards");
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
  // Use the shipped library and viewer with isolated fictional member roles.
  for(const asset of ["markdown-it-14.3.4.min.js","structured-document-viewer-v1.js","document-fullscreen-v1.js"]){
   await page.addScriptTag({content:fs.readFileSync(path.join("docs",asset),"utf8")});
  }
  await page.evaluate(markdown=>{
   window.learningOriginalFetch=window.fetch;
   window.fetch=(url,...args)=>String(url).startsWith("./learning-center-v1.md?")?Promise.resolve(new Response(markdown)):window.learningOriginalFetch(url,...args);
  },fs.readFileSync("docs/learning-center-v1.md","utf8"));
  await page.addScriptTag({content:fs.readFileSync(path.join("docs",activeAsset("learning-center","js")),"utf8")});
  await page.evaluate(()=>{
   const el=id=>document.getElementById(id);
   const scope={actor:"qa-scout",unit:"qa-unit",generation:1,memberType:"youth",roles:["scout"],features:{}};
   window.learningMenuScope=scope;
   const nav=el("account-navigation");
   const add=(id,label,panel)=>{const b=document.createElement("button");b.id=id;b.textContent=label;if(panel)b.dataset.panel=panel;nav.append(b);};
   add("qa-profile","My Profile","profile-panel");
   add("account-whats-new","What's New");
   add("qa-settings","My Settings","my-settings-panel");
   window.learningMenuTest=window.createBasecampLearningCenter({el,icon:()=>document.createElement("span"),closeAccount:()=>{el("account-menu").hidden=true;},getScope:()=>({...scope,resolve:async()=>({...scope})})});
   window.learningMenuTest.addMenu();
   el("account-menu").hidden=false;
  });
  const learning=page.locator("#account-learning-center");
  for(const width of [320,390,430,768]){
   await page.setViewportSize({width,height:850});
   await learning.waitFor({state:"visible"});
   assert.equal(await learning.evaluate(b=>b.previousElementSibling.id),"account-whats-new");
   assert.equal(await learning.evaluate(b=>b.nextElementSibling.dataset.panel),"my-settings-panel");
  }
  await page.setViewportSize({width:390,height:844});
  await learning.click();
  await page.locator("#learning-center-dialog").waitFor({state:"visible"});
  const learningDialog=page.locator("#learning-center-dialog");
  await learningDialog.getByRole("heading",{name:"User Guides",exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await learningDialog.locator(".lc-section h3").allTextContents(),["Getting Started","User Guides","Help & Support"]);
  assert.equal(await learningDialog.locator(".lc-card,.lc-paths").count(),0);
  const guideSearch=learningDialog.locator(".lc-search");
  await guideSearch.fill("duty roster");
  await learningDialog.getByRole("button",{name:"Patrols",exact:true}).click();
  assert.ok(await learningDialog.locator(".structured-document-toc-link").count()>=2);
  await learningDialog.locator(".structured-document-search input").fill("Shopping List");
  assert.equal(await learningDialog.locator(".structured-document-section").count(),1);
  const expandGuide=learningDialog.locator(".document-fullscreen-button");
  await expandGuide.click();
  await learningDialog.locator(".lc-reader.document-fullscreen").waitFor({state:"visible"});
  await expandGuide.click();
  await learningDialog.locator(".resource-back-button").click();
  assert.equal(await guideSearch.inputValue(),"duty roster");
  await page.locator("#learning-center-close").click();
  await learningDialog.waitFor({state:"hidden"});
  await page.waitForFunction(()=>!document.getElementById("learning-center-body").hasChildNodes());
  await page.evaluate(()=>{
   Object.assign(window.learningMenuScope,{actor:"qa-admin",generation:2,memberType:"adult",roles:["admin","parent","leader"],features:{"admin:members":true}});
   const key="basecamp:learning:v1:qa-unit:qa-admin";
   const data=new Map([[key,JSON.stringify({"scout:events":2})]]);
   window.learningPreviewWrites=[];
   window.learningPreviewStorage=Object.getOwnPropertyDescriptor(window,"localStorage");
   Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:k=>data.get(k)||null,setItem:(k,v)=>{window.learningPreviewWrites.push([k,v]);data.set(k,v);}}});
   document.getElementById("account-menu").hidden=false;
  });
  await learning.click();
  await learningDialog.getByRole("heading",{name:"Administration",exact:true}).waitFor({state:"visible"});
  assert.deepEqual(await learningDialog.locator('[data-group="Administration"] .lc-link > span:last-child').allTextContents(),["Unit & Members"]);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:850});
   await guideSearch.fill("RSVP");
   await learningDialog.getByRole("button",{name:"Upcoming Events",exact:true}).click();
   await learningDialog.locator(".lc-reader h2").waitFor({state:"visible"});
   assert.equal(await learningDialog.locator(".lc-reader h2").textContent(),"Upcoming Events");
   await learningDialog.locator(".resource-back-button").click();
   await guideSearch.fill("");
  }
  assert.deepEqual(await page.evaluate(()=>window.learningPreviewWrites),[]);
  await page.locator("#learning-center-close").click();
  await learningDialog.waitFor({state:"hidden"});
  await page.evaluate(()=>{
   if(window.learningPreviewStorage)Object.defineProperty(window,"localStorage",window.learningPreviewStorage);
   else delete window.localStorage;
   delete window.learningPreviewStorage;delete window.learningPreviewWrites;delete window.learningMenuScope;
   window.fetch=window.learningOriginalFetch;delete window.learningOriginalFetch;
  });
  await page.setViewportSize({width:390,height:844});
  await page.locator("#mobile-troop-menu-toggle").click();
  assert.equal(await page.locator("#mobile-troop-menu").getByRole("button",{name:"Learning Center",exact:true}).count(),0);
  await page.locator("#mobile-troop-menu").getByRole("button",{name:"Close troop menu"}).click();
  await page.evaluate(()=>{window.learningMenuTest.reset();for(const id of ["qa-profile","account-whats-new","qa-settings"])document.getElementById(id)?.remove();});
  console.log("Learning Center stays in the mobile profile menu, opens the real dialog, and is not duplicated in troop tools.");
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
  // Desktop entry opens a new document without the mobile shell's active observers.
  await page.goto("about:blank");
  await page.setViewportSize({width:1440,height:850});
  await page.setContent(fixture);
  for(const content of styles)await page.addStyleTag({content:content.replaceAll("./signin-landscape-v1.jpg",landscape)});
  await page.evaluate(()=>{document.getElementById("login-card").hidden=true;document.getElementById("workspace").hidden=false;});
  assert.equal(await page.locator(".basecamp-logo-wrap").evaluate(el=>getComputedStyle(el).display),desktop);
  assert.equal(await page.locator("#mobile-troop-menu-toggle").count(),0);
  console.log("Mobile header alignment and retired BAND controls verified at six mobile widths and desktop.");
  // Both onboarding heroes use their full width after removing the old emblem.
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:850});
   for(const panel of ["welcome-panel","first-campout-panel"]){
    const layout=await page.evaluate(panel=>{
     const el=document.getElementById(panel),hero=el.querySelector(".welcome-hero");
     const clone=hero.cloneNode(true),holder=document.createElement("div");
     holder.id=panel;holder.style.cssText="position:fixed;left:12px;right:12px;top:0;width:auto;max-width:none;margin:0;z-index:9999";
     const oldId=el.id;el.id=oldId+"-fixture";
     holder.append(clone);document.body.append(holder);
     try{
      const c=clone.querySelector(".welcome-hero-copy"),r=clone.getBoundingClientRect(),cr=c.getBoundingClientRect(),style=getComputedStyle(clone);
      return {emblems:clone.querySelectorAll("img").length,copyWidth:cr.width,innerWidth:r.width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-parseFloat(style.borderLeftWidth)-parseFloat(style.borderRightWidth),display:style.display,scrollWidth:clone.scrollWidth,clientWidth:clone.clientWidth};
     }finally{holder.remove();el.id=oldId;}
    },panel);
    assert.equal(layout.emblems,0,panel+" no old emblem");
    assert.equal(layout.display,"block");
    assert.ok(Math.abs(layout.copyWidth-layout.innerWidth)<=1,panel+" uses the full available content width at "+width);
    assert.ok(layout.scrollWidth<=layout.clientWidth+1,panel+" no horizontal overflow at "+width);
   }
  }

  const loadingLogo=page.locator("#access-loading .access-loading-logo");
  assert.equal(await loadingLogo.getAttribute("src"),"./base-camp-simple.png","Original loading logo");
  assert.equal(await page.locator(".basecamp-banner-logo").getAttribute("src"),"./basecamp-header-logo-v1.webp","Optimized original header logo");
  assert.equal(await loadingLogo.getAttribute("alt"),"BASE C.A.M.P.");
  assert.equal(await page.locator(".basecamp-banner-logo").getAttribute("alt"),"BASE C.A.M.P.");
  assert.equal(await page.locator("#access-loading .unit-brand-logo,#access-loading .access-loading-brand").count(),0,"No old emblem or duplicate title");
  const logoData="data:image/png;base64,"+fs.readFileSync("docs/base-camp-simple.png").toString("base64");
  await loadingLogo.evaluate(async (img,src)=>{img.src=src;await img.decode();},logoData);
  await page.locator("#access-loading").evaluate(el=>{el.hidden=false;el.dataset.stage="60";el.querySelector("[role=progressbar]").setAttribute("aria-valuenow","60");});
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
  const nextEventPage=await browser.newPage({viewport:{width:1440,height:900}});
  try{
   await nextEventPage.setContent(`<!doctype html><html><body><header class="site-header"><div class="header-inner"><div class="basecamp-logo-wrap"><button class="unit-brand"><img class="basecamp-banner-logo" alt="BASE C.A.M.P."></button></div><section id="next-outing-banner" class="next-outing-banner" aria-label="Next event"><div class="next-outing-main"><span class="next-outing-symbol">◉</span><div class="next-outing-copy"><span class="next-outing-label">Next Event</span><strong><a id="next-outing-title">First Aid with Prisma EMS</a></strong></div></div><div id="next-outing-actions" class="next-outing-actions"><span id="next-outing-countdown">In 2 days</span></div></section><div id="account-control"><button>Account</button></div></div></header><section id="event-details-panel"><div class="event-detail-topbar"><button id="event-detail-back" class="secondary">Back to Upcoming Events</button><label id="next-event-field" class="next-event-field" hidden><input id="event-show-next-event" type="checkbox" checked><span>Show in Next Event</span></label><button id="event-info-edit">Edit</button></div></section></body></html>`);
   for(const content of styles)await nextEventPage.addStyleTag({content});
   await nextEventPage.evaluate(()=>{
    const field=document.getElementById("next-event-field"),edit=document.getElementById("event-info-edit"),group=document.createElement("div");group.className="event-detail-edit-actions";edit.before(group);group.append(field,edit);
    const save=document.createElement("button");save.id="event-info-save";save.textContent="Save Changes";group.append(save);
    const cancel=document.createElement("button");cancel.id="event-info-cancel";cancel.className="secondary";cancel.textContent="Cancel";group.append(cancel);
    const layout=document.createElement("div");layout.id="event-layout";
    const content=document.createElement("div");content.className="event-content";content.innerHTML="<h3>Event Information</h3>";
    const chat=document.createElement("aside");chat.id="event-chat-flyout";chat.className="event-chat-flyout";chat.textContent="Event Chat";
    layout.append(content,chat);document.getElementById("event-details-panel").append(layout);
   });
   for(const [width,height] of [[1600,900],[1366,768],[1024,768],[390,844],[320,640]]){
    await nextEventPage.setViewportSize({width,height});
    const layout=await nextEventPage.evaluate(()=>{
     const field=document.getElementById("next-event-field"),checkbox=document.getElementById("event-show-next-event"),edit=document.getElementById("event-info-edit"),save=document.getElementById("event-info-save"),cancel=document.getElementById("event-info-cancel");
     const box=id=>document.getElementById(id).getBoundingClientRect().toJSON(),banner=document.getElementById("next-outing-banner");
     field.hidden=true;edit.hidden=false;save.hidden=true;cancel.hidden=true;
     const normal={edit:!edit.hidden,save:save.hidden,cancel:cancel.hidden,scrollWidth:document.documentElement.scrollWidth};
     field.hidden=false;edit.hidden=true;save.hidden=false;cancel.hidden=false;
     const editing={field:box("next-event-field"),chat:box("event-chat-flyout"),content:document.querySelector(".event-content").getBoundingClientRect().toJSON(),sticky:getComputedStyle(document.getElementById("event-chat-flyout")).position==="sticky",save:box("event-info-save"),cancel:box("event-info-cancel"),order:Array.from(field.parentElement.children).filter(el=>!el.hidden).map(el=>el.id||el.className),scrollWidth:document.documentElement.scrollWidth,offset:getComputedStyle(banner).marginInlineStart,label:document.querySelector(".next-outing-label").textContent};
     return {normal,editing,checkboxWidth:checkbox.getBoundingClientRect().width};
    });
    assert.equal(layout.editing.label,"Next Event");
    assert.ok(layout.normal.edit&&layout.normal.save&&layout.normal.cancel,width+" shows Edit and hides save actions in normal mode: "+JSON.stringify(layout.normal));
    assert.ok(layout.normal.scrollWidth<=width+1,width+" normal mode has no horizontal overflow");
    assert.ok(layout.editing.scrollWidth<=width+1,width+" edit mode has no horizontal overflow");
    assert.ok(layout.checkboxWidth>0,width+" keeps the checkbox visible");
    const {field,save,cancel,chat,content,sticky,order}=layout.editing;
    assert.deepEqual(order,["next-event-field","event-info-save","event-info-cancel"],width+" keeps the checkbox, Save and Cancel in order without a chat launcher");
    const before=(first,second)=>first.bottom<=second.top+1||first.right<=second.left+1&&first.top<second.bottom;
    assert.ok(save.width>0&&cancel.width>0&&before(field,save)&&before(save,cancel),width+" edit actions remain visible and ordered when wrapping");
    assert.ok(chat.width>0&&chat.height>0&&chat.left>=0&&chat.right<=width+1,width+" inline chat fits the page");
    if(width>=901){
     assert.ok(sticky&&chat.left>=content.right-1&&chat.top<content.bottom,width+" keeps chat sticky alongside event information");
     assert.ok(save.left-field.right<16&&field.right<=save.left+1,width+" keeps the checkbox compact beside Save");
    }else assert.ok(chat.top>=content.bottom-1&&Math.abs(chat.left-content.left)<=1,width+" stacks chat below event information");
    if(width>1250)assert.ok(parseFloat(layout.editing.offset)>=10,"Desktop Next Event area shifts slightly right");
    else assert.equal(parseFloat(layout.editing.offset),0,"Tablet and mobile header alignment is unchanged");
   }
   console.log("Next Event header, checkbox and Event Details edit actions passed at five desktop, tablet and mobile widths.");
  }finally{await nextEventPage.close();}
  // Simulate a new public release without touching production, credentials or storage.
  const releaseScript=fs.readFileSync("docs/release-update-v1.js","utf8");
  const releaseCss=fs.readFileSync("docs/release-update-v1.css","utf8");
  const previous="a".repeat(40),latest="b".repeat(40);
  for(const width of [320,1440]){
   const session=await browser.newPage({viewport:{width,height:850}});
   try{
    await session.route("https://release-fixture.invalid/**",async route=>{
     const url=new URL(route.request().url());
     if(url.pathname==="/release-info.json")return route.fulfill({json:{release:latest}});
     if(url.pathname==="/release-update.js")return route.fulfill({body:releaseScript,contentType:"application/javascript"});
     if(url.pathname==="/release-update.css")return route.fulfill({body:releaseCss,contentType:"text/css"});
     const id=url.searchParams.get("release")===latest?latest:previous;
     return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="basecamp-release" content="'+id+'"><link rel="stylesheet" href="/release-update.css"><script defer src="/release-update.js"></script><input aria-label="Unsaved field">'});
    });
    await session.goto("https://release-fixture.invalid/?mobile=1");
    const notice=session.getByRole("complementary",{name:"Application update"});
    await notice.waitFor({state:"visible"});
    await session.getByRole("textbox",{name:"Unsaved field"}).fill("Do not discard me");
    assert.equal(await session.getByRole("textbox",{name:"Unsaved field"}).inputValue(),"Do not discard me");
    assert.ok(await notice.evaluate(n=>{const r=n.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}),"Release notice fits "+width);
    await session.getByRole("button",{name:"Load update"}).click();
    await session.waitForURL("https://release-fixture.invalid/?mobile=1&release="+latest);
    assert.equal(await session.locator('meta[name="basecamp-release"]').getAttribute("content"),latest);
    assert.equal(await notice.count(),0,"Current release does not prompt again");
   }finally{await session.close();}
  }
  console.log("Release update notification and explicit reload passed at desktop and mobile widths.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
