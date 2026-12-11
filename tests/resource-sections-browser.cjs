"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium,webkit}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv=["\']Content-Security-Policy["\'][^>]*>/gi,"");
async function run(engine,mobile){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:mobile?390:1200,height:900},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent(source);
  await page.evaluate(mobile=>{
   const $=id=>document.getElementById(id);
   document.documentElement.dataset.mobilePreview=String(mobile);
   document.body.classList.toggle("mobile-basecamp",mobile);
   $("workspace").hidden=false;
   if(!$("mobile-bottom-nav")){const b=document.createElement("nav");b.id="mobile-bottom-nav";document.body.append(b);}
   const sections=[{id:"11111111-1111-1111-1111-111111111111",area:"advancement",title:"Skills Practice"},{id:"22222222-2222-2222-2222-222222222222",area:"troop-desk",title:"Forms"}];
   const rows=[{id:"p",category:"advancement-resources",title:"Saved Playbook",url:"https://example.invalid/playbook",body:"",version:1},{id:"s",category:"troop-services",title:"Saved Service",url:"https://example.invalid/service",body:"",version:1},{id:"c",category:"custom-"+sections[0].id,title:"Saved Skill",url:"https://example.invalid/skill",body:"",version:1},{id:"d",category:"custom-"+sections[1].id,title:"Saved Form",url:"https://example.invalid/form",body:"",version:1}];
   window.sectionTest={client:{from(table){let result=table==="toolbox_resource_sections"?sections.slice():rows.slice();return {select(){return this;},eq(k,v){if(k!=="unit_id")result=result.filter(x=>x[k]===v);return this;},in(k,v){result=result.filter(x=>v.includes(x[k]));return this;},order(){return this;},limit(){return Promise.resolve({data:result,error:null});}};},rpc(name,p){if(name==="add_toolbox_resource_section"){const row={id:"33333333-3333-3333-3333-333333333333",area:p.p_area,title:p.p_title};sections.push(row);return Promise.resolve({data:row,error:null});}if(name==="remove_toolbox_resource_section"){sections.splice(sections.findIndex(x=>x.id===p.p_section_id),1);return Promise.resolve({data:true,error:null});}throw Error(name);}},el:$,message:(id,value)=>{$(id).textContent=value;},icon:()=>document.createElement("span"),getUnit:()=>"fixture-unit",getAdminUnit:()=>"fixture-unit",getGeneration:()=>1};
   window.confirm=()=>true;
  },mobile);
  await page.addStyleTag({path:"docs/"+activeAsset("mobile-section-cards","css")});
  await page.addScriptTag({path:"docs/"+activeAsset("resources")});
  await page.evaluate(()=>{window.resources=window.createToolboxResources(window.sectionTest);});
  if(mobile)await page.addScriptTag({path:"docs/"+activeAsset("mobile-section-cards")});
  await page.evaluate(async()=>{document.getElementById("advancement-navigation").hidden=false;await resources.openPlaybook();});
  assert.equal(await page.locator('#advancement-playbook-links a[href="https://example.invalid/playbook"]').count(),1);
  assert.equal(await page.locator('nav[data-custom-advancement-section] a[href="https://example.invalid/skill"]').count(),1);
  if(mobile){
   const group=page.locator('[data-custom-mobile-group]').filter({hasText:"Skills Practice"});
   await group.waitFor({state:"attached"});
   await group.evaluate(b=>b.click());
   assert.equal(await page.locator('nav[data-custom-advancement-section]').getAttribute("data-mobile-current"),"");
   assert.equal(await page.locator('nav[data-custom-advancement-section]').evaluate(n=>getComputedStyle(n).display),"grid");
  }
  await page.evaluate(async()=>{resources.closePlaybook();document.getElementById("advancement-navigation").hidden=true;document.getElementById("resource-center-panel").hidden=false;await resources.openDesk();});
  assert.equal(await page.locator('#troop-desk-services-grid a[href="https://example.invalid/service"]').count(),1);
  assert.equal(await page.locator('#resource-center-panel a[href="https://example.invalid/form"]').count(),1);
  await page.evaluate(async()=>{resources.closeDesk();document.getElementById("resource-center-panel").hidden=true;document.getElementById("resource-admin-panel").hidden=false;await resources.openAdmin();});
  const labels=await page.locator("#resource-category option").allTextContents();
  assert.ok(labels.includes("Troop Desk - Troop Services"));assert.ok(labels.includes("My Advancement - Skills Practice"));assert.ok(labels.includes("Troop Desk - Forms"));
  await page.evaluate(()=>{document.getElementById("resource-section-title").value="New Section";document.getElementById("resource-section-form").requestSubmit();});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("#resource-category option")).some(o=>o.textContent==="My Advancement - New Section"));
  const newRow=page.locator("#resource-section-list .resource-admin-row").filter({hasText:"New Section"});
  await newRow.getByRole("button",{name:"Remove"}).evaluate(b=>b.click());
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll("#resource-category option")).some(o=>o.textContent==="My Advancement - New Section"));
  const populated=page.locator("#resource-section-list .resource-admin-row").filter({hasText:"Skills Practice"});
  await populated.getByRole("button",{name:"Remove"}).evaluate(b=>b.click());
  assert.match(await page.locator("#resource-section-status").textContent(),/Move or remove/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,false);await run(chromium,true);await run(webkit,true);console.log("Resource section browser regression passed.");})().catch(e=>{console.error(e);process.exitCode=1;});
