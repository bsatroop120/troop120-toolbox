"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium,webkit}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const start=app.indexOf("  async function loadRolePermissions(){"),end=app.indexOf("  function roleSelector(",start);
assert.ok(start>=0&&end>start);
const source=app.slice(start,end);
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const sheets=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
async function run(engine,width,mobile,dark){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width,height:850},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent(fixture);
  for(const content of sheets)await page.addStyleTag({content});
  await page.addScriptTag({path:"docs/"+activeAsset("unit-admin-roles")});
  await page.evaluate(({mobile,dark,source})=>{
   const el=id=>document.getElementById(id),panel=el("roles-permissions-panel");
   for(let node=panel;node&&node!==document.body;node=node.parentElement)node.hidden=false;
   for(const node of panel.parentElement.children)if(node!==panel&&node.tagName==="SECTION")node.hidden=true;
   el("access-loading").hidden=true;
   // Match the real openPanel(...,"admin") workspace instead of a signed-out
   // fixture with the sidebar hidden and its centered access-panel layout.
   el("main").classList.add("workspace"); // Set by render(session) in the real app.
   el("main").inert=false;
   const workspace=el("workspace");
   for(const node of workspace.querySelectorAll(":scope > aside"))node.hidden=node.id!=="troop-sidebar";
   el("sidebar-heading").hidden=false;el("admin-navigation").hidden=false;
   el("navigation").hidden=true;el("admin-back").hidden=false;
   for(const node of workspace.parentElement.children)if(node!==workspace&&node.tagName==="SECTION")node.hidden=true;
   document.body.classList.toggle("mobile-basecamp",mobile);document.body.classList.toggle("mobile-admin",mobile);
   document.documentElement.dataset.mobilePreview=String(mobile);
   document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
   document.documentElement.dataset.basecampTheme="riverstone";
   const roleModel=window.BasecampUnitRoles;
   const adminUnit="fictional-unit",generation=1,unitAdminLabel="Troop Admin";
   let rolePermissionState={};
   window.fixtureState={site_admin:true,can_edit:true,permissions:Object.fromEntries(Object.keys(roleModel.labels).map(k=>[k,true])),history:[{occurred_at:"2026-12-06T10:00:00Z",actor_name:"Test Admin",action:"role.granted.unit_admin",member_name:"Fictional Member"}]};
   window.calls=[];
   const client={rpc:async(name,args)=>{
    window.calls.push({name,args});
    if(name==="get_toolbox_unit_admin_permissions")return {data:JSON.parse(JSON.stringify(window.fixtureState)),error:null};
    if(name==="set_toolbox_unit_admin_permission"){window.fixtureState.permissions[args.p_permission]=args.p_enabled;return {error:null};}
    throw Error("Unexpected RPC "+name);
   }};
   eval(source+"\nwindow.reloadRoles=loadRolePermissions;");
  },{mobile,dark,source});
  await page.evaluate(()=>window.reloadRoles());
  const panel=page.locator("#roles-permissions-panel"),labels=panel.locator("label.check"),checks=labels.locator("input");
  assert.equal(await labels.count(),11);assert.equal(await checks.first().isDisabled(),true);assert.equal(await checks.nth(1).isEnabled(),true);
  assert.equal(await panel.locator("#role-permissions-list>div.manage-card>h3").count(),6);
  const layout=await panel.evaluate(p=>{
   const q=s=>p.querySelector(s),b=e=>e.getBoundingClientRect();
   const first=q("#role-permissions-list>.manage-card"),second=q("#role-permissions-list>section.manage-card");
   const labels=[...p.querySelectorAll("label.check")];
   return {viewport:innerWidth,documentWidth:document.documentElement.scrollWidth,panelWidth:b(p).width,refresh:b(q("#role-permissions-refresh")).width,
    titleSize:parseFloat(getComputedStyle(q("#role-permissions-title")).fontSize),cards:{first:{top:b(first).top,left:b(first).left,right:b(first).right},second:{top:b(second).top,left:b(second).left,right:b(second).right}},
    rows:labels.map(l=>{const c=l.querySelector("input"),r=b(l),cr=b(c),range=document.createRange();range.selectNode(l.lastChild);const tr=range.getBoundingClientRect();return {checkbox:cr.width,deltaY:Math.abs(cr.top+cr.height/2-r.top-r.height/2),right:Math.abs(r.right-cr.right),textLeft:tr.left-r.left,textRight:tr.right,checkboxLeft:cr.left,height:r.height,font:parseFloat(getComputedStyle(l).fontSize)}})};
  });
  assert.ok(layout.refresh<150&&layout.titleSize>=20,JSON.stringify(layout));
  assert.ok(layout.documentWidth<=layout.viewport+2,JSON.stringify(layout));
  for(const row of layout.rows){assert.ok(row.checkbox>=18&&row.checkbox<=21&&row.deltaY<=2&&row.right<=2&&row.textLeft>=-2&&row.textRight<=row.checkboxLeft&&row.height>=42&&row.font>=13,JSON.stringify(row));}
  if(width>=1200){assert.ok(layout.panelWidth>=716,JSON.stringify(layout));assert.ok(Math.abs(layout.cards.first.top-layout.cards.second.top)<2&&layout.cards.second.left>=layout.cards.first.right,JSON.stringify(layout.cards));}
  else assert.ok(layout.cards.second.top>layout.cards.first.top,JSON.stringify(layout.cards));
  // The native label remains clickable, confirmation retains existing behavior,
  // and the same original RPC is called with the expected optimistic version.
  page.once("dialog",d=>d.dismiss());await labels.nth(1).click();assert.equal(await checks.nth(1).isChecked(),true);
  page.once("dialog",d=>d.accept());await labels.nth(1).click();
  await page.waitForFunction(()=>window.calls.some(x=>x.name==="set_toolbox_unit_admin_permission"));
  await page.waitForFunction(()=>document.getElementById("role-permissions-status").textContent.startsWith("Permissions loaded"));
  assert.equal(await checks.nth(1).isChecked(),false);
  const call=await page.evaluate(()=>window.calls.find(x=>x.name==="set_toolbox_unit_admin_permission"));
  assert.deepEqual(call.args,{p_unit_id:"fictional-unit",p_permission:"patrols",p_expected_enabled:true,p_enabled:false});
  await page.evaluate(()=>{window.fixtureState.site_admin=false;window.fixtureState.can_edit=false;return window.reloadRoles();});
  assert.equal(await panel.locator("input:disabled").count(),11);
  assert.equal(await panel.locator("#role-permissions-history").innerText(),"");
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,1440,false,false);await run(chromium,1440,false,true);await run(chromium,390,true,true);await run(webkit,320,true,false);console.log("PASS: existing Roles & Permissions layout, native checkbox interactions, read-only controls, desktop/mobile, light/dark.");})().catch(e=>{console.error(e);process.exitCode=1;});
