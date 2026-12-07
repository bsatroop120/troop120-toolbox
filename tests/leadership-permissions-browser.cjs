"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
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
   window.rpcCalls=[];window.serverState={revision:0,matrix:null,enforced:false};window.releaseRevision=0;
   const features=["reports","plc-agendas","plc-minutes","committee-minutes","attendance","quartermaster","meeting-plans","announcements"];
   const releaseState=()=>({active:window.releaseRevision>0,defaults_revision:window.serverState.revision,release_revision:window.releaseRevision,enabled_features:window.releaseRevision?features:[]});
   window.lp=window.createBasecampLeadershipPermissionsDraft({el,getScope:()=>window.scope,getUnitAdminLabel:()=>window.unitAdminLabel,client:{rpc:async(name,args)=>{
     window.rpcCalls.push({name,args});
     if(name==="get_toolbox_leadership_permission_defaults")return {data:window.serverState};
     if(name==="get_toolbox_leadership_permission_release")return {data:releaseState()};
     if(name==="set_toolbox_leadership_permission_release"){
       if(args.p_expected_defaults_revision!==window.serverState.revision||args.p_expected_release_revision!==window.releaseRevision)return {error:{message:"stale"}};
       window.releaseRevision=args.p_activate?window.serverState.revision:0;window.serverState.enforced=window.releaseRevision===window.serverState.revision&&window.releaseRevision>0;return {data:releaseState()};
     }
     if(name==="save_toolbox_leadership_permission_defaults"){
       if(args.p_expected_revision!==window.serverState.revision)return {error:{message:"stale"}};
       window.serverState={revision:window.serverState.revision+1,matrix:JSON.parse(JSON.stringify(args.p_matrix)),enforced:false};return {data:window.serverState};
     }
     throw Error("Unexpected RPC");
   }}});
   assertOpen();
   function assertOpen(){if(!window.lp.open())throw Error("Draft did not open");}
  },{mobile,dark});
  const panel=page.locator("#leadership-permissions-panel"),scroller=page.locator("#lp-scroll");
  const pick=(role,feature)=>panel.locator('select[data-role="'+role+'"][data-feature="'+feature+'"]');
  assert.equal(await panel.locator("select").count(),168);
  assert.equal(await panel.locator("thead th").count(),9);
  assert.equal(await panel.locator("tbody th").count(),21);
  assert.equal(await panel.locator("tbody th").first().textContent(),"Troop Admin");
  assert.equal(await pick("adult-admin","reports").getAttribute("aria-label"),"Troop Admin – Leadership Reports");
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  assert.equal(await pick("parent","attendance").inputValue(),"Inherit – View Only");
  assert.equal(await pick("senior-patrol-leader","reports").inputValue(),"View All + Own");
  assert.equal(await panel.locator("#lp-save").isDisabled(),true);
  await pick("adult-leader","plc-minutes").selectOption("View");
  assert.equal(await panel.locator("#lp-save").isEnabled(),true);
  await panel.locator("#lp-cancel").click();assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  await pick("adult-leader","plc-minutes").selectOption("View");await panel.locator("#lp-save").click();
  assert.match(await panel.locator("#lp-status").textContent(),/No live permissions have changed/);
  await page.evaluate(()=>{window.lp.reset();window.lp.open();});
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View");
  await panel.locator("#lp-reset").click();assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  assert.equal(await panel.locator("#lp-save").isEnabled(),true);
  await panel.locator("#lp-cancel").click();assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View");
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
   assert.equal(await panel.locator("tbody th").first().textContent(),label);
   assert.equal(await pick("adult-admin","reports").getAttribute("aria-label"),label+" – Leadership Reports");
   assert.equal(await pick("adult-admin","plc-minutes").inputValue(),"Manage");
   assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View","Renaming must preserve the saved draft");
  }
  await page.evaluate(()=>{window.lp.reset();window.scope={unit:"fictional-unit",actor:"other-admin"};window.lp.open();});
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit");
  await pick("scribe","attendance").selectOption("View");await panel.locator("#lp-save").click();
  // Preserve a preexisting local draft; stage exactly what is displayed, including unsaved changes.
  await page.evaluate(()=>{window.lp.reset();window.scope={unit:"fictional-unit",actor:"fictional-admin"};window.lp.open();});
  await page.waitForFunction(()=>!document.getElementById("lp-stage").disabled);
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View");
  await pick("quartermaster","quartermaster").selectOption("Edit");
  const captured=await panel.locator("select").evaluateAll(items=>Object.fromEntries([...new Set(items.map(s=>s.dataset.role))].map(r=>[r,Object.fromEntries(items.filter(s=>s.dataset.role===r).map(s=>[s.dataset.feature,s.value]))])));
  page.once("dialog",d=>d.accept());await panel.locator("#lp-stage").click();
  await page.waitForFunction(()=>window.serverState.revision===1&&document.getElementById("lp-shared-status").textContent.includes("Revision 1"));
  assert.deepEqual(await page.evaluate(()=>window.serverState.matrix),captured);
  assert.equal(await panel.locator("#lp-stage").isDisabled(),true);
  await page.evaluate(()=>{window.lp.reset();window.scope={unit:"fictional-unit",actor:"other-admin"};window.lp.open();});
  await page.waitForFunction(()=>!document.getElementById("lp-load-shared").disabled);
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"Edit","Do not silently overwrite local drafts");
  assert.equal(await pick("scribe","attendance").inputValue(),"View");
  page.once("dialog",d=>d.accept());await panel.locator("#lp-load-shared").click();
  assert.equal(await pick("quartermaster","quartermaster").inputValue(),"Edit");
  await page.evaluate(()=>{window.lp.reset();window.scope={unit:"fictional-unit",actor:"new-admin"};window.lp.open();});
  await page.waitForFunction(()=>!document.getElementById("lp-load-shared").disabled);
  assert.equal(await pick("adult-leader","plc-minutes").inputValue(),"View","New browser draft begins with the shared unit baseline");
  assert.equal(await pick("quartermaster","quartermaster").inputValue(),"Edit");
  await page.waitForFunction(()=>!document.getElementById("lp-activate").disabled);
  await pick("scribe","attendance").selectOption("View");
  assert.equal(await panel.locator("#lp-activate").isDisabled(),true,"Unsaved displayed matrix cannot be activated");
  await panel.locator("#lp-cancel").click();
  page.once("dialog",d=>d.accept());await panel.locator("#lp-activate").click();
  await page.waitForFunction(()=>window.releaseRevision===1&&document.getElementById("lp-release-label").textContent==="Active · Revision 1");
  assert.equal(await panel.locator("#lp-activate").isDisabled(),true);
  assert.deepEqual(await page.evaluate(()=>window.rpcCalls.filter(c=>c.name==="set_toolbox_leadership_permission_release").at(-1).args),{p_unit_id:"fictional-unit",p_expected_defaults_revision:1,p_expected_release_revision:0,p_activate:true});
  await pick("scribe","attendance").selectOption("View");
  page.once("dialog",d=>d.accept());await panel.locator("#lp-stage").click();
  await page.waitForFunction(()=>window.serverState.revision===2&&window.releaseRevision===1&&!document.getElementById("lp-activate").disabled);
  assert.match(await panel.locator("#lp-release-status").textContent(),/revision 2 is not yet applied/);
  page.once("dialog",d=>d.accept());await panel.locator("#lp-activate").click();
  await page.waitForFunction(()=>window.releaseRevision===2&&document.getElementById("lp-release-label").textContent==="Active · Revision 2");
  page.once("dialog",d=>d.accept());await panel.locator("#lp-rollback").click();
  await page.waitForFunction(()=>window.releaseRevision===0&&document.getElementById("lp-release-label").textContent==="Not activated");
  assert.equal(await page.evaluate(()=>window.serverState.revision),2,"Rollback retains saved unit defaults");
  await page.evaluate(()=>{window.scope=null;window.lp.reset();window.lp.open();});
  assert.equal(await panel.locator("select").count(),0);
  assert.equal(await panel.locator("#lp-save").isDisabled(),true);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,1440,false,false);await run(chromium,390,true,true);await run(webkit,320,true,false);console.log("Leadership Permissions draft: desktop and mobile sticky grid, defaults, save, cancel and scope passed.");})().catch(e=>{console.error(e);process.exitCode=1;});
