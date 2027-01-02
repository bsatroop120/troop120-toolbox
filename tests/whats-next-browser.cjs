"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{activeAsset,linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8"),fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(f=>f.endsWith(".css")).map(f=>fs.readFileSync(path.join("docs",f),"utf8"));
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const [width,height,dark] of [[1440,900,false],[390,844,true],[320,568,false],[740,360,true]]){
   const page=await browser.newPage({viewport:{width,height},colorScheme:dark?"dark":"light"});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.setContent(fixture);
   for(const content of styles)await page.addStyleTag({content});
   await page.addScriptTag({path:"docs/"+activeAsset("whats-new")});
   await page.evaluate(dark=>{
    document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
    const el=id=>document.getElementById(id);
    window.whatsNew=window.createBasecampWhatsNew({el,icon:()=>document.createElement("span"),canOpen:()=>true,closeAccount:()=>{}});
    el("header-whats-new").click();
   },dark);
   const dialog=page.locator("#whats-new-dialog");
   assert.ok(await dialog.isVisible());
   assert.equal(await page.locator("#whats-next, #whats-next-toggle, #whats-next-plans").count(),0);
   assert.equal(await dialog.getByText("What's Next",{exact:true}).count(),0);
   assert.ok(await dialog.locator(".whats-new-entry").count()>=271);
   assert.equal(await dialog.locator("#whats-new-body").getAttribute("aria-label"),"Change history");
   assert.ok(await dialog.locator("#whats-new-close").evaluate(e=>e===document.activeElement));
   await page.keyboard.press("Escape");
   await dialog.waitFor({state:"hidden"});
   await page.evaluate(()=>document.getElementById("header-whats-new").click());
   assert.ok(await dialog.isVisible());
   await dialog.locator("#whats-new-close").click();
   await dialog.waitFor({state:"hidden"});
   await page.evaluate(()=>document.getElementById("profile-whats-new").click());
   assert.ok(await dialog.isVisible());
   await dialog.locator("#whats-new-done").click();
   await dialog.waitFor({state:"hidden"});
   await page.evaluate(()=>{document.getElementById("header-whats-new").click();window.whatsNew.reset();});
   await dialog.waitFor({state:"hidden"});
   assert.equal(await dialog.locator(".whats-new-entry").count(),0);
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log("What's New: roadmap retired; history, mobile and dark mode, keyboard, dismissal and reset passed.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
