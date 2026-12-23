"use strict";
// Focused offline browser verification; no live Google credentials or network requests.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const root=path.join(__dirname,"..","docs");
const read=f=>fs.readFileSync(path.join(root,f),"utf8");
const html=read("index.html");
const start=html.indexOf('<section id="google-drive-admin-panel"');
const end=html.indexOf('<section id="google-calendar-admin-panel"',start);
assert.ok(start>=0&&end>start,"Google Drive panel and setup dialog must be present");
const fixture=html.slice(start,end).replace('<section id="google-drive-admin-panel" hidden>','<section id="google-drive-admin-panel">');
const app=read("app-email-auth-v198.js");
const begin=app.indexOf("  let googleDriveAdminSeq=0,googleDriveAdminBusy=false");
const finish=app.indexOf("  function clearGoogleCalendarAdmin(){",begin);
assert.ok(begin>=0&&finish>begin,"Current Drive admin wiring must be testable");
const logic=app.slice(begin,finish);
const setup=`
const el=id=>document.getElementById(id);
let siteAdminMode=true,adminUnit="unit-one",generation=1,serviceStatus="missing_credentials",verifyResult="connected";
const serviceEmail="anytroop-google-drive@troop-123-anytroop.iam.gserviceaccount.com";
const client={functions:{invoke:async(_name,request)=>{
  if(request.body.action==="drive-status")return {data:{status:serviceStatus,service_account_email:serviceStatus==="missing_credentials"?null:serviceEmail}};
  if(request.body.action==="credential-upload"){serviceStatus="unverified_unit";return {data:{status:serviceStatus,service_account_email:serviceEmail}};}
  if(request.body.action==="credential-verify"){serviceStatus=verifyResult;return {data:{status:serviceStatus,service_account_email:serviceEmail}};}
  throw Error("Unexpected request");
}}};
`+logic+`
window.fixtureDrive={
 open:()=>loadGoogleDriveAdmin(),leave:()=>{siteAdminMode=false;clearGoogleDriveAdmin();},
 setStatus:s=>{serviceStatus=s},setVerify:s=>{verifyResult=s}
};
`;
(async()=>{
const browser=await chromium.launch({headless:true});
try{
 for(const width of [1440,390,320]){
  const page=await browser.newPage({viewport:{width,height:880}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="main"><div class="panel">'+fixture+'</div></main></body></html>');
  for(const name of ["styles-v149.css","administration-workspace-v1.css","structured-document-viewer-v1.css","google-integrations-v1.css"])await page.addStyleTag({content:read(name)});
  await page.addScriptTag({content:read("markdown-it-14.3.4.min.js")});
  await page.addScriptTag({content:read("structured-document-viewer-v1.js")});
  await page.addScriptTag({content:read("google-drive-setup-guide-v1.js")});
  await page.addScriptTag({content:setup});
  await page.evaluate(()=>window.fixtureDrive.open());
  assert.match(await page.locator("#google-drive-status").textContent(),/Not configured/);
  assert.equal(await page.locator("#google-drive-credential-verify").isDisabled(),true);
  assert.equal(await page.locator("#google-drive-credential-upload").isDisabled(),true);
  await page.locator("#google-drive-setup-open").click();
  assert.equal(await page.locator("#google-drive-setup-dialog").evaluate(el=>el.open),true);
  assert.equal(await page.locator("#google-drive-setup-dialog :is(.structured-document-toc,.structured-document-content,.structured-document-layout,.structured-document-search)").count(),0,"Guide must not interfere with existing structured document selectors");
  const guide=await page.locator("#google-drive-setup-content").textContent();
  assert.match(guide,/Troop 123 AnyTroop/);
  assert.match(guide,/Your unit.s files and folders can be wherever/);
  assert.match(guide,/Sharing the parent folder will generally provide access to its files and subfolders, subject to restricted-access settings/);
  assert.doesNotMatch(guide,/recommend organizing your unit.s resources into a dedicated parent folder/i);
  assert.match(guide,/anytroop-google-drive@troop-123-anytroop/);
  assert.match(guide,/Replacing an existing service account/);
  assert.ok(await page.locator("#google-drive-setup-toc button").count()>=15,"The guide has a navigable ToC");
  const links=await page.locator("#google-drive-setup-content a").evaluateAll(nodes=>nodes.map(a=>a.href));
  assert.ok(links.includes("https://console.cloud.google.com/"));
  await page.locator("#google-drive-setup-search").fill("reorganize");
  assert.ok(await page.locator("#google-drive-setup-content .structured-document-section").count()>=1);
  await page.locator("#google-drive-setup-close").click();
  assert.equal(await page.locator("#google-drive-setup-dialog").evaluate(el=>el.open),false);
  await page.locator("#google-drive-credential-file").setInputFiles({name:"troop-123-anytroop.json",mimeType:"application/json",buffer:Buffer.from('{"type":"service_account"}')});
  assert.equal(await page.locator("#google-drive-credential-upload").isEnabled(),true);
  await page.locator("#google-drive-credential-upload").click();
  await page.waitForFunction(()=>document.getElementById("google-drive-status").dataset.state==="pending");
  assert.match(await page.locator("#google-drive-status").textContent(),/Awaiting verification/);
  assert.match(await page.locator("#google-drive-action-feedback").textContent(),/uploaded successfully/);
  assert.equal(await page.locator("#google-drive-credential-verify").isEnabled(),true);
  assert.equal(await page.locator("#google-drive-credential-upload").isDisabled(),true);
  await page.locator("#google-drive-credential-verify").click();
  await page.waitForFunction(()=>document.getElementById("google-drive-status").dataset.state==="connected");
  assert.equal(await page.locator("#google-drive-status").getAttribute("data-state"),"connected");
  assert.equal(await page.locator("#google-drive-credential-verify").isDisabled(),true);
  assert.match(await page.locator("#google-drive-action-feedback").textContent(),/verified and enabled/);
  await page.locator("#google-drive-check").click();
  assert.match(await page.locator("#google-drive-action-feedback").textContent(),/Connection check completed/);
  await page.evaluate(()=>{window.fixtureDrive.setStatus("unverified_unit");window.fixtureDrive.setVerify("authentication_failed");return window.fixtureDrive.open()});
  await page.locator("#google-drive-credential-verify").click();
  await page.waitForFunction(()=>document.getElementById("google-drive-status").dataset.state==="error");
  assert.equal(await page.locator("#google-drive-status").getAttribute("data-state"),"error");
  assert.equal(await page.locator("#google-drive-credential-verify").isEnabled(),true);
  await page.evaluate(()=>window.fixtureDrive.setVerify("connected"));
  await page.locator("#google-drive-credential-verify").click();
  await page.waitForFunction(()=>document.getElementById("google-drive-status").dataset.state==="connected");
  assert.equal(await page.locator("#google-drive-credential-verify").isDisabled(),true);
  await page.locator("#google-drive-setup-open").click();
  await page.evaluate(()=>window.fixtureDrive.leave());
  assert.equal(await page.locator("#google-drive-setup-dialog").evaluate(el=>el.open),false);
  const sizes=await page.evaluate(()=>{
    const rect=id=>document.getElementById(id).getBoundingClientRect();
    return {file:rect("google-drive-credential-file").width,check:rect("google-drive-check").width,setup:rect("google-drive-setup-open").width,
      viewport:innerWidth,docWidth:document.documentElement.scrollWidth};
  });
  assert.ok(sizes.file<=601&&sizes.file<=sizes.viewport,"File picker too wide "+JSON.stringify(sizes));
  assert.ok(sizes.check<220&&sizes.setup<220,"Header buttons are not compact "+JSON.stringify(sizes));
  assert.ok(sizes.docWidth<=sizes.viewport+2,"Horizontal overflow "+JSON.stringify(sizes));
  assert.deepEqual(errors,[],"Browser errors");
  console.log("PASS Google Drive guide/status/upload/verify "+width+"px");
  await page.close();
 }
}finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
