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
  await page.addScriptTag({path:"docs/system-health-providers-v1.js"});
  await page.addScriptTag({path:"docs/system-health-snooze-v1.js"});
  await page.addScriptTag({path:"docs/system-health-v1.js"});
  await page.evaluate(({base,width,appearance,theme})=>{
   const el=id=>document.getElementById(id);document.documentElement.dataset.basecampAppearance=appearance;document.documentElement.dataset.basecampTheme=theme;document.body.classList.toggle("mobile-basecamp",width<600);
   for(let n=el("system-health-panel");n&&n!==document.body;n=n.parentElement)n.hidden=false;
   el("access-loading").hidden=true;el("account-control").hidden=false;el("main").classList.add("workspace");el("main").inert=false;
   for(const n of el("system-health-panel").parentElement.children)if(n.id!=="system-health-panel"&&n.tagName==="SECTION")n.hidden=true;
   window.healthScope=null;window.healthData=structuredClone(base);window.githubCalls=0;window.githubData={version:1,history:[{day:base.sample.day,measured_at:base.sample.measured_at,release_scope:true,repository_private:false,branch_protected:true,security_alerts:0,repository_kb:22585,pages_source_bytes:12000000,artifact_bytes:0,cache_bytes:0,github_status:"none",latest_publish_workflow:"success",latest_publish_workflow_at:base.sample.measured_at,last_deployed_at:base.sample.measured_at,pages_sync:"in_sync",site_http_status:200,workflow_counts:{successful:20,failed:0,pending:0,other:0}}]};window.providerData={cloudflare:{day:base.sample.day,measured_at:base.sample.measured_at,http_status:200,dns_ok:true,tls_ok:true,domain_configured:true,deploy_status:"success",deploy_sync:"in_sync",last_deployed_at:base.sample.measured_at,requests:100,errors:0,service_status:"minor",pages_status:"operational",cdn_status:"operational"},brevo:{day:base.sample.day,measured_at:base.sample.measured_at,plan:"free",remaining:300,requests:0,delivered:0,hard_bounces:0,soft_bounces:0,blocked:0,relay_enabled:true,api_ok:true},supabase:{day:base.sample.day,measured_at:base.sample.measured_at,database_ok:true}};window.healthCalls=[];window.healthDenied=false;window.healthDelayed=false;window.healthRelease=null;window.snoozes=[];window.snoozeHistory=[];window.snoozeReadFailed=false;
   window.health=window.createBasecampSystemHealth({el,getScope:()=>window.healthScope,onDenied:()=>{window.healthScope=null;},client:{rpc:async(name,args)=>{
    window.healthCalls.push({name,args});
    if(window.healthDenied)return {error:{code:"42501"}};
    if(name==="get_toolbox_provider_health"){window.githubCalls++;return {data:{github:structuredClone(window.githubData),...structuredClone(window.providerData)}};}
    if(name==="get_toolbox_health_advisory_snoozes"){
     if(window.delaySnoozeRead&&args.p_unit_id==="fictional"){
      await new Promise(resolve=>{window.releaseSnoozeRead=resolve;});
      window.finishedSnoozeRead=true;
     }
     if(window.snoozeReadFailed)return {error:{code:"offline"}};
     return {data:{unit_id:args.p_unit_id,server_time:new Date().toISOString(),records:structuredClone(window.snoozes.filter(s=>s.unit_id===args.p_unit_id&&s.revoked_at===null&&Date.parse(s.expires_at)>Date.now())),history:structuredClone(window.snoozeHistory.filter(s=>s.unit_id===args.p_unit_id))}};
    }
    if(name==="save_toolbox_health_advisory_snooze"){
     const a=window.providerData.cloudflare.advisories.find(a=>a.incident_id===args.p_incident_id&&a.episode_id===args.p_episode_id);
     if(!a)return {error:{code:"invalid"}};
     const time=new Date().toISOString();
     if(args.p_action==="snooze"){
      window.snoozes=window.snoozes.filter(s=>s.unit_id!==args.p_unit_id||s.episode_id!==a.episode_id);
      window.snoozes.push({unit_id:args.p_unit_id,provider:"cloudflare",incident_id:a.incident_id,episode_id:a.episode_id,impact:a.impact,title:a.title,snoozed_by:window.healthScope.actor,snoozed_by_label:window.healthScope.actor,snoozed_at:time,expires_at:args.p_custom_until??new Date(Date.now()+args.p_duration_minutes*60000).toISOString(),revoked_at:null});
     }else{
      const record=window.snoozes.find(s=>s.unit_id===args.p_unit_id&&s.episode_id===a.episode_id&&s.snoozed_at===args.p_expected_snoozed_at);
      if(!record)return {error:{code:"conflict"}};
      record.revoked_at=time;
     }
     window.snoozeHistory.unshift({unit_id:args.p_unit_id,id:"audit-"+(window.snoozeHistory.length+1),action:"system_health.advisory_"+(args.p_action==="snooze"?"snoozed":"unsnoozed"),occurred_at:time,actor_label:window.healthScope.actor,title:a.title,expires_at:window.snoozes.find(s=>s.unit_id===args.p_unit_id&&s.episode_id===a.episode_id).expires_at});
     return {data:{saved:true}};
    }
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
  assert.equal(await badge.evaluate(e=>e.hidden),true);assert.equal(await panel.locator(".health-capacity").count(),2);assert.equal(await panel.locator("#health-history-chart svg").count(),1);
  assert.equal(await panel.locator('[data-health-provider="overview"]').getAttribute("aria-pressed"),"true");
  assert.equal(await panel.locator("#health-overview-cards .health-card").count(),4);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Panel fits viewport");
  await panel.locator('[data-health-provider="github"]').click();
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);
  assert.equal(await panel.locator("#health-github-workspace").evaluate(e=>e.hidden),false);
  assert.equal(await panel.locator('[data-health-provider="github"]').getAttribute("aria-pressed"),"true");
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"GitHub view fits viewport");
  assert.ok((await panel.locator("#health-github-cards").textContent()).includes("Protected"));
  assert.equal(await panel.locator("#health-github-chart svg").count(),1);
  await panel.locator('[data-github-days="365"]').click();assert.equal(await panel.locator('[data-github-days="365"]').getAttribute("aria-pressed"),"true");
  assert.equal(await page.evaluate(()=>window.githubCalls),1,"History switch does not re-fetch");
  await panel.locator('[data-health-provider="supabase"]').click();
  assert.equal(await panel.locator("#health-github-workspace").evaluate(e=>e.hidden),true);
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),false);
  await panel.locator('[data-health-days="90"]').click();await page.waitForFunction(()=>window.healthCalls.filter(c=>c.name==="get_toolbox_system_health").at(-1)?.args.p_days===90&&!document.querySelector("#health-refresh").disabled);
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
  await page.evaluate(async()=>{window.healthData.can_edit=false;window.githubData.history[0].latest_publish_workflow="failure";window.healthScope={unit:"fictional",actor:"delegate",generation:2};await window.health.open();});
  assert.equal(await panel.locator("#health-threshold-form").evaluate(e=>e.hidden),true);assert.equal(await panel.locator(".health-capacity").count(),2);assert.equal(await badge.getAttribute("data-level"),"warning");
  assert.equal(await githubTab.getAttribute("data-health-trail-level"),"warning");
  assert.equal(await supabaseTab.getAttribute("data-health-trail-level"),null);
  await githubTab.click();
  assert.ok((await panel.locator("#health-github-cards h3[data-health-trail-level=warning]").textContent()).includes("Latest guarded release workflow"));
  assert.equal(await panel.locator("#health-github-cards h3[data-health-trail-level]").count(),1);
  await page.evaluate(()=>{window.githubData.history[0].latest_publish_workflow="success";window.githubData.history[0].branch_protected=null;});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('[data-health-provider="github"]').dataset.healthTrailLevel==="unknown");
  assert.ok((await panel.locator("#health-github-cards h3[data-health-trail-level=unknown]").textContent()).includes("Main branch protection"));
  assert.equal(await panel.locator("#health-github-cards h3[data-health-trail-level]").count(),1);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Issue badges fit viewport");
  await page.evaluate(()=>{window.githubData.history[0].branch_protected=true;window.providerData.cloudflare.deploy_sync="out_of_sync";window.providerData.brevo.remaining=30;});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('[data-health-provider="brevo"]').dataset.healthTrailLevel==="critical");
  assert.equal(await badge.getAttribute("data-level"),"critical");
  assert.equal(await githubTab.getAttribute("data-health-trail-level"),null);
  assert.equal(await panel.locator('[data-health-provider="cloudflare"]').getAttribute("data-health-trail-level"),"warning");
  await panel.locator('[data-health-provider="overview"]').click();
  await panel.getByRole("button",{name:"Open Cloudflare",exact:true}).click();
  assert.equal(await panel.locator("#health-cloudflare-workspace").evaluate(e=>e.hidden),false);
  assert.ok((await panel.locator("#health-cloudflare-cards h3[data-health-trail-level=warning]").textContent()).includes("Deployment synchronization"));
  await panel.locator('[data-health-provider="brevo"]').click();
  assert.equal(await panel.locator("#health-brevo-workspace").evaluate(e=>e.hidden),false);
  assert.ok((await panel.locator("#health-brevo-cards").textContent()).includes("270 / 300"));
  assert.equal(await panel.locator("#health-brevo-cards h3[data-health-trail-level=critical]").count(),2);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Four providers fit viewport");
  const cloudflareTab=panel.locator('[data-health-provider="cloudflare"]');
  await page.evaluate(()=>{window.providerData.brevo.remaining=300;window.providerData.cloudflare.deploy_sync="in_sync";window.providerData.cloudflare.pages_status="partial_outage";});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('[data-health-provider="cloudflare"]').dataset.healthTrailLevel==="warning"&&document.querySelector('#system-health-badge').dataset.level==="warning");
  await cloudflareTab.click();
  const hosting=panel.locator("#health-cloudflare-cards .health-card").filter({has:page.getByRole("heading",{name:"Cloudflare hosting status",exact:true})});
  assert.equal(await hosting.locator("h3").getAttribute("data-health-trail-level"),"warning");
  await page.evaluate(()=>{window.providerData.cloudflare.pages_status="operational";window.providerData.cloudflare.cdn_status="major_outage";});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('[data-health-provider="cloudflare"]').dataset.healthTrailLevel==="warning");
  assert.equal(await hosting.locator("h3").getAttribute("data-health-trail-level"),"warning");
   await page.evaluate(()=>{window.providerData.cloudflare.http_status=503;});
   await panel.locator("#health-refresh").click();
   await page.waitForFunction(()=>document.querySelector("#system-health-badge").dataset.level==="critical");
   assert.equal(await hosting.locator("h3").getAttribute("data-health-trail-level"),"critical");
   await page.evaluate(()=>{window.providerData.cloudflare.http_status=200;});
  await page.evaluate(()=>{window.providerData.cloudflare.cdn_status="operational";});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector('#system-health-badge').hidden);
  assert.equal(await cloudflareTab.getAttribute("data-health-trail-level"),null);
  assert.equal(await hosting.locator("h3").getAttribute("data-health-trail-level"),null);
   assert.match(await hosting.textContent(),/Production checks passed/);
   assert.doesNotMatch(await hosting.textContent(),/Overall Cloudflare:/);
  // Independently identified, unrelated advisory; all direct hosting checks remain healthy.
  await page.evaluate(()=>{const revision=new Date().toISOString();window.providerData.cloudflare.advisories=[{incident_id:"incident0001",episode_id:"incident0001:"+revision,impact:"minor",affects_monitored_service:false,title:"Fictional Workers advisory",updated_at:revision}];});
  await panel.locator("#health-refresh").click();
  const advisory=panel.locator('[data-advisory-id="incident0001"]');
  await advisory.getByRole("button",{name:"Snooze for troop"}).waitFor();
   assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.equal(await hosting.locator("h3").getAttribute("data-health-trail-level"),null);
  await advisory.getByLabel("Snooze duration").selectOption("custom");
  assert.equal(await advisory.getByRole("button",{name:"Snooze for troop"}).isDisabled(),true);
  await advisory.getByLabel("Snooze duration").selectOption("60");
  await advisory.getByRole("button",{name:"Snooze for troop"}).click();
  await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor({state:"visible"});
  await page.waitForFunction(()=>document.querySelector("#system-health-badge").hidden);
  assert.match(await advisory.textContent(),/Snoozed for the troop by delegate/);
  // A second authorized administrator sees the same shared record.
  await page.evaluate(async()=>{window.healthScope={unit:"fictional",actor:"site",generation:3};await window.health.open();});
  assert.match(await advisory.textContent(),/Snoozed for the troop by delegate/);
  assert.equal(await badge.evaluate(e=>e.hidden),true);
   // A failed snooze read restores the advisory controls, not an unrelated warning.
  await page.evaluate(()=>{window.snoozeReadFailed=true;});
  await panel.locator("#health-refresh").click();
   await page.waitForFunction(()=>document.querySelector("#health-advisory-status").textContent.includes("unavailable"));
  assert.equal(await advisory.getByRole("button",{name:"Unsnooze",exact:true}).count(),0);
  await page.evaluate(()=>{window.snoozeReadFailed=false;});
  await panel.locator("#health-refresh").click();
  await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor();
  // Actual deployment problems remain visible even while the advisory was snoozed.
  await page.evaluate(()=>{window.providerData.cloudflare.deploy_sync="out_of_sync";});
  await panel.locator("#health-refresh").click();
  await page.waitForFunction(()=>document.querySelector("#system-health-badge").dataset.level==="warning");
  assert.match(await panel.locator("#health-cloudflare-cards h3[data-health-trail-level=warning]").textContent(),/Deployment synchronization/);
  await page.evaluate(()=>{window.providerData.cloudflare.deploy_sync="in_sync";});
  await panel.locator("#health-refresh").click();
  await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor();
  await advisory.getByRole("button",{name:"Unsnooze",exact:true}).click();
  await advisory.getByRole("button",{name:"Snooze for troop"}).waitFor();
   assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.match(await panel.locator("#health-advisory-history").textContent(),/Unsnoozed.*site/);
  await advisory.getByRole("button",{name:"Snooze for troop"}).click();
  await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor();
  await page.evaluate(()=>{window.providerData.cloudflare.advisories[0].impact="critical";});
  await panel.locator("#health-refresh").click();
   await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor({state:"hidden"});
  assert.equal(await advisory.getByRole("button").count(),0);
   assert.equal(await badge.evaluate(e=>e.hidden),true);
  await page.evaluate(()=>{const a=window.providerData.cloudflare.advisories[0];a.impact="minor";a.updated_at=new Date(Date.now()+1000).toISOString();a.episode_id=a.incident_id+":"+a.updated_at;});
  await panel.locator("#health-refresh").click();
  await advisory.getByRole("button",{name:"Snooze for troop"}).waitFor();
   assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),"Advisory controls fit viewport");
  await page.evaluate(async()=>{window.healthDenied=true;await window.health.refresh(true);});
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);assert.equal(await badge.evaluate(e=>e.hidden),true);
  assert.equal(await accountHealth.locator(".health-trail-indicator").count(),0);
  assert.equal(await accountAdmin.locator(".health-trail-indicator").count(),0);
  assert.equal(await panel.locator(".health-trail-indicator").count(),0);
  await page.evaluate(()=>{window.healthScope={unit:"fictional",actor:"site",generation:3};window.healthDenied=false;window.healthDelayed=true;void window.health.open();});
  await page.waitForFunction(()=>typeof window.healthRelease==="function");
  await page.evaluate(()=>{window.healthScope=null;window.health.reset();window.healthRelease();});
  assert.equal(await panel.locator("#health-workspace").evaluate(e=>e.hidden),true);assert.equal(await badge.evaluate(e=>e.hidden),true);
  if(width===1440){
   await page.clock.install();
   await page.evaluate(async()=>{
    window.healthScope={unit:"fictional",actor:"site",generation:4};window.healthDelayed=false;
    await window.health.open();
   });
   await cloudflareTab.click();
   await advisory.getByRole("button",{name:"Snooze for troop"}).click();
   await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor();
   const readCount=()=>page.evaluate(()=>window.healthCalls.filter(c=>c.name==="get_toolbox_health_advisory_snoozes").length);
   const before=await readCount();
   await page.clock.runFor(301000);
   assert.equal(await readCount(),before+1);
   assert.equal(await advisory.getByRole("button",{name:"Unsnooze",exact:true}).count(),1);
   assert.equal(await badge.evaluate(e=>e.hidden),true);
   await page.evaluate(()=>{window.snoozes.find(s=>s.episode_id===window.providerData.cloudflare.advisories[0].episode_id&&!s.revoked_at).revoked_at=new Date().toISOString();});
   await page.clock.runFor(270000);
   await advisory.getByRole("button",{name:"Snooze for troop"}).waitFor();
   await advisory.getByRole("button",{name:"Snooze for troop"}).click();
   await advisory.getByRole("button",{name:"Unsnooze",exact:true}).waitFor();
   await page.evaluate(()=>{window.snoozeReadFailed=true;});
   await page.clock.runFor(271000);
   assert.equal(await advisory.getByRole("button",{name:"Unsnooze",exact:true}).count(),0);
   assert.match(await panel.locator("#health-advisory-status").textContent(),/unavailable/);
   await page.evaluate(()=>{window.snoozeReadFailed=false;window.delaySnoozeRead=true;});
   await page.clock.runFor(270000);
   await page.waitForFunction(()=>typeof window.releaseSnoozeRead==="function");
   await page.evaluate(async()=>{
    window.healthScope={unit:"other-unit",actor:"site",generation:5};
    await window.health.open();
    window.releaseSnoozeRead();
   });
   await page.waitForFunction(()=>window.finishedSnoozeRead);
   assert.equal(await advisory.getByRole("button",{name:"Unsnooze",exact:true}).count(),0);
   assert.equal(await badge.evaluate(e=>e.hidden),true);
   await page.evaluate(()=>window.health.close());
   await page.waitForFunction(()=>!document.querySelector("#health-refresh").disabled);
   const closed=await readCount();
   await page.clock.runFor(301000);
   assert.equal(await readCount(),closed);
  }
  await page.close();
 }
 console.log("PASS: System Health capacity, actual daily history, thresholds, warning badge, role visibility and stale-session isolation across desktop/mobile palettes.");
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
