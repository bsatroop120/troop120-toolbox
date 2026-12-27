"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{chromium}=require("playwright");
const html=fs.readFileSync("docs/index.html","utf8"),start=html.indexOf('<section id="historian-settings-panel"'),end=html.indexOf('<section id="trip-planner-panel"',start);
const fixture=html.slice(start,end).replace('id="historian-settings-panel" hidden','id="historian-settings-panel"');
assert.ok(start>=0&&end>start);
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setContent('<main id="main"><div class="panel">'+fixture+'</div></main>');
  await page.addScriptTag({content:fs.readFileSync("docs/google-feature-folders-v1.js","utf8")});
  const link="https://drive.google.com/drive/folders/fictional_folder";
  await page.evaluate(link=>{
   let scope={unit:"unit-one",generation:1},state={version:0,url:""},calls=[],fail=false;
   window.confirm=()=>true;
   const client={functions:{invoke:async(_name,{body})=>{
    calls.push(body);if(body.unit_id!==scope?.unit)throw Error("unit boundary");
    if(body.action==="feature-folder-status")return {data:state};
    if(body.action==="feature-folder-verify")return {data:{folder_name:"Historian",shared_drive:false,can_edit:true}};
    if(body.action==="feature-folder-save"){
     if(fail)return {error:{message:"fictional failure"}};
     if(body.expected_version!==state.version)throw Error("stale");
     state={version:state.version+1,url:body.folder_url?link:"",folder_name:body.folder_url?"Historian":null,shared_drive:false};return {data:state};
    }
    throw Error("Unexpected request");
   }}};
   const panel=document.getElementById("historian-settings-panel");
   const editor=window.createBasecampGoogleFeatureFolder({client,panel,getScope:()=>scope});
   window.fixture={open:()=>editor.open(),scope:s=>{scope=s},close:()=>editor.close(),calls,fail:v=>{fail=v}};
   return editor.open();
  },link);
  const url=page.locator("#feature-folder-url"),save=page.locator("#feature-folder-save"),verify=page.locator("#feature-folder-verify"),clear=page.locator("#feature-folder-clear"),cancel=page.locator("#feature-folder-cancel");
  await url.fill(link+"?usp=drive_link");
  assert.equal(await save.isDisabled(),true,"verify before saving");
  await verify.click();
  assert.equal(await save.isEnabled(),true);
  assert.match(await page.locator("#feature-folder-details").textContent(),/My Drive/);
  await save.click();await page.waitForFunction(()=>document.getElementById("feature-folder-status").textContent==="Folder settings saved.");
  assert.equal(await url.inputValue(),link,"canonical URL");
  await clear.click();assert.equal(await url.inputValue(),"");
  await cancel.click();assert.equal(await url.inputValue(),link);
  await clear.click();await page.evaluate(()=>window.fixture.fail(true));await save.click();
  await page.waitForFunction(()=>document.getElementById("feature-folder-status").textContent.startsWith("Unable to save"));
  assert.equal(await save.isEnabled(),true,"failed save preserves unsaved choice");
  await cancel.click();assert.equal(await url.inputValue(),link,"failed save retains previous configuration");
  await page.evaluate(()=>{window.fixture.scope(null);window.fixture.close()});
  assert.equal(await url.inputValue(),"");assert.equal(await url.isDisabled(),true);
  assert.equal(await page.getByRole("button",{name:"Browse",exact:true}).count(),0);
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS Historian folder settings browser workflow");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
