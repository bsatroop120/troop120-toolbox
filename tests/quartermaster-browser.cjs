"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(file=>file.endsWith(".css")).map(file=>fs.readFileSync(path.join("docs",file),"utf8"));
async function run(browser,mobile,dark,access="manager",adminPanel=false,width=390){
 const page=await browser.newPage({viewport:{width:mobile?width:1280,height:900},isMobile:mobile,hasTouch:mobile,colorScheme:dark?"dark":"light"});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>route.abort());
 await page.route("https://qm-fixture.invalid/",route=>route.fulfill({status:200,contentType:"text/html",body:fixture}));
 await page.goto("https://qm-fixture.invalid/");
 for(const content of styles)await page.addStyleTag({content});
 await page.addScriptTag({path:"docs/quartermaster-model-v1.js"});await page.addScriptTag({path:"docs/"+activeAsset("quartermaster","js")});
 await page.evaluate(({mobile,dark,access,adminPanel})=>{
  const el=id=>document.getElementById(id),show=n=>{for(;n&&n!==document.body;n=n.parentElement)n.hidden=false;};
  for(const n of document.querySelectorAll("#main > section"))n.hidden=true;
  document.body.classList.toggle("mobile-basecamp",mobile);document.documentElement.dataset.mobilePreview=String(mobile);
  document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
  if(el("access-loading"))el("access-loading").hidden=true;
  show(el(adminPanel?"quartermaster-admin-panel":"leadership-quartermaster-content"));
  const sample={access,unit:"Fictional Troop",categories:[{id:"t",name:"Tents",sort_order:10}],groups:[{id:"g",name:"Fictional Coleman Tent",brand:"Coleman",model:"Four Person",category_id:"t",version:1}],patrols:[{id:"p",name:"Fictional Patrol"}],members:[],events:[],suggestions:[],assets:[
   {id:"a",group_id:"g",asset_id:"TENT-001",status:"available",condition:"good",version:1,patrol_name:"Troop"},
   {id:"b",group_id:"g",asset_id:"TENT-002",status:"checked-out",condition:"fair",version:2,patrol_name:"Troop",checkout:{recipient_type:"patrol",recipient_id:"p",recipient_name:"Fictional Patrol",expected_return:"2020-01-01"}},
   {id:"c",group_id:"g",asset_id:"TENT-003",status:"needs-repair",condition:"broken",version:1,patrol_name:"Troop"},
   {id:"d",group_id:"g",asset_id:"TENT-004",status:"retired",condition:"good",version:1,patrol_name:"Troop"}]};
  if(mobile)sample.assets.push({id:"e",group_id:"g",asset_id:"TENT-005",status:"available",condition:"good",version:1,patrol_name:"Troop"});
  if(access==="reader"){sample.summary_only=true;sample.assets[1].checkout={recipient_name:"Checked out",expected_return:"2020-01-01"};}
  window.qmFixture=sample;window.qmCalls=[];window.confirm=()=>true;
  window.print=()=>{window.printText=document.querySelector(".qm2-print-report")?.textContent||"";};
  const client={rpc:async(name,args)=>{window.qmCalls.push({name,args});if(name==="get_toolbox_quartermaster_v2")return {data:structuredClone(sample)};if(name==="get_toolbox_qm_history")return {data:[]};if(name==="transact_toolbox_qm_assets"){for(const i of args.p_items){const a=sample.assets.find(x=>x.id===i.id);a.version++;if(args.p_action==="checkout"){a.status="checked-out";a.checkout={recipient_type:"patrol",recipient_id:"p",recipient_name:"Fictional Patrol",expected_return:args.p_fields.expected_return};}else if(args.p_action==="return"){a.status=i.needs_repair||i.condition==="broken"?"needs-repair":"available";a.condition=i.condition;delete a.checkout;}else if(args.p_action==="missing"){a.status="missing";delete a.checkout;}else if(args.p_action==="repair"){a.status="needs-repair";a.repair={issue:args.p_fields.issue};}}return {data:[]};}return {error:{message:"Unexpected fixture RPC"}};}};
  window.qm=window.createBasecampQuartermaster({client,el,getUnit:()=>"fictional",getGeneration:()=>1,admin:adminPanel});
  const outerBack=el(adminPanel?"qma-back":"leadership-center-back");outerBack.hidden=false;
  window.qmExits=0;outerBack.addEventListener("click",()=>{if(!window.qm.handleBack())window.qmExits++;});
  void window.qm.open();
 },{mobile,dark,access,adminPanel});
 const root=page.locator(adminPanel?"#qma-shell":"#qm-shell");
 const outerBack=page.locator(adminPanel?"#qma-back":"#leadership-center-back"),outerLabel=adminPanel?outerBack:page.locator("#leadership-center-back-label");

 if(mobile){
  const button=name=>root.getByRole("button",{name,exact:true});
  const back=()=>button("Back").click();
  const home=()=>root.locator(".qm2-mobile-tasks").waitFor();
  const rpc=()=>page.evaluate(()=>window.qmCalls.filter(c=>c.name==="transact_toolbox_qm_assets"));
  const rootSize=async()=>{const s=await root.evaluate(n=>({client:n.clientWidth,scroll:n.scrollWidth}));assert(s.client>0&&s.scroll<=s.client+2,JSON.stringify(s));};
  await home();assert.equal(await root.locator(".qm2-mobile-stats .qm2-stat").count(),4);
  assert.equal(await root.locator(".qm2-tabs button").count(),0);
  assert.equal(await root.locator(".qm2-mobile-tile").count(),access==="reader"?2:5);
  assert.equal(await button("Overdue returns: 1").count(),1);
  const tiles=await root.locator(".qm2-mobile-tile").evaluateAll(nodes=>{
   const l=s=>(s.match(/[\d.]+/g)||[]).slice(0,3).map(Number).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,n,i)=>a+n*[.2126,.7152,.0722][i],0);
   return nodes.map(n=>{const c=getComputedStyle(n),r=n.getBoundingClientRect(),a=l(c.color),b=l(c.backgroundColor);return {ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),height:r.height};});
  });
  for(const x of tiles)assert(x.ratio>=4.5&&x.height>=44,JSON.stringify(x));await rootSize();
  await button("View Inventory").click();
  assert.equal(await root.locator(".qm2-mobile-group-tools").count(),access==="reader"?0:1);
  assert.equal(await root.getByRole("checkbox").count(),0);
  await root.getByLabel("Search").fill("TENT-002");await button("TENT-002 · Fictional Coleman Tent").waitFor();
  await root.getByText("Filters & sorting",{exact:true}).click();
  await button("Print").click();assert((await page.evaluate(()=>window.printText)).includes("TENT-002"));
  await root.getByText("Clear Filters",{exact:true}).click();
  await root.getByLabel("Status",{exact:true}).selectOption("retired");
  await button("TENT-004 · Fictional Coleman Tent").click();
  assert.equal(await root.locator(".qm2-editor").getByRole("button",{name:"Retire",exact:true}).count(),0);
  assert.equal(await outerLabel.textContent(),"Back to Inventory");await outerBack.click();
  assert.equal(await root.locator(".qm2-editor").isVisible(),false);
  assert.equal(await root.getByLabel("Status",{exact:true}).inputValue(),"retired");await back();await home();
  await button("More").click();
  assert.equal(await button("Manage Categories").count(),access==="admin"?1:0);
  assert.equal(await button("Add Equipment").count(),access==="reader"?0:1);
  assert.equal(await button("Inventory History").count(),access==="reader"?0:1);
  assert.equal(await button("Bulk Edit").count(),access==="reader"?0:1);
  await button("Print Reports").click();await button("Active Inventory").click();
  assert((await page.evaluate(()=>window.printText)).includes("TENT-005"));
  if(access!=="reader"){await button("Inventory History").click();await page.waitForFunction(()=>!document.querySelector(".qm2-mobile-back").disabled);assert.equal(await outerLabel.textContent(),"Back to Print Reports");await outerBack.click();await button("Active Inventory").waitFor();}
  await back();await back();await home();
  if(access==="reader"){assert((await root.locator(".qm2-status,[role=status]").allTextContents()).join(" ").includes("Read-only inventory summary"));assert.equal(await button("Check Out").count(),0);assert.equal(await button("Return").count(),0);assert.equal(await button("Report a Problem").count(),0);assert.equal((await rpc()).length,0);assert.deepEqual(errors,[]);console.log("PASS mobile read-only access",dark?"dark":"light");await page.close();return;}
  if(adminPanel){assert.equal(await root.locator("#qma-back").count(),1);assert.equal(await button("More").count(),1);await button("Check Out").click();assert.equal(await outerLabel.textContent(),"Back to Quartermaster");await outerBack.click();await home();assert.equal(await page.evaluate(()=>window.qmExits),0);await outerBack.click();assert.equal(await page.evaluate(()=>window.qmExits),1);assert.deepEqual(errors,[]);console.log("PASS mobile admin panel and category access");await page.close();return;}
  await button("View Inventory").click();await root.getByLabel("Search").fill("TENT-001");await button("TENT-001 · Fictional Coleman Tent").click();await root.locator(".qm2-editor").getByRole("button",{name:"Check Out",exact:true}).click();assert.equal(await outerLabel.textContent(),"Back to TENT-001 Details");await outerBack.click();await root.locator(".qm2-editor").getByRole("heading",{name:"TENT-001 · Fictional Coleman Tent"}).waitFor();await root.getByText("Equipment details & more",{exact:true}).click();await root.locator(".qm2-editor").getByRole("button",{name:"History",exact:true}).click();await page.waitForFunction(()=>!document.querySelector(".qm2-mobile-back").disabled);assert.equal(await outerLabel.textContent(),"Back to TENT-001 Details");await outerBack.click();await root.locator(".qm2-editor").getByRole("heading",{name:"TENT-001 · Fictional Coleman Tent"}).waitFor();await outerBack.click();assert.equal(await root.getByLabel("Search").inputValue(),"TENT-001");await back();await home();assert.equal((await rpc()).length,0);
  await button("Check Out").click();assert.equal(await outerLabel.textContent(),"Back to Quartermaster");await outerBack.click();await home();assert.equal(await page.evaluate(()=>window.qmExits),0);
  await button("Check Out").click();
  assert.equal(await root.getByRole("checkbox").count(),2);
  assert(await button("Continue to checkout").isDisabled());
  await root.getByRole("checkbox",{name:"Select TENT-001"}).check();
  await root.getByLabel("Search").fill("TENT-005");
  await root.getByRole("checkbox",{name:"Select TENT-005"}).check();
  assert.equal(await root.locator(".qm2-mobile-selection-bar strong").textContent(),"2 selected");
  await button("Continue to checkout").click();
  assert.equal(await root.locator(".qm2-content").isVisible(),false);
  assert.equal(await outerLabel.textContent(),"Back to Check Out");await outerBack.click();assert.equal((await rpc()).length,0);assert.equal(await page.evaluate(()=>window.qmExits),0);
  assert.equal(await root.locator(".qm2-mobile-selection-bar strong").textContent(),"2 selected");
  await button("Continue to checkout").click();
  await root.getByLabel("Recipient",{exact:true}).selectOption("p");
  await root.getByLabel("Expected return date").fill("2030-12-31");
  await root.locator("form").getByRole("button",{name:"Check Out",exact:true}).click();
  await root.getByText("Check Out completed.",{exact:true}).waitFor();await home();
  const tx=(await rpc())[0];assert.equal(tx.args.p_action,"checkout");assert.deepEqual(tx.args.p_items.map(i=>i.id).sort(),["a","e"]);assert.equal(tx.args.p_fields.recipient_id,"p");
  await button("Return").click();assert.equal(await root.getByRole("checkbox").count(),3);
  await root.getByRole("checkbox",{name:"Select TENT-001"}).check();await button("Continue to return").click();
  await root.getByLabel("Condition",{exact:true}).selectOption("good");
  await root.getByLabel("Needs repair",{exact:true}).check();
  await root.locator("form").getByRole("button",{name:"Return",exact:true}).click();
  await root.getByText("Return completed.",{exact:true}).waitFor();await home();
  const ret=(await rpc())[1];assert.equal(ret.args.p_action,"return");assert.equal(ret.args.p_items[0].id,"a");assert.equal(ret.args.p_items[0].needs_repair,true);
  await button("Report a Problem").click();await button("TENT-005 · Fictional Coleman Tent").click();
  await button("Return damaged equipment").click();assert(await root.getByLabel("Needs repair",{exact:true}).isChecked());assert.equal(await outerLabel.textContent(),"Back to Problem Options");await button("Cancel").click();
  await button("Mark Missing").click();
  await root.getByLabel("Transaction notes",{exact:true}).fill("Fictional missing item");
  await root.locator("form").getByRole("button",{name:"Mark Missing",exact:true}).click();
  await root.getByText("Mark Missing completed.",{exact:true}).waitFor();await home();
  const missing=(await rpc())[2];assert.equal(missing.args.p_action,"missing");assert.equal(missing.args.p_items[0].id,"e");
  await button("Missing equipment: 1").click();await button("TENT-005 · Fictional Coleman Tent").waitFor();await back();
  await button("More").click();await button("Bulk Edit").click();
  await root.getByRole("checkbox",{name:"Select TENT-001"}).check();await button("Continue to bulk edit").click();await root.getByLabel("Change permanent assignment").waitFor();await button("Cancel").click();await back();await back();
  await home();assert.equal(await outerLabel.textContent(),"Back to PLC & Leadership");assert.equal(await page.evaluate(()=>window.qmExits),0);await outerBack.click();assert.equal(await page.evaluate(()=>window.qmExits),1);
  await rootSize();assert.deepEqual(errors,[]);console.log("PASS mobile",dark?"dark":"light",width,"task navigation, multi-item checkout, return, missing, print, permissions, contrast and layout");await page.close();return;
 }
 await root.getByRole("button",{name:"3 Total Equipment"}).waitFor();
 assert.equal(await root.locator(".qm2-stat").count(),5);
 const cards=root.locator(".qm2-dashboard>.qm2-section-card");
 assert.equal(await cards.count(),5);
 const visual=await cards.evaluateAll(nodes=>{
  const rgb=s=>(s.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
  const lum=s=>rgb(s).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,n,i)=>a+n*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  return nodes.map(n=>{const h=n.querySelector(".qm2-section-header"),heading=h.querySelector("h3"),hs=getComputedStyle(h),body=getComputedStyle(n.querySelector(".qm2-section-body")),r=n.getBoundingClientRect();return {header:hs.backgroundColor,body:getComputedStyle(n).backgroundColor,contrast:contrast(getComputedStyle(heading).color,hs.backgroundColor),bodyContrast:contrast(body.color,getComputedStyle(n).backgroundColor),border:parseFloat(getComputedStyle(n).borderLeftWidth),top:r.top,bottom:r.bottom,overflow:n.scrollWidth-n.clientWidth};});
 });
 assert.equal(new Set(visual.map(x=>x.header)).size,5,"distinct section headers");
 for(const c of visual){assert(c.header!==c.body&&c.contrast>=4.5&&c.bodyContrast>=4.5&&c.border>=4&&c.overflow<=2,JSON.stringify(c));}
 if(mobile)for(let i=1;i<visual.length;i++)assert(visual[i].top-visual[i-1].bottom>=12,"mobile card spacing");
 const compact=cards.first().locator(".qm2-compact-link").first();
 assert.equal(await compact.evaluate(n=>getComputedStyle(n).borderTopWidth),"0px");
 if(mobile)assert((await compact.boundingBox()).height>=44,"mobile touch target");
 await compact.click();
 await root.locator(".qm2-editor").getByRole("heading",{name:"TENT-002 · Fictional Coleman Tent"}).waitFor();
 await root.locator(".qm2-editor").getByRole("button",{name:"Close",exact:true}).click();
 await cards.first().getByRole("button",{name:"View all equipment checked out",exact:true}).click();
 await root.getByText("TENT-002",{exact:true}).waitFor();
 await root.getByRole("button",{name:"Overview",exact:true}).click();
 await root.getByRole("button",{name:"1 Available",exact:true}).click();
 await root.getByText("TENT-001",{exact:true}).waitFor();
 assert.equal(await root.locator(".qm2-asset").count(),1);
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Search").fill("TENT-002");
 await root.getByText("TENT-002",{exact:true}).waitFor();
 assert.equal(await root.locator(".qm2-asset").count(),1);
 await root.getByRole("button",{name:"Print",exact:true}).click();
 const printed=await page.evaluate(()=>window.printText);
 assert(printed.includes("TENT-002")&&!printed.includes("TENT-001")&&printed.includes("Fictional Troop"));
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Status",{exact:true}).selectOption("retired");
 assert.equal(await root.locator(".qm2-asset").count(),1);
 assert.equal(await root.locator(".qm2-retired").innerText(),"Retired");
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Status",{exact:true}).selectOption("available");
 await root.getByRole("button",{name:"Check Out",exact:true}).click();
 assert.equal(await outerLabel.textContent(),"Back to Inventory");await outerBack.click();assert.equal(await root.locator(".qm2-editor").isVisible(),false);assert.equal(await root.getByLabel("Status",{exact:true}).inputValue(),"available");assert.equal(await page.evaluate(()=>window.qmExits),0);assert.equal(await page.evaluate(()=>window.qmCalls.filter(c=>c.name==="transact_toolbox_qm_assets").length),0);
 await root.getByRole("button",{name:"Check Out",exact:true}).click();
 await root.getByLabel("Recipient",{exact:true}).selectOption("p");
 await root.getByLabel("Expected return date").fill("2030-12-31");
 await root.locator("form").getByRole("button",{name:"Check Out",exact:true}).click();
 await root.getByText("Check Out completed.",{exact:true}).waitFor();
 const tx=await page.evaluate(()=>window.qmCalls.find(c=>c.name==="transact_toolbox_qm_assets"));
 assert.equal(tx.args.p_items[0].id,"a");assert.equal(tx.args.p_fields.recipient_id,"p");
 await root.getByRole("button",{name:"Overview",exact:true}).click();
 const size=await root.evaluate(n=>({client:n.clientWidth,scroll:n.scrollWidth}));
 assert(size.client>0&&size.scroll<=size.client+2,JSON.stringify(size));
 const badge=await root.locator(".qm2-checked-out").first().evaluate(n=>({color:getComputedStyle(n).color,bg:getComputedStyle(n).backgroundColor}));
 assert.notEqual(badge.color,badge.bg);assert.equal(await outerLabel.textContent(),"Back to PLC & Leadership");await outerBack.click();assert.equal(await page.evaluate(()=>window.qmExits),1);assert.deepEqual(errors,[]);
 console.log("PASS",mobile?"mobile":"desktop",dark?"dark":"light","group filtering, checkout, print, layout");
 await page.close();
}
(async()=>{const b=await chromium.launch({headless:true});try{for(const mobile of [false,true])for(const dark of [false,true])await run(b,mobile,dark);await run(b,true,true,"reader");await run(b,true,false,"admin",true);await run(b,true,false,"manager",false,320);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
