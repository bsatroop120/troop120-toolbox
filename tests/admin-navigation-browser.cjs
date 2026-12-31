"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const styles=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
const shell=fs.readFileSync("docs/"+activeAsset("mobile-shell"),"utf8"),grouping=fs.readFileSync("docs/"+activeAsset("admin-navigation"),"utf8");
const a=app.indexOf('      addNav("admin-panel","Accounts & Members"'),b=app.indexOf("      startPendingAccounts();",a);
assert.ok(a>0&&b>a);
const accessStart=app.indexOf('  const leadershipSectionKeys=Object.freeze('),accessEnd=app.indexOf('  async function refreshLeadershipSectionAccess(',accessStart);
assert.ok(accessStart>=0&&accessEnd>accessStart);
const registration=app.slice(accessStart,accessEnd)+'\n'+app.slice(a,b);
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const [width,mobile] of [[1440,false],[390,true],[320,true]]){
   const page=await browser.newPage({viewport:{width,height:850}});
   await page.setContent(fixture);for(const content of styles)await page.addStyleTag({content});
   await page.addScriptTag({content:grouping});
   await page.addScriptTag({path:"docs/"+activeAsset("unit-admin-roles")});
   await page.evaluate(()=>{
    const el=id=>document.getElementById(id);
    el("workspace").hidden=false;el("troop-sidebar").hidden=false;el("account-control").hidden=false;
    el("admin-panel").hidden=false;el("access-panel").hidden=true;el("access-loading").hidden=true;
    const route=document.createElement("button");route.dataset.panel="dashboard-panel";route.textContent="Dashboard";el("navigation").append(route);
   });
   if(mobile){
    await page.evaluate(()=>document.documentElement.dataset.mobilePreview="true");
    await page.addScriptTag({content:shell});
   }
   await page.evaluate(registration=>{
    const el=id=>document.getElementById(id),unit={slug:"troop-120"},currentUser="fictional-admin",adminUnit="fictional-unit",annualReleaseAvailable=true,allowedPanels=new Set();
    const icon=()=>document.createElementNS("http://www.w3.org/2000/svg","svg");
    const store=new Map();Object.defineProperty(window,"localStorage",{configurable:true,value:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}});
    const addNav=(id,title,destination,symbol,tool,mode)=>{
     if(mode!=="admin")throw Error("wrong mode");allowedPanels.add(id);
     const button=document.createElement("button");button.type="button";button.dataset.panel=id;if(tool)button.dataset.tool=tool;
     const caption=document.createElement("span");caption.textContent=title;button.append(icon(symbol),caption);el(destination).append(button);
     button.addEventListener("click",()=>{window.__selected=[id,tool];for(const n of el("admin-navigation").querySelectorAll("button")){if(window.BasecampAdminNavigation.selected(n,id,tool,true))n.setAttribute("aria-current","page");else n.removeAttribute("aria-current");}window.BasecampAdminNavigation.reveal(el("admin-navigation"));});
    };
    window.__renderAdminRoutes=(site,announcementCanView=true,leadershipSectionAccess=null,advancementPlanningAllowed=false,historianAllowed=false)=>{
     el("admin-navigation").replaceChildren();allowedPanels.clear();allowedPanels.add("system-health-panel");
     const siteAdminMode=site,rolePermissionState={can_edit:site,permissions:{advancement:true}},unitAdminRoute=panel=>window.BasecampUnitRoles.allows(rolePermissionState,site?"admin":"unit_admin",panel),canDelegate=code=>site||code!=="communications";
     eval(registration);
    };
    window.__renderAdminRoutes(true);
    el("navigation").hidden=true;el("admin-navigation").hidden=false;
    el("admin-back").hidden=false;el("sidebar-heading").hidden=false;
   },registration);
   const nav=page.locator("#admin-navigation");
   if(mobile){await page.locator("#mobile-admin-navigation>.mobile-section-toggle").waitFor({state:"visible"});await page.locator("#mobile-admin-navigation>.mobile-section-toggle").click();}
   await nav.waitFor({state:"visible"});
   assert.equal(await nav.locator("details").count(),6);
   assert.equal(await nav.locator("button[data-panel]").count(),34);
   assert.equal(await nav.locator('button[data-panel="bylaws-panel"]').count(),0);
   assert.equal(await nav.locator('button[data-panel="packing-admin-panel"]').count(),0);
   assert.equal(await nav.locator('button[data-panel="google-drive-admin-panel"]').count(),1);
   assert.equal(await nav.locator('details[data-admin-group="troop"] button[data-tool="color-scheme"] + button[data-tool="section-background"]').count(),1,"Section Background Color follows Color Scheme in Colors");
   assert.equal(await nav.locator("details[open]").count(),1);
   // Verify actual computed colors for all eight palettes and both appearances.
   // Convert CSS colors (including color-mix) through a canvas before contrast math.
   const checks=await page.evaluate(()=>{
    const nav=document.getElementById("admin-navigation"),root=document.documentElement;
    const themes=["forest","blue-ridge","riverstone","mountain-slate","olive-trail","cedar","burgundy","heather"];
    const canvas=document.createElement("canvas");canvas.width=canvas.height=1;
    const ctx=canvas.getContext("2d",{willReadFrequently:true});
    const rgb=value=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=value;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3)};
    const lum=value=>rgb(value).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
    const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
    const out=[];
    for(const theme of themes)for(const mode of ["light","dark"]){
     if(theme==="forest")delete root.dataset.basecampTheme;else root.dataset.basecampTheme=theme;
     root.dataset.basecampAppearance=mode;
     for(const group of nav.querySelectorAll("details")){
      const buttons=[...group.querySelectorAll(".admin-nav-items>button")];if(!buttons.length)continue;
      const normal=buttons[0],selected=buttons[1]||buttons[0];
      const n=getComputedStyle(normal),normalBg=n.backgroundColor,normalFg=n.color;
      const mobile=document.body.classList.contains("mobile-basecamp");
      const headerBg=mobile?getComputedStyle(group).backgroundColor:(getComputedStyle(root).getPropertyValue("--theme-shell").trim()||"#173f2d");
      selected.setAttribute("aria-current","page");
      const a=getComputedStyle(selected),activeBg=a.backgroundColor,activeFg=a.color;
      out.push({theme,mode,group:group.dataset.adminGroup,normalBg,headerBg,activeBg,normalContrast:contrast(normalFg,normalBg),activeContrast:contrast(activeFg,activeBg),distinct:rgb(normalBg).join(",")!==rgb(headerBg).join(",")&&rgb(normalBg).join(",")!==rgb(activeBg).join(",")});
      selected.removeAttribute("aria-current");
     }
    }
    delete root.dataset.basecampTheme;delete root.dataset.basecampAppearance;
    return out;
   });
   assert.equal(checks.length,96);
   for(const check of checks){
    assert.ok(check.distinct,"Submenu, heading and selected surfaces are distinct: "+JSON.stringify(check));
    assert.ok(check.normalContrast>=4.5&&check.activeContrast>=4.5,"Readable text contrast: "+JSON.stringify(check));
   }
   for(const [label,group,target,panel,tool] of [
    ["Activities & Outings","activities","Trip Planner","trip-drive-admin-panel",null],
    ["Advancement","advancement","Scoutbook Advancement","scoutbook-admin-panel",null],
    ["Troop Management","troop","Document Viewer","my-settings-panel","document-viewer"],
    ["Troop Management","troop","PLC Settings","leadership-reports-panel","plc"],
    ["Resource Management","resources","Meeting Plans","leadership-reports-panel","meetings"],
    ["Resource Management","resources","Camping Gear","resource-admin-panel","camping-gear"],
    ["System Administration","system","System Accounts","system-accounts-panel",null],
    ["Advancement","advancement","Merit Badge Catalog","merit-badge-library-panel",null],
    ["System Administration","system","System Health","system-health-panel",null],
    ["System Administration","system","Google Service Account","google-drive-admin-panel",null],
    ["System Administration","system","Historian","historian-settings-panel",null],
    ["System Administration","system","Backups","backups-panel",null]
   ]){
    const d=nav.locator('details[data-admin-group="'+group+'"]');
    if(!(await d.evaluate(e=>e.open)))await d.locator("summary").click();
    assert.equal(await nav.locator("details[open]").count(),1,"Opening a category closes all others");
    assert.equal(await d.evaluate(e=>e.open),true);
    const button=d.getByRole("button",{name:target,exact:true});
    await button.waitFor({state:"visible"});
    assert.ok(await button.evaluate(el=>el.getBoundingClientRect().width>0&&el.getBoundingClientRect().left>=0&&el.getBoundingClientRect().right<=innerWidth+1),label+" fits");
    await button.click();assert.deepEqual(await page.evaluate(()=>window.__selected),[panel,tool]);
    if(mobile&&!(await nav.isVisible()))await page.locator("#mobile-admin-navigation>.mobile-section-toggle").click();
   }
   assert.equal(await nav.locator("button[aria-current='page']").count(),1);
   assert.equal(await nav.locator('button[data-panel="backups-panel"]').getAttribute("aria-current"),"page");
   await page.evaluate(()=>window.BasecampAdminNavigation.pending(document.getElementById("admin-navigation"),4));
   assert.equal(await nav.locator(".admin-group-pending").textContent(),"4");
   const selection=await page.evaluate(()=>{const n=document.querySelector('#admin-navigation button[data-panel="calendar-sources-admin-panel"][data-tool="sources"]');return window.BasecampAdminNavigation.selected(n,"scoutbook-calendar-admin-panel",null,true);});
   assert.equal(selection,true);
   const last=nav.locator('details[data-admin-group="system"]');
   await last.locator("summary").click();
   assert.equal(await nav.locator("details[open]").count(),0,"Clicking the current group collapses it");
   await nav.locator('details[data-admin-group="troop"] summary').click();
   assert.equal(await nav.locator("details[open]").count(),1);
   await page.evaluate(()=>{const n=document.getElementById("admin-navigation");window.BasecampAdminNavigation.reveal(n);});
   assert.equal(await last.evaluate(e=>e.open),true,"Navigating directly reveals the selected destination");
   assert.equal(await nav.locator("details[open]").count(),1);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem(window.BasecampAdminNavigation.preferenceKey("fictional-admin","fictional-unit"))||"[]").join(",")==="system");
   await page.evaluate(()=>window.__renderAdminRoutes(false));
   for(const id of ["admin-panel","patrol-admin-panel","roles-permissions-panel","appearance-panel","scoutbook-admin-panel","merit-badge-library-panel","system-health-panel"])assert.ok(await nav.locator('button[data-panel="'+id+'"]').count(),id+" delegated");
   for(const id of ["leadership-permissions-panel","system-accounts-panel","backups-panel","calendar-sources-admin-panel","trip-drive-admin-panel","google-drive-admin-panel","historian-settings-panel","chat-admin-panel","issue-admin-panel"])assert.equal(await nav.locator('button[data-panel="'+id+'"]').count(),0,id+" not delegated");
   assert.equal(await nav.getByRole("button",{name:"PLC Settings",exact:true}).count(),0,"PLC settings remain Site Admin only");
   await page.evaluate(()=>window.__renderAdminRoutes(false,false));
   assert.equal(await nav.locator('button[data-panel="announcements-admin-panel"]').count(),0,"Denied announcement view must not expose the route");
   await page.evaluate(()=>window.__renderAdminRoutes(false,true,{attendance:false,quartermaster:true}));
   assert.equal(await nav.locator('button[data-panel="attendance-admin-panel"]').evaluate(e=>e.hidden),true,"Denied attendance route is hidden");
   assert.equal(await nav.locator('button[data-panel="quartermaster-admin-panel"]').evaluate(e=>e.hidden),false,"Allowed equipment route remains available");
   await page.close();
  }
  console.log("PASS: six real administration groups, all 34 Site Admin routes, restricted Unit Admin routes, narrow phone layout, calendar selection and account request badge.");
 }finally{await browser.close();}
 await require("./administration-design-browser.cjs")();
 await require("./administration-workspace-browser.cjs")();
 await require("./left-navigation-styles-browser.cjs")();
 await require("./upcoming-events-filters-browser.cjs")();
 await require("./leadership-resource-return-browser.cjs")();
  await require("./dashboard-configurable-cards-browser.cjs")();
})().catch(e=>{console.error(e);process.exitCode=1;});
