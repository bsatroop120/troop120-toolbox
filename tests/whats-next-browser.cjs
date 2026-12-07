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
    window.roadmap=window.createBasecampWhatsNew({el,icon:()=>document.createElement("span"),canOpen:()=>true,closeAccount:()=>{}});
    el("header-whats-new").click();
   },dark);
   const dialog=page.locator("#whats-new-dialog"),toggle=page.locator("#whats-next-toggle"),panel=page.locator("#whats-next-plans");
   assert.ok(await dialog.isVisible());assert.ok(!(await panel.isVisible()));
   assert.ok(await dialog.locator(".whats-new-entry").count()>=271);
   await toggle.click();assert.ok(await panel.isVisible());
   assert.equal(await panel.locator("h3").textContent(),"Planned");
   for(const heading of ["In development","Planned features","Under consideration"])assert.ok(await panel.getByRole("heading",{name:heading,exact:true}).count());
   assert.ok(await panel.getByText("Phone notifications:",{exact:true}).count());
   const bounds=await panel.evaluate(e=>{const r=e.getBoundingClientRect(),d=e.closest("dialog").getBoundingClientRect(),s=getComputedStyle(e);return{left:r.left,right:r.right,dl:d.left,dr:d.right,width:r.width,color:s.color,bg:s.backgroundColor};});
   assert.ok(bounds.width>0&&bounds.left>=bounds.dl-1&&bounds.right<=bounds.dr+1,JSON.stringify(bounds));
   assert.notEqual(bounds.color,bounds.bg);
   await page.keyboard.press("Escape");assert.ok(await dialog.isVisible());assert.ok(!(await panel.isVisible()));
   assert.ok(await toggle.evaluate(e=>e===document.activeElement));
   await page.keyboard.press("Enter");assert.ok(await panel.isVisible());
   await dialog.locator(".whats-new-summary-dates strong").click();assert.ok(!(await panel.isVisible()));
   await toggle.click();assert.ok(await panel.isVisible());
   await dialog.locator("#whats-new-close").click();assert.ok(!(await dialog.isVisible()));
   await page.evaluate(()=>document.getElementById("header-whats-new").click());
   assert.ok(await dialog.isVisible());assert.ok(!(await panel.isVisible()));
   assert.deepEqual(errors,[]);
   await page.close();
  }
  console.log("What's Next: planned flyout, mobile bounds, theme, keyboard, dismissal and preserved history passed.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
