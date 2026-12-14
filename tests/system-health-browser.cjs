"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets}=require("./active-assets.cjs");
const model=require("../docs/system-health-v1.js");
const today=new Date().toISOString().slice(0,10),now=new Date().toISOString();
const base={settings:{warning_percent:75,critical_percent:90,revision:0},sample:{day:today,measured_at:now,database_bytes:30000000,storage_bytes:0,breakdown:{resources:1000000,system_other:29000000}},history:[{day:today,database_bytes:30000000,storage_bytes:0}],can_edit:true,database_limit_bytes:500000000,storage_limit_bytes:1000000000,server_time:now};
assert.equal(model.severity(model.normalize(base)),"healthy");
for(const [bytes,files,expected] of [[375000000,0,"warning"],[450000000,0,"critical"],[1000,900000000,"critical"],[1000,null,"unknown"],[450000000,null,"critical"]])assert.equal(model.severity(model.normalize({...base,sample:{...base.sample,database_bytes:bytes,storage_bytes:files}})),expected);
assert.equal(model.severity(model.normalize({...base,sample:{...base.sample,measured_at:"2000-01-01T00:00:00Z"}})),"unknown");
assert.equal(model.normalize({...base,history:[...base.history,...base.history]}),null);
assert.equal(model.normalize({...base,sample:{...base.sample,storage_bytes:-1}}),null);
const html=fs.readFileSync("docs/index.html","utf8"),fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const css=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
(async()=>{const browser=await chromium.launch();try{
 for(const [width,appearance,theme] of [[1440,"light","denim-linen"],[390,"dark","blue-ridge"],[320,"light","riverstone"]]){
  const page=await browser.newPage({viewport:{width,height:900}});await page.route("**/*",r=>r.abort());await page.setContent(fixture);for(const content of css)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/system-health-v1.js"});
  await page.evaluate(({base,width,appearance,theme})=>{
   const el=id=>document.getElementById(id);document.documentElement.dataset.basecampAppearance=appearance;document.documentElement.dataset.basecampTheme=theme;document.body.classList.toggle("mobile-basecamp",width<600);
   for(let n=el("system-health-panel");n&&n!==document.body;n=n.parentElement)n.hidden=false;
   el("access-loading").hidden=true;el("account-control").hidden=false;el("main").classList.add("workspace");el("main").inert=false;
   for(const n of el("system-health-panel").parentElement.children)if(n.id!=="system-health-panel"&&n.tagName==="SECTION")n.hidden=true;
   window.healthScope=null;window.healthData=structuredClone(base);window.githubCalls=0;window.githubData={version:1,history:[{day:base.sample.day,measured_at:base.sample.measured_at,repository_kb:22585,pages_source_bytes:12000000,artifact_bytes:0,cache_bytes:0,github_status:"none",latest_publish_workflow:"success",latest_publish_workflow_at:base.sample.measured_at,last_deployed_at:base.sample.measured_at,pages_sync:"in_sync",site_http_status:200,workflow_counts:{successful:20,failed:0,pending:0,other:0}}]};window.healthCalls=[];window.healthDenied=false;window.healthDelayed=false;window.healthRelease=null;
   window.health=window.createBasecampSystemHealth({el,getScope:()=>window.healthScope,onDenied:()=>{window.healthScope=null;},getGithub:async()=>{window.githubCalls++;return structuredClone(window.githubData);},client:{rpc:async(name,args)=>{
    window.healthCalls.push({name,args});
    if(window.healthDenied)return {error:{code:"42501"}};
    if(name==="get_toolbox_system_health"){
     if(window.healthDelayed)await new Promise(resolve=>window.healthRelease=resolve);
     return {data:{...structuredClone(window.healthData),history:args.p_days?structuredClone(window.healthData.history):[]}};
    }
    if(name==="save_toolbox_system_health_thresholds"&&window.healthData.can_edit){window.healthData.settings={warning_percent:args.p_warning_percent,critical_percent:args.p_critical_percent,revision:args.p_expected_revision+1};return {data:window.healthData.settings};}
    return {error:{code:"42501"}};
   }}});
  },{base,width,appearance,theme});
  const panel=page.locator("#system-health-panel"),badge=page.locator("#system-health-badge");
  await page.evaluate(()=>window.health.open());assert.equal(await page.evaluate(()=>window.healthCalls.length),0,"No anonymous health request");assert.equal(await page.evaluate(()=>window.githubCalls),0);
  await page.evaluate(async()=>{
   for(const [parent,id,tool] of [["account-navigation","system-health-panel"],["account-navigation","admin-panel","administration-home"],["admin-navigation","system-health-panel"]]){
    const b=document.createElement("button");b.dataset.panel=id;if(tool)b.dataset.tool=tool;document.getElementById(parent).append(b);
   }
   window.healthScope={unit:"fictional",actor:"site",generation:1};await window.health.open();
  });
  assert.equal(await badge.evaluate(e=>e.hidden),true);assert.equal(await panel.locator(".health-capacity").count(),2);assert.equal(await panel.locator("svg[role=img]").count(),1);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Panel fits viewport");
  await panel.locator('[data-health-provider="github"]').click();
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);
  assert.equal(await panel.locator("#health-github-workspace").evaluate(e=>e.hidden),false);
  assert.equal(await panel.locator('[data-health-provider="github"]').getAttribute("aria-pressed"),"true");
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"GitHub view fits viewport");
  assert.ok((await panel.locator("#health-github-cards").textContent()).includes("In sync"));
  assert.equal(await panel.locator("#health-github-chart svg").count(),1);
  await panel.locator('[data-github-days="365"]').click();assert.equal(await panel.locator('[data-github-days="365"]').getAttribute("aria-pressed"),"true");
  assert.equal(await page.evaluate(()=>window.githubCalls),1,"History switch does not re-fetch");
  await panel.locator('[data-health-provider="supabase"]').click();
  assert.equal(await panel.locator("#health-github-workspace").evaluate(e=>e.hidden),true);
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),false);
  await panel.locator('[data-health-days="90"]').click();await page.waitForFunction(()=>window.healthCalls.at(-1).args.p_days===90);
  await page.evaluate(async()=>{window.healthData.sample.database_bytes=375000000;await window.health.refresh(true);});
  assert.equal(await badge.getAttribute("data-level"),"warning");
  const accountHealth=page.locator('#account-navigation button[data-panel="system-health-panel"]');
  const accountAdmin=page.locator('#account-navigation button[data-tool="administration-home"]');
  const supabaseTab=panel.locator('[data-health-provider="supabase"]'),githubTab=panel.locator('[data-health-provider="github"]');
  assert.equal(await accountHealth.getAttribute("data-health-trail-level"),"warning");
  assert.equal(await accountAdmin.getAttribute("data-health-trail-level"),"warning");
  assert.equal(await supabaseTab.getAttribute("data-health-trail-level"),"warning");
  assert.equal(await githubTab.getAttribute("data-health-trail-level"),null);
  assert.equal(await panel.locator(".health-capacity h3[data-health-trail-level=warning]").count(),1);
  assert.ok((await panel.locator(".health-capacity h3[data-health-trail-level=warning]").textContent()).includes("Database"));
  await page.evaluate(async()=>{window.healthData.sample.storage_bytes=900000000;await window.health.refresh(true);});
  assert.equal(await badge.getAttribute("data-level"),"critical");
  assert.equal(await supabaseTab.getAttribute("data-health-trail-level"),"critical");
  assert.equal(await panel.locator(".health-capacity h3[data-health-trail-level=critical]").count(),1);
  await page.evaluate(async()=>{window.healthData.sample.database_bytes=30000000;window.healthData.sample.storage_bytes=null;await window.health.refresh(true);});
  assert.equal(await badge.getAttribute("data-level"),"unknown");
  assert.equal(await accountHealth.locator(".health-trail-indicator").textContent(),"?");
  assert.equal(await supabaseTab.getAttribute("data-health-trail-level"),"unknown");
  assert.ok((await panel.locator(".health-capacity h3[data-health-trail-level=unknown]").textContent()).includes("File storage"));
  await page.evaluate(async()=>{window.healthData.sample.storage_bytes=0;await window.health.refresh(true);});
  assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.equal(await accountHealth.locator(".health-trail-indicator").count(),0);
  assert.equal(await accountAdmin.locator(".health-trail-indicator").count(),0);
  assert.equal(await panel.locator(".health-trail-indicator").count(),0);
  await panel.locator("#health-warning").fill("80");await panel.locator("#health-critical").fill("70");assert.equal(await panel.locator("#health-save-thresholds").isDisabled(),true);
  await panel.locator("#health-critical").fill("95");await panel.locator("#health-save-thresholds").click();await page.waitForFunction(()=>window.healthData.settings.revision===1);
  assert.ok((await panel.locator("#health-threshold-summary").textContent()).includes("80%"));
  await page.evaluate(async()=>{window.healthData.can_edit=false;window.githubData.history[0].pages_sync="out_of_sync";window.healthScope={unit:"fictional",actor:"delegate",generation:2};await window.health.open();});
  assert.equal(await panel.locator("#health-threshold-form").evaluate(e=>e.hidden),true);assert.equal(await panel.locator(".health-capacity").count(),2);assert.equal(await badge.getAttribute("data-level"),"warning");
  assert.equal(await githubTab.getAttribute("data-health-trail-level"),"warning");
  assert.equal(await supabaseTab.getAttribute("data-health-trail-level"),null);
  await githubTab.click();
  assert.ok((await panel.locator(".health-github-card h3[data-health-trail-level=warning]").textContent()).includes("Deployment synchronization"));
  assert.equal(await panel.locator(".health-github-card h3[data-health-trail-level]").count(),1);
  await page.evaluate(()=>{window.githubData.history[0].pages_sync="in_sync";window.githubData.history[0].site_http_status=null;});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('[data-health-provider="github"]').dataset.healthTrailLevel==="unknown");
  assert.ok((await panel.locator(".health-github-card h3[data-health-trail-level=unknown]").textContent()).includes("Website availability"));
  assert.equal(await panel.locator(".health-github-card h3[data-health-trail-level]").count(),1);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Issue badges fit viewport");
  await page.evaluate(async()=>{window.healthDenied=true;await window.health.refresh(true);});
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.equal(await accountHealth.locator(".health-trail-indicator").count(),0);
  assert.equal(await accountAdmin.locator(".health-trail-indicator").count(),0);
  assert.equal(await panel.locator(".health-trail-indicator").count(),0);
  await page.evaluate(()=>{window.healthScope={unit:"fictional",actor:"site",generation:3};window.healthDenied=false;window.healthDelayed=true;void window.health.open();});
  await page.waitForFunction(()=>typeof window.healthRelease==="function");
  await page.evaluate(()=>{window.healthScope=null;window.health.reset();window.healthRelease();});
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);assert.equal(await badge.evaluate(e=>e.hidden),true);
  await page.close();
 }
 console.log("PASS: System Health capacity, actual daily history, thresholds, warning badge, role visibility and stale-session isolation across desktop/mobile palettes.");
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
