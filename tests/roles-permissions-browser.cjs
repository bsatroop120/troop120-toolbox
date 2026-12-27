"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
async function run(engine,width,mobile,dark){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:850},isMobile:mobile,hasTouch:mobile}),errors=[];
  page.on("pageerror",e=>errors.push(e.message));await page.route("**/*",r=>r.abort());await page.setContent(fixture);
  for(const content of sheets)await page.addStyleTag({content});
  for(const family of ["unit-admin-roles","leadership-permissions","adult-position-permissions","roles-permissions-editor"])await page.addScriptTag({path:"docs/"+activeAsset(family)});
  await page.evaluate(({mobile,dark})=>{
   const el=id=>document.getElementById(id),panel=el("roles-permissions-panel");
   for(let node=panel;node&&node!==document.body;node=node.parentElement)node.hidden=false;
   for(const node of panel.parentElement.children)if(node!==panel&&node.tagName==="SECTION")node.hidden=true;
   el("access-loading").hidden=true;el("main").classList.add("workspace");el("main").inert=false;
   const workspace=el("workspace");for(const node of workspace.querySelectorAll(":scope > aside"))node.hidden=node.id!=="troop-sidebar";
   el("sidebar-heading").hidden=false;el("admin-navigation").hidden=false;el("navigation").hidden=true;el("admin-back").hidden=false;
   for(const node of workspace.parentElement.children)if(node!==workspace&&node.tagName==="SECTION")node.hidden=true;
   document.body.classList.toggle("mobile-basecamp",mobile);document.body.classList.toggle("mobile-admin",mobile);
   document.documentElement.dataset.mobilePreview=String(mobile);document.documentElement.dataset.basecampAppearance=dark?"dark":"light";document.documentElement.dataset.basecampTheme="riverstone";
   const R=window.BasecampUnitRoles,L=window.BasecampLeadershipPermissionModel,A=window.BasecampAdultPositionPermissionModel;
   window.scope={unit:"fictional-unit",actor:"fictional-admin",edit:true};
   window.roles={site_admin:true,can_edit:true,permissions:Object.fromEntries(Object.keys(R.labels).map(k=>[k,true])),history:[{occurred_at:"2026-12-06T10:00:00Z",actor_name:"Test Admin",action:"role.granted.unit_admin",member_name:"Fictional Member"}]};
   window.matrix={revision:2,release_revision:2,enforced:true,matrix:L.defaults(),baseline:L.defaults()};
   window.adult={revision:1,overrides:{},enforced_features:A.enforced};window.calls=[];window.failAdult=false;window.lostAdult=false;
   const rows={members:[{id:"scout-id",display_name:"Fictional Scout",member_type:"youth"},{id:"adult-id",display_name:"Fictional Adult",member_type:"adult"}],member_accounts:[{member_id:"scout-id",profile_id:"scout-profile"},{member_id:"adult-id",profile_id:"adult-profile"}],user_roles:[{profile_id:"scout-profile",role_code:"scout"},{profile_id:"adult-profile",role_code:"leader"}],family_relationships:[]};
   const clone=x=>JSON.parse(JSON.stringify(x));
   const client={from:table=>({select(){return this},eq(k,v){if(k==="unit_id"&&v!==window.scope.unit)throw Error("Wrong unit");return this},order(){return this},limit(){return Promise.resolve({data:rows[table],count:rows[table].length})}}),
    rpc:async(name,args)=>{
     if(args.p_unit_id!==window.scope.unit)throw Error("Wrong unit");window.calls.push({name,args:clone(args)});
     if(name==="get_toolbox_unit_admin_permissions")return {data:clone(window.roles)};
     if(!window.scope.edit)throw Error("Privileged request in delegated view");
     if(name==="get_toolbox_leadership_permission_settings")return {data:clone(window.matrix)};
     if(name==="get_toolbox_adult_position_permissions")return {data:clone(window.adult)};
     if(name==="save_toolbox_leadership_permission_settings"){
      if(args.p_expected_revision!==window.matrix.revision||args.p_expected_release_revision!==window.matrix.release_revision)return {error:"conflict"};
      window.matrix={...window.matrix,revision:window.matrix.revision+1,release_revision:window.matrix.revision+1,matrix:args.p_matrix};return {data:clone(window.matrix)};
     }
     if(name==="save_toolbox_adult_position_permissions"){
      if(window.failAdult)return {error:"temporary failure"};
      if(args.p_expected_revision!==window.adult.revision)return {error:"conflict"};
      window.adult={...window.adult,revision:window.adult.revision+1,overrides:args.p_overrides};
      if(window.lostAdult){window.lostAdult=false;throw Error("reply lost");}
      return {data:clone(window.adult)};
     }
     if(name==="set_toolbox_unit_admin_permission"){
      if(window.roles.permissions[args.p_permission]!==args.p_expected_enabled)return {error:"conflict"};
      window.roles.permissions[args.p_permission]=args.p_enabled;return {};
     }
     if(name==="list_toolbox_scout_consent")return {data:[{decision:"confirmed",currently_linked:true,adult_active:true,scout_active:true}]};
     if(name==="get_toolbox_system_member")return {data:"protected-id"};
     if(name==="get_toolbox_scout_responsibility")return {data:{troop_positions:["historian"],patrol_active:true,patrol_position:"patrol-leader"}};
     if(name==="get_toolbox_adult_positions")return {data:{unit_positions:["scoutmaster"],committee_positions:["equipment"]}};
     throw Error("Unexpected RPC "+name);
    }};
   window.editor=window.createBasecampRolesPermissionsEditor({client,el,getScope:()=>window.scope,getUnitAdminLabel:()=>"Troop Admin",scoutConsentState:r=>r.data?.[0]?.decision||"unavailable"});window.editor.open();
  },{mobile,dark});
  const panel=page.locator("#roles-permissions-panel"),tab=name=>panel.getByRole("button",{name,exact:true}),selection=panel.locator("#rp-selection"),save=panel.locator("#rp-save"),summary=panel.locator("#rp-summary"),field=(role,feature)=>panel.locator('select[data-role="'+role+'"][data-feature="'+feature+'"]');
  await page.waitForFunction(()=>document.querySelector("#rp-selection"));
  assert.equal(await panel.locator("#rp-tabs button").count(),4);
  assert.equal(await save.isDisabled(),true);
  await selection.selectOption("adult-admin");
  assert.equal(await panel.getByText("🔒 Enabled",{exact:true}).count(),1);
  await field("adult-admin","delegation:patrols").selectOption("Disabled");
  await tab("Scout Positions").click();await selection.selectOption("historian");await field("historian","attendance").selectOption("Edit");
  await panel.getByLabel("By Feature",{exact:true}).check();await selection.selectOption("attendance");assert.equal(await field("historian","attendance").inputValue(),"Edit");
  await tab("Adult Positions").click();await selection.selectOption("scoutmaster");
  assert.ok((await panel.locator(".rp-detail").allTextContents()).some(s=>s.includes("Adult Leader:")&&s.includes("Troop Admin:")));
  await field("scoutmaster","attendance").selectOption("View");
  assert.equal(await summary.innerText(),"3 unsaved changes");
  assert.equal(await page.evaluate(()=>window.calls.filter(x=>x.name.startsWith("save_")||x.name.startsWith("set_")).length),0);
  page.once("dialog",d=>d.dismiss());assert.equal(await page.evaluate(()=>window.editor.canLeave("dashboard-panel")),false);
  await page.evaluate(()=>window.failAdult=true);await save.click();
  await page.waitForFunction(()=>document.getElementById("role-permissions-status").textContent.startsWith("Save stopped"));
  assert.equal(await summary.innerText(),"2 unsaved changes");
  await page.evaluate(()=>{window.failAdult=false;window.lostAdult=true;});await save.click();
  await page.waitForFunction(()=>document.getElementById("role-permissions-status").textContent.startsWith("Changes saved"));
  assert.equal(await summary.innerText(),"No unsaved changes");assert.equal(await save.isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.matrix.matrix.historian.attendance),"Edit");
  assert.equal(await page.evaluate(()=>window.adult.overrides["attendance:scoutmaster"]),"View");
  assert.equal(await page.evaluate(()=>window.roles.permissions.patrols),false);
  assert.equal(await page.evaluate(()=>window.calls.filter(x=>x.name==="save_toolbox_leadership_permission_settings").length),1,"verified prior write not repeated");
  await tab("Scout Positions").click();assert.equal(await panel.getByLabel("By Feature",{exact:true}).isChecked(),true);
  await panel.getByLabel("Assigned Positions Only").check();
  await page.waitForFunction(()=>document.querySelectorAll('#rp-editor select[data-feature="attendance"]').length===2);
  assert.equal(await field("historian","attendance").count(),1);assert.equal(await field("scribe","attendance").count(),0);
  await panel.getByLabel("Assigned Positions Only").uncheck();assert.equal(await field("scribe","attendance").count(),1);
  await tab("Permission Preview").click();await panel.getByLabel("Member",{exact:true}).selectOption("scout-id");
  await panel.getByText("Edit — Historian · Own Patrol",{exact:false}).waitFor();
  await panel.getByLabel("Member",{exact:true}).selectOption("adult-id");
  await panel.getByText("View — Adult Leader / Scoutmaster (override)",{exact:false}).waitFor();
  assert.equal(await panel.locator("#rp-editor select[data-feature]").count(),0);
  await tab("Scout Positions").click();await panel.getByLabel("By Position",{exact:true}).check();await selection.selectOption("historian");
  const row=field("historian","attendance").locator("..");assert.ok((await row.innerText()).includes("Customized"));
  await row.getByRole("button",{name:"Reset Attendance",exact:true}).click();assert.equal(await field("historian","attendance").inputValue(),"None");
  page.once("dialog",d=>d.accept());await panel.locator("#rp-cancel").click();assert.equal(await field("historian","attendance").inputValue(),"Edit");
  const overflow=await panel.evaluate(p=>({viewport:innerWidth,document:document.documentElement.scrollWidth,selects:[...p.querySelectorAll(".rp-select")].map(e=>({width:e.getBoundingClientRect().width,wrap:getComputedStyle(e).whiteSpace}))}));
  assert.ok(overflow.document<=overflow.viewport+2,JSON.stringify(overflow));assert.ok(overflow.selects.every(x=>x.wrap==="nowrap"&&x.width<=400),JSON.stringify(overflow));
  await page.evaluate(()=>{window.editor.reset();window.scope={unit:"fictional-unit",actor:"delegated",edit:false};window.roles.site_admin=false;window.roles.can_edit=false;window.calls=[];window.editor.open();});
  await page.waitForFunction(()=>document.querySelector("#rp-selection"));assert.equal(await panel.locator("#rp-tabs button").count(),1);
  await selection.selectOption("adult-admin");assert.equal(await panel.locator("select[data-feature]").count(),0);assert.equal(await save.isDisabled(),true);assert.equal(await page.evaluate(()=>window.calls.length),1);assert.equal(await panel.locator("#role-permissions-history").innerText(),"");
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,1440,false,false);await run(chromium,1440,false,true);await run(chromium,390,true,true);if(process.platform!=="win32")await run(webkit,320,true,false);else await run(chromium,320,true,false);console.log("PASS: unified permission drafts, scoped writes, failure recovery, roster filter, read-only preview and compact responsive layout.");})().catch(e=>{console.error(e);process.exitCode=1;});
