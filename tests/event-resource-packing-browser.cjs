"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium,webkit}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
const markup=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi,"");
async function run(engine,mobile){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:mobile?390:1200,height:900},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());await page.setContent(markup);
  for(const family of ["styles","resource-management","mobile-shell","document-fullscreen"])await page.addStyleTag({path:"docs/"+activeAsset(family,"css")});
  await page.evaluate(mobile=>{
   const el=id=>document.getElementById(id);el("workspace").hidden=false;el("event-details-panel").hidden=false;
   // Exercise the shared checklist independently of the Event Details page.
   if(el("event-resource-packing"))throw Error("Unexpected inline checklist");
   el("event-details-panel").insertAdjacentHTML("afterend",'<section id="event-resource-packing" class="event-document-card event-resource-packing" aria-labelledby="event-resource-packing-heading" hidden><h3 id="event-resource-packing-heading">Event Packing Checklists</h3><p id="event-resource-packing-status" class="status" role="status" aria-live="polite"></p><div id="event-resource-packing-content"></div></section>');
   document.documentElement.dataset.mobilePreview=String(mobile);document.body.classList.toggle("mobile-basecamp",mobile);
   const id=n=>String(n).padStart(8,"0")+"-1111-4111-8111-111111111111";
   const copy=x=>JSON.parse(JSON.stringify(x)),items=[{id:id(1),label:"Water bottle"},{id:id(2),label:"Rain jacket"}];
   const masters=[{id:id(10),title:"Backpacking",version:3,items:copy(items)},{id:id(11),title:"Hiking",version:1,items:copy(items)}];
   const subjects=[{id:id(20),name:"Fictional Scout",member_type:"youth",self:false},{id:id(21),name:"Fictional Sibling",member_type:"youth",self:false},{id:id(22),name:"Fictional Adult",member_type:"adult",self:true}];
   let lists=[],progress={},manager=true,memberMode="family",expires=Date.now()+86400000,generation=1,unit=id(99);
   window.fixtureIds={id,subjects,masters,items};
   window.fixtureState={masters,progress,get lists(){return lists;}};
   window.fixtureCalls=[];window.confirm=()=>true;window.print=()=>{};
   const data=()=>({lists:copy(lists),subjects:copy(memberMode==="scout"?[{...subjects[0],self:true}]:memberMode==="staff"?[subjects[2]]:subjects),masters:manager?masters.filter(m=>!lists.some(l=>l.source===m.id)).map(({id,title,version})=>({id,title,version})):[],can_manage:manager,expires_at:new Date(expires).toISOString()});
   const allowed=member=>data().subjects.some(s=>s.id===member);
   const client={async rpc(name,a){
    window.fixtureCalls.push(copy({name,a}));
    if(a.p_unit_id!==unit)return {error:{message:"Wrong unit"}};
    if(name==="get_toolbox_event_resource_packing")return {data:data()};
    if(name==="attach_toolbox_event_resource_packing"){
     if(!manager)throw Error("No management");
     const m=masters.find(x=>x.id===a.p_card_id&&x.version===a.p_expected_version);if(!m)throw Error("Stale master");
     lists.push({id:id(30+lists.length),source:m.id,title:m.title,description:"",checklist_items:copy(m.items),version:1});return {data:data()};
    }
    const l=lists.find(x=>x.id===a.p_list_id);if(!l)throw Error("Unknown copy");
    if(name==="save_toolbox_event_resource_packing_copy"){
     if(!manager||l.version!==a.p_expected_version)throw Error("No management or stale");
     if(a.p_remove)lists=lists.filter(x=>x.id!==l.id);
     else{l.title=a.p_title;l.description=a.p_description;l.checklist_items=copy(a.p_items);l.version++;}
     return {data:data()};
    }
    if(!allowed(a.p_member_id))throw Error("Member progress unavailable");
    const key=l.id+"|"+a.p_member_id,checked=progress[key]||(progress[key]=[]);
    if(name==="get_toolbox_event_resource_packing_checks")return {data:copy(checked)};
    if(name==="set_toolbox_event_resource_packing_check"){
     if(l.version!==a.p_expected_version)throw Error("Stale copy");
     if(a.p_item_id===null)checked.splice(0);
     else if(a.p_checked&&!checked.includes(a.p_item_id))checked.push(a.p_item_id);
     else if(!a.p_checked&&checked.includes(a.p_item_id))checked.splice(checked.indexOf(a.p_item_id),1);
     return {data:copy(checked)};
    }
    throw Error("Unexpected RPC "+name);
   }};
   window.fixturePacking={client,el,getUnit:()=>unit,getGeneration:()=>generation};
   window.fixtureContext=()=>({key:"band:fixture-native",unit,generation});
   window.switchPackingActor=mode=>{memberMode=mode;manager=mode==="staff";generation++;};
   window.expirePacking=()=>{expires=Date.now()-1000;};
  },mobile);
  await page.addScriptTag({path:"docs/"+activeAsset("document-fullscreen")});
  await page.addScriptTag({path:"docs/"+activeAsset("event-resource-packing")});
  await page.evaluate(async()=>{window.packing=window.createBasecampEventResourcePacking(window.fixturePacking);await packing.open(window.fixtureContext());});
  const panel=page.locator("#event-resource-packing"),master=page.getByRole("combobox",{name:"Add a packing list"});
  assert.equal(await panel.isVisible(),true);
  await panel.getByRole("button",{name:"Attach Copy"}).click();
  await page.waitForFunction(()=>document.querySelectorAll("[data-event-packing-list]").length===1);
  await master.selectOption({label:"Hiking"});await panel.getByRole("button",{name:"Attach Copy"}).click();
  await page.waitForFunction(()=>document.querySelectorAll("[data-event-packing-list]").length===2);
  const first=panel.locator("[data-event-packing-list]").first(),second=panel.locator("[data-event-packing-list]").nth(1);
  await first.getByRole("button",{name:"Edit Event Copy"}).click();
  await first.getByRole("textbox",{name:"Event list title"}).fill("Weekend Backpacking");
  await first.getByRole("textbox",{name:"Event checklist item 1",exact:true}).fill("Filled water bottle");
  await first.getByRole("button",{name:"Add Item"}).click();
  await first.getByRole("textbox",{name:"Event checklist item 3",exact:true}).fill("Warm socks");
  await first.getByRole("button",{name:"Full screen",exact:true}).click();
  assert.equal(await first.getByRole("button",{name:"Exit full screen",exact:true}).count(),1);
  assert.equal(await first.getByRole("textbox",{name:"Event list title"}).inputValue(),"Weekend Backpacking");
  await first.getByRole("button",{name:"Exit full screen",exact:true}).click();
  assert.equal(await first.getByRole("textbox",{name:"Event checklist item 3",exact:true}).inputValue(),"Warm socks");
  await first.getByRole("button",{name:"Save Event Copy"}).click();
  await page.waitForFunction(()=>document.querySelector("[data-event-packing-list] h4")?.textContent==="Weekend Backpacking");
  assert.equal(await page.evaluate(()=>window.fixtureState.masters[0].title),"Backpacking");
  assert.equal(await page.evaluate(()=>window.fixtureState.masters[0].items[0].label),"Water bottle");
  assert.equal(await first.locator("input[type=checkbox]").count(),3);
  assert.equal(await second.locator("input[type=checkbox]").count(),2);
  const check=first.getByRole("checkbox",{name:"Filled water bottle",exact:true});
  await check.check();await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="1 of 3 packed");
  assert.equal(await check.isChecked(),true);assert.equal(await second.getByRole("checkbox",{name:"Water bottle",exact:true}).isChecked(),false);
  await page.getByRole("combobox",{name:"Packing for"}).selectOption({label:"Fictional Sibling (linked Scout)"});
  await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="0 of 3 packed");
  assert.equal(await check.isChecked(),false);
  await page.getByRole("combobox",{name:"Packing for"}).selectOption({label:"Fictional Scout (linked Scout)"});
  await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="1 of 3 packed");
  await page.evaluate(async()=>{packing.reset();window.switchPackingActor("scout");await packing.open(window.fixtureContext());});
  assert.equal(await panel.getByRole("button",{name:"Attach Copy"}).count(),0);
  await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="1 of 3 packed");
  assert.equal(await check.isChecked(),true);
  await first.getByRole("button",{name:"Reset Checklist"}).click();
  await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="0 of 3 packed");
  await first.getByRole("button",{name:"Print List"}).click();
  assert.equal(await page.locator("#resource-checklist-print").textContent(),"Weekend Backpacking□ Filled water bottle□ Rain jacket□ Warm socks");
  await page.evaluate(()=>window.dispatchEvent(new Event("afterprint")));
  assert.equal(await page.locator("#resource-checklist-print").count(),0);
  await page.evaluate(async()=>{packing.reset();window.switchPackingActor("staff");await packing.open(window.fixtureContext());});
  await page.waitForFunction(()=>document.querySelector("[data-packing-count]")?.textContent==="0 of 3 packed");
  assert.equal(await page.getByRole("combobox",{name:"Packing for"}).locator("option").count(),1);
  await first.getByRole("button",{name:"Remove",exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll("[data-event-packing-list]").length===1);
  await page.evaluate(async()=>{window.expirePacking();await packing.open(window.fixtureContext());});
  assert.equal(await panel.locator("input[type=checkbox]").count(),0);
  assert.match(await panel.locator("#event-resource-packing-status").textContent(),/reset at the end/);
  await page.evaluate(()=>packing.reset());assert.equal(await panel.isVisible(),false);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,false);await run(chromium,true);await run(webkit,true);console.log("Event packing desktop and mobile regressions passed.");})().catch(e=>{console.error(e);process.exitCode=1;});
