"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const block=(start,end)=>{const a=app.indexOf(start),b=app.indexOf(end,a);assert.ok(a>=0&&b>a);return app.slice(a,b)};
const inactiveCode=block("  function renderInactiveAdults(","  function renderDirectory(");
const code=block("  function closeManage()","  function clearDirectory(")+block("  function requestManageClose()","  function requestState(")+block("  function roleSelector(","  function requestItem(")+block("  function memberRoleReference(","  async function deleteMemberWithCleanup(")+block("  async function changeMember(","  async function review(");
const css=linkedAssets(html).filter(p=>p.endsWith(".css")).map(p=>fs.readFileSync(path.join("docs",p),"utf8"));
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,600,541,540,390,320])for(const mode of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:850}});
  await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,""));
  for(const content of css)await page.addStyleTag({content});
  await page.evaluate(({code,inactiveCode,mode})=>{
    document.documentElement.dataset.basecampAppearance=mode;
    const el=id=>document.getElementById(id),generation=1,adminUnit="fictional-unit";
    // Match the signed-in Administration route before opening its nested dialog.
    // An open native dialog cannot render inside a display:none ancestor.
    for(let node=el("manage-dialog").parentElement;node;node=node.parentElement){
      node.hidden=false;node.inert=false;
    }
    let adminLoaded=true,adminBusy=false,siteAdminMode=true,confirmResult=true,fail=false;
    const unitAdminLabel="Troop Admin",canAssignUnitAdmin=()=>siteAdminMode,canDelegate=()=>siteAdminMode;
    const directoryAdminProtectionAvailable=true,directoryAdminProtectionReady=true,directoryLinked=new Set(["fictional-member"]),directoryConsent=new Map();
    const label=code=>({admin:"Site Admin",unit_admin:"Troop Admin",leader:"Adult Leader",parent:"Parent / Guardian",scout:"Scout"}[code]||code);
    const eligibleScout=()=>false,eligibleParent=()=>true,adultPositions={control:()=>document.createElement("div")};
    const message=(id,text,error=false)=>{el("manage-message").textContent=text;el("manage-message").dataset.error=String(error)};
    const setAdminBusy=value=>{adminBusy=value};
    const calls=[],confirms=[];
    let inactiveAdultFamiliesExpanded=false;const directoryMemberMap=new Map(),familyLinks=()=>[],managed=[];
    const openManage=row=>managed.push(row.member.id);
    const renderInactiveAdultsTestFn=eval(inactiveCode+"\nrenderInactiveAdults;");
    window.confirm=text=>{confirms.push(text);return confirmResult};
    window.BasecampPeriods={formatDay:s=>s,easternToday:()=>"2026-12-31"};
    const client={rpc:async(fn,args)=>{if(fn==="get_toolbox_member_join_details")return {data:{bsa_id:"9999912345",effective_joined_on:"2026-10-01",manual_joined_on:"2026-10-01",imported_joined_on:"2025-05-01"},error:null};calls.push({fn,args});return fail?{error:{message:"Denied"}}:{error:null}}};
    const loadAdmin=async()=>{el("manage-dialog").close();el("manage-content").replaceChildren();return true;};
    const member={id:"fictional-member",display_name:"Fictional Adult",member_type:"adult",active:true};
    const buildRolePanel=eval(code+"\nmemberTools;");
    window.__roleTest={calls,confirms,managed,setConfirm:v=>{confirmResult=v},setFail:v=>{fail=v},mountDetails(){siteAdminMode=true;fail=false;calls.length=0;const tools=buildRolePanel(member,["leader"],{self:false,permanent:false,profileId:"fictional-account"},1);el("manage-content").replaceChildren(tools.settings);if(!el("manage-dialog").open)el("manage-dialog").showModal();},renderInactiveAdults(){renderInactiveAdultsTestFn([{name:"Fictional Inactive Adult",email:"adult@example.invalid",profileId:"fictional-account",roles:["leader","parent"],member:{id:"inactive-adult",display_name:"Fictional Inactive Adult",member_type:"adult",active:false}}],el("inactive-adult-directory"));},mount(roles=["leader"],self=false,site=true){
       siteAdminMode=site;const tools=buildRolePanel(member,roles,{self,permanent:false,profileId:"fictional-account"},1);
       el("manage-content").replaceChildren(tools.roles);if(!el("manage-dialog").open)el("manage-dialog").showModal();
       return tools.roleDraft.hasPending();
    }};
    window.__roleTest.renderInactiveAdults();
  },{code,inactiveCode,mode});
  const panel=page.locator(".member-role-panel"),select=panel.locator("select"),assign=panel.getByRole("button",{name:"Assign selected role"}),save=panel.getByRole("button",{name:"Save",exact:true}),cancel=panel.getByRole("button",{name:"Cancel change"});
  const inactive=page.locator("#inactive-adult-directory");
  const inactiveToggle=inactive.getByRole("button",{name:"Inactive Adults (1)"});
  assert.equal(await inactive.isVisible(),true);assert.equal(await inactiveToggle.getAttribute("aria-expanded"),"false");
  assert.equal(await inactive.locator(".family-directory-grid").isHidden(),true);
  await inactiveToggle.click();assert.equal(await inactiveToggle.getAttribute("aria-expanded"),"true");
  assert.equal(await inactive.locator(".family-directory-grid").isVisible(),true);
  assert.equal(await inactive.getByText("Fictional Inactive Adult",{exact:true}).count(),1);
  await inactive.getByRole("button",{name:"Manage Fictional Inactive Adult"}).click();
  assert.deepEqual(await page.evaluate(()=>window.__roleTest.managed),["inactive-adult"]);
  await page.evaluate(()=>window.__roleTest.mount());
  await panel.waitFor({state:"visible"});assert.deepEqual(await panel.locator("dt").allTextContents(),["Site Admin","Troop Admin","Adult Leader","Parent / Guardian","Scout"]);
  assert.deepEqual(await panel.locator("dd").allTextContents(),[
    "Highest level of authority. Responsible for system configuration, security, integrations, database management and application-wide settings. Very few people should have this role.",
    "Responsible for day-to-day administration of the troop. Manages members, account approvals, patrols, permissions, events, announcements and troop-specific settings.",
    "Manages troop activities, attendance, trip planning, advancement visibility, reports and other assigned responsibilities.",
    "Access to linked Scouts, advancement, events, RSVP, resources, posts and authorized chats.",
    "Access to personal advancement, patrol activities, events, leadership responsibilities, resources and authorized communications."
  ]);assert.equal(await select.evaluate(e=>e.getBoundingClientRect().width<=245),true);
  const positions=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const row=r(".member-role-actions"),a=r(".member-role-assign"),s=r(".member-role-save");return{rowRight:row.right,saveRight:s.right,aBottom:a.bottom,sBottom:s.bottom}});
  assert.ok(Math.abs(positions.aBottom-positions.sBottom)<3,"Save aligned with Assign");
  assert.ok(Math.abs(positions.rowRight-positions.saveRight)<3,"Save at far right");
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1),"No horizontal overflow");
  assert.ok(await save.isDisabled());await select.selectOption("unit_admin");await assign.click();
  assert.equal(await page.evaluate(()=>window.__roleTest.calls.length),0,"Assignment staged only");
  assert.ok(await panel.locator(".member-role-status").textContent().then(s=>s.includes("Unsaved change: Assign Troop Admin")));
  assert.ok(await assign.isDisabled());assert.ok(await save.isEnabled());
  await page.evaluate(()=>window.__roleTest.setConfirm(false));await save.click();
  assert.equal(await page.evaluate(()=>window.__roleTest.calls.length),0,"Cancelled confirmation makes no RPC");assert.ok(await save.isEnabled());
  await page.locator("#manage-close").click();
  assert.ok(await panel.isVisible(),"Reject discarding a staged role change when closing");
  assert.ok(await save.isEnabled());
  await page.keyboard.press("Escape");
  assert.ok(await panel.isVisible(),"Reject discarding with Escape");
  await page.evaluate(()=>window.__roleTest.setConfirm(true));
  await page.locator("#manage-close").click();
  assert.equal(await page.evaluate(()=>document.getElementById("manage-dialog").open),false);
  assert.equal(await page.evaluate(()=>window.__roleTest.calls.length),0,"Discarding on close makes no RPC");
  await page.evaluate(()=>window.__roleTest.mount());
  await select.selectOption("unit_admin");await assign.click();
  await cancel.click();assert.ok(await save.isDisabled());
  await select.selectOption("unit_admin");await assign.click();await page.evaluate(()=>window.__roleTest.setConfirm(true));await save.click();
  await page.waitForFunction(()=>window.__roleTest.calls.length===1);
  assert.deepEqual(await page.evaluate(()=>window.__roleTest.calls[0]),{fn:"set_toolbox_unit_admin_role",args:{p_unit_id:"fictional-unit",p_member_id:"fictional-member",p_grant:true}});
  await page.waitForFunction(()=>!document.getElementById("manage-dialog").open);
  await page.evaluate(()=>window.__roleTest.mount(["leader","unit_admin"]));
  await panel.getByRole("button",{name:"Revoke Troop Admin role"}).click();assert.equal(await page.evaluate(()=>window.__roleTest.calls.length),1);
  await page.evaluate(()=>window.__roleTest.setFail(true));await save.click();await page.waitForFunction(()=>document.getElementById("manage-message").dataset.error==="true");
  assert.equal(await page.evaluate(()=>window.__roleTest.calls.length),2);assert.ok(await panel.locator(".member-role-status").textContent().then(s=>s.includes("Unsaved change: Revoke Troop Admin")));
  await cancel.click();await page.evaluate(()=>window.__roleTest.mount(["admin"],true,true));assert.equal(await panel.locator("dt").count(),5);assert.equal(await panel.getByRole("button",{name:"Save",exact:true}).count(),0);
  await page.evaluate(()=>window.__roleTest.mount(["leader","unit_admin"],false,false));
  assert.equal(await panel.getByRole("button",{name:"Save",exact:true}).count(),0);
  assert.equal(await panel.locator("select").count(),0);
  assert.ok((await panel.textContent()).includes("Site Admin must manage this administrator"));
  await page.evaluate(()=>window.__roleTest.mount(["leader"],false,false));assert.equal(await panel.locator('option[value="admin"],option[value="unit_admin"]').count(),0);
  await page.evaluate(()=>window.__roleTest.mountDetails());
  const details=page.locator(".member-join-details");
  await details.getByText("Scoutbook: 2025-05-01",{exact:true}).waitFor();
  assert.match(await details.innerText(),/BSA ID: 9999912345/);
  assert.match(await details.innerText(),/Join Date: 2026-10-01/);
  assert.ok(await details.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await details.getByRole("button",{name:"Edit join date"}).click();
  assert.equal(await details.getByLabel("Manual troop join date",{exact:true}).inputValue(),"2026-10-01");
  await details.getByRole("button",{name:"Use Scoutbook date"}).click();
  await page.waitForFunction(()=>window.__roleTest.calls.length===1);
  assert.deepEqual(await page.evaluate(()=>window.__roleTest.calls[0]),{fn:"set_toolbox_member_join_date",args:{p_unit_id:"fictional-unit",p_member_id:"fictional-member",p_joined_on:null}});
  await page.close();
 }
console.log("PASS: inactive adult disclosure and Manage control; compact role definitions and responsive Save alignment; staging, cancellation, authorized RPC, failure and protected accounts.");
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});

