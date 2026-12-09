"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth"),"utf8");
const code=app.slice(app.indexOf("  function resetSystemAccounts(){"),app.indexOf('  el("system-accounts-refresh").addEventListener'));
assert.ok(code.includes("get_toolbox_system_accounts"));
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
(async()=>{const browser=await chromium.launch({headless:true});try{
 for(const width of [1440,390,320])for(const mode of ["light","dark"]){
  const page=await browser.newPage({viewport:{width,height:850}});await page.setContent(fixture);
  for(const p of linkedAssets(html).filter(p=>p.endsWith(".css")))await page.addStyleTag({content:fs.readFileSync(path.join("docs",p),"utf8")});
  await page.evaluate(async({code,mode,width})=>{
   document.documentElement.dataset.basecampAppearance=mode;
   if(width<541)document.documentElement.dataset.mobilePreview="true";
   const el=id=>document.getElementById(id);
   for(let n=el("system-accounts-panel");n;n=n.parentElement){n.hidden=false;n.inert=false;}
   el("access-panel").hidden=true;el("access-loading").hidden=true;el("login-card").hidden=true;
   let systemAccountsLoad=0;const adminUnit="fictional",currentUser="fictional-site",generation=1,siteAdminMode=true,rolePermissionState={can_edit:true};
   const client={rpc:async()=>({data:{state:"bound",account:{email:"fictional-long-system-account@example.invalid",role:"admin",active:true,protected:true,participation_excluded:true}}})};
   await eval(code+"\nloadSystemAccounts();");
  },{code,mode,width});
  const card=page.locator("#system-accounts-card");
  await card.waitFor({state:"visible"});
  assert.deepEqual(await card.locator("dt").allTextContents(),["Account","Role","Status","Protection","Troop participation"]);
  assert.equal(await card.locator("#system-accounts-email").textContent(),"fictional-long-system-account@example.invalid");
  assert.equal(await card.locator("#system-accounts-active").textContent(),"Active");
  assert.equal(await card.locator("button,input,select").count(),0);
  assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1),"No horizontal overflow");
  assert.ok(await card.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1}),"Card fits viewport");
  await page.close();
 }
 console.log("PASS: read-only system account in desktop, tablet and narrow phone light/dark layouts");
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
