"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8").replace('<section id="roles-permissions-panel"', fs.readFileSync("tests/fixtures/legacy-leadership-permissions.html","utf8")+'<section id="roles-permissions-panel"');
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(f=>f.endsWith(".css")).map(f=>fs.readFileSync(path.join("docs",f),"utf8"));
async function run(engine,width,mobile,dark){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:800},isMobile:mobile,hasTouch:mobile,colorScheme:dark?"dark":"light"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());await page.route("https://lp-fixture.invalid/",r=>r.fulfill({status:200,contentType:"text/html",body:fixture}));await page.goto("https://lp-fixture.invalid/");
  for(const content of styles)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("leadership-permissions")});
  await page.evaluate(({mobile,dark})=>{
   const el=id=>document.getElementById(id),panel=el("leadership-permissions-panel");
   for(let node=panel;node&&node!==document.body;node=node.parentElement)node.hidden=false;
   el("access-loading").hidden=true;
   document.body.classList.toggle("mobile-basecamp",mobile);document.documentElement.dataset.mobilePreview=String(mobile);document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
   for(const node of panel.parentElement.children)if(node!==panel&&node.tagName==="SECTION")node.hidden=true;
   window.scope={unit:"fictional-unit",actor:"fictional-admin"};
   window.unitAdminLabel="Troop Admin";
   // A previously customized saved baseline differs from factory values.
   const features=["reports","plc-agendas","plc-minutes","committee-minutes","attendance","quartermaster","meeting-plans","announcements"];
   const rows=["adult-admin","adult-leader","parent","senior-patrol-leader","assistant-senior-patrol-leader","junior-assistant-scoutmaster","patrol-leader","assistant-patrol-leader","troop-guide","quartermaster","scribe","historian","librarian","instructor","chaplain-aide","den-chief","outdoor-ethics","webmaster","bugler","oa-representative","troop-member"];
   const matrix=Object.fromEntries(rows.map(r=>[r,Object.fromEntries(features.map(f=>[f,"None"]))]));
   matrix["adult-admin"]["plc-minutes"]="Manage";matrix["adult-admin"].reports="View All";
   matrix["adult-leader"]["plc-minutes"]="View";matrix.parent.attendance="Inherit – View Only";
   matrix["senior-patrol-leader"].reports="View All + Own";matrix.quartermaster.quartermaster="Edit";
   window.rpcCalls=[];window.serverState={revision:1,release_revision:1,matrix,baseline:JSON.parse(JSON.stringify(matrix)),enforced:true};
   // A stale browser draft must not override server settings.
   try{localStorage.setItem("basecamp:leadership-permissions:draft:v1:fictional-unit:fictional-admin",JSON.stringify({...matrix,"adult-leader":{...matrix["adult-leader"],"plc-minutes":"Edit"}}));}catch{}
   window.lp=window.createBasecampLeadershipPermissionsDraft({el,getScope:()=>window.scope,getUnitAdminLabel:()=>window.unitAdminLabel,client:{rpc:async(name,args)=>{
     window.rpcCalls.push({name,args});
     if(name==="get_toolbox_leadership_permission_settings")return {data:JSON.parse(JSON.stringify(window.serverState))};
     if(name==="save_toolbox_leadership_permission_settings"){
       if(window.failSave||args.p_expected_revision!==window.serverState.revision||args.p_expected_release_revision!==window.serverState.release_revision)return {error:{message:"stale"}};
       const next=window.serverState.revision+(JSON.stringify(window.serverState.matrix)===JSON.stringify(args.p_matrix)?0:1);
       window.serverState={revision:next,release_revision:next,matrix:JSON.parse(JSON.stringify(args.p_matrix)),baseline:window.serverState.baseline||JSON.parse(JSON.stringify(args.p_matrix)),enforced:true};
       return {data:JSON.parse(JSON.stringify(window.serverState))};
     }
     throw Error("Unexpected RPC");
   }}});
   if(!window.lp.open())throw Error("Permissions did not open");
  },{mobile,dark});
  const panel=page.locator("#leadership-permissions-panel"),scroller=page.locator("#lp-scroll");
  const pick=(role,feature)=>panel.locator('select[data-role="'+role+'"][data-feature="'+feature+'"]');
  await page.waitForFunction(()=>document.getElementById("lp-release-label").textContent==="Enforced");
  assert.equal(await panel.locator("select[data-role][data-feature]").count(),189);
  assert.equal(await panel.locator("thead th").count(),10);
  assert.equal(await panel.locator("tbody th").count(),21);
  assert.equal(await panel.locator("tbody th").first().textContent(),"Troop Admin");
  assert.equal(await pick("adult-admin","reports").getAttribute("aria-label"),"Troop Admin – Leadership Reports");
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View","Use the saved server values, not factory or browser draft");
  assert.equal(await pick("parent","attendance").inputValue(),"Inherit – View Only");
  assert.equal(await pick("senior-patrol-leader","reports").inputValue(),"View All + Own");
  assert.equal(await pick("quartermaster","quartermaster").inputValue(),"Edit");
  assert.equal(await pick("instructor","advancement-planning").inputValue(),"View");
  assert.equal(await pick("parent","advancement-planning").inputValue(),"None");
  assert.equal(await panel.locator("#lp-save").textContent(),"Save Changes");
  assert.equal(await panel.locator("#lp-save").isDisabled(),true);
  assert.equal(await panel.locator("#lp-reset").isDisabled(),true);
  for(const id of ["lp-stage","lp-load-shared","lp-activate","lp-rollback"])assert.equal(await panel.locator("#"+id).count(),0);
  const colors=()=>panel.locator("select[data-role][data-feature]").evaluateAll(items=>[...new Set(items.map(e=>{const c=getComputedStyle(e);return [c.backgroundColor,c.color,c.borderColor].join("|")}))]);
  assert.equal((await colors()).length,1,"All 189 saved fields use the same colors");
  await pick("adult-leader","plc-minutes").selectOption("Edit");
  assert.equal(await panel.locator("#lp-save").isEnabled(),true);
  await panel.locator("#lp-cancel").click();assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View");
  await pick("adult-leader","plc-minutes").selectOption("Edit");
  await panel.locator("#lp-save").click();
  await page.waitForFunction(()=>document.getElementById("lp-status").textContent.includes("Permissions are in effect"));
  assert.equal(await page.evaluate(()=>window.serverState.release_revision),2);
  assert.deepEqual(await page.evaluate(()=>window.rpcCalls.filter(c=>c.name==="save_toolbox_leadership_permission_settings").map(c=>[c.args.p_expected_revision,c.args.p_expected_release_revision])),[[1,1]]);
  assert.equal((await colors()).length,1,"Saved changes do not introduce different colors");
  await page.evaluate(()=>{window.lp.reset();window.lp.open();});
  await page.waitForFunction(()=>document.getElementById("lp-release-label").textContent==="Enforced");
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  await panel.locator("#lp-reset").click();
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View","Reset restores the original approved unit baseline");
  assert.equal(await pick("quartermaster","quartermaster").inputValue(),"Edit","Reset does not restore built-in sample settings");
  assert.equal(await page.evaluate(()=>window.serverState.revision),2,"Reset does not modify production until saved");
  assert.equal(await panel.locator("#lp-save").isEnabled(),true);
  await panel.locator("#lp-cancel").click();assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  const geometry=await scroller.evaluate(e=>{
   e.scrollTop=450;e.scrollLeft=340;
   const r=e.getBoundingClientRect(),header=e.querySelector("thead th").getBoundingClientRect();
   const rows=[...e.querySelectorAll("tbody th")],visible=rows.find(th=>{const b=th.getBoundingClientRect();return b.top>r.top+80&&b.bottom<r.bottom;});
   const role=visible?.getBoundingClientRect();
   return {top:header.top-r.top,left:header.left-r.left,roleLeft:role?role.left-r.left:null,scrollTop:e.scrollTop,scrollLeft:e.scrollLeft,gridWidth:r.width,screen:innerWidth,documentWidth:document.documentElement.scrollWidth,headerStyle:getComputedStyle(e.querySelector("thead th")).position};
  });
  assert.ok(geometry.scrollTop>0&&geometry.scrollLeft>0,JSON.stringify(geometry));
  assert.equal(geometry.headerStyle,"sticky");
  assert.ok(Math.abs(geometry.top)<=2&&Math.abs(geometry.left)<=2&&geometry.roleLeft!==null&&Math.abs(geometry.roleLeft)<=2,JSON.stringify(geometry));
  assert.ok(geometry.gridWidth<=geometry.screen+1&&geometry.documentWidth<=geometry.screen+2,JSON.stringify(geometry));
  for(const label of ["Pack Admin","Crew Admin","Ship Admin","Unit Admin","Troop Admin"]){
   await page.evaluate(label=>{window.lp.reset();window.unitAdminLabel=label;window.lp.open();},label);
   await page.waitForFunction(()=>document.getElementById("lp-release-label").textContent==="Enforced");
   assert.equal(await panel.locator("tbody th").first().textContent(),label);
   assert.equal(await pick("adult-admin","reports").getAttribute("aria-label"),label+" – Leadership Reports");
   assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  }
  await page.evaluate(()=>{window.lp.reset();window.scope={unit:"fictional-unit",actor:"other-admin"};window.lp.open();});
  await page.waitForFunction(()=>document.getElementById("lp-release-label").textContent==="Enforced");
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit","All administrators use the saved unit matrix");
  // Existing inactive saved settings may be applied using the same Save Changes button, without edits.
  await page.evaluate(()=>{window.lp.reset();window.serverState.enforced=false;window.serverState.release_revision=0;window.lp.open();});
  await page.waitForFunction(()=>!document.getElementById("lp-save").disabled);
  await panel.locator("#lp-save").click();
  await page.waitForFunction(()=>document.getElementById("lp-status").textContent.includes("Permissions are in effect"));
  assert.equal(await page.evaluate(()=>window.serverState.release_revision),2);
  // A failed or unverified save never reports that permissions were applied.
  await page.evaluate(()=>{window.failSave=true;});
  await pick("adult-leader","plc-minutes").selectOption("View");await panel.locator("#lp-save").click();
  await page.waitForFunction(()=>document.getElementById("lp-status").textContent.includes("Save not verified"));
  assert.equal(await page.evaluate(()=>window.serverState.revision),2);
  assert.equal(await panel.locator("#lp-save").isDisabled(),true);
  await page.evaluate(()=>{window.scope=null;window.lp.reset();window.lp.open();});
  assert.equal(await panel.locator("select[data-role][data-feature]").count(),0);
  assert.equal(await panel.locator("#lp-save").isDisabled(),true);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,1440,false,false);await run(chromium,390,true,true);await run(webkit,320,true,false);console.log("Leadership Permissions: uniform fields, saved baseline, atomic save, cancel and scope passed.");})().catch(e=>{console.error(e);process.exitCode=1;});
