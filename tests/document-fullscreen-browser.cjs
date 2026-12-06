"use strict";
// Production markup and all active styles; synthetic docs only, no account or Google requests.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(f=>f.endsWith(".css")).map(f=>fs.readFileSync(path.join("docs",f),"utf8"));
const views=[["leadership-meetings-content","meeting-plan"],["leadership-plc-content","plc-agenda"],["leadership-committee-minutes-content","committee-minutes"]];
(async()=>{
 const browser=await chromium.launch();
 try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:844,height:390}]){
   const mobile=viewport.width<900;
   const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile});
   await page.route("**/*",r=>r.abort());
   await page.route("https://basecamp-docs-test.invalid/",r=>r.fulfill({status:200,contentType:"text/html",body:fixture}));
   await page.goto("https://basecamp-docs-test.invalid/");
   for(const content of styles)await page.addStyleTag({content});
   await page.evaluate(mobile=>{
    document.body.classList.toggle("mobile-basecamp",mobile);
    document.documentElement.dataset.mobilePreview=String(mobile);
    document.getElementById("access-loading").hidden=true;
    // Exercise the CSS fallback even when Chromium supports native fullscreen.
    Object.defineProperty(document,"fullscreenEnabled",{configurable:true,value:false});
   },mobile);
   await page.addScriptTag({path:path.join("docs",activeAsset("document-fullscreen","js"))});
   for(const [section,prefix] of views){
    await page.evaluate(({section,prefix,views})=>{
     const el=id=>document.getElementById(id);
     for(const [id] of views)el(id).hidden=true;
     for(let n=el(section);n&&n!==document.body;n=n.parentElement)n.hidden=false;
     el(prefix+"-actions").hidden=false;el(prefix+"-preview").hidden=false;
     const frame=el(prefix+"-frame");
     if(frame){frame.hidden=false;frame.srcdoc="<p>Fictional document</p>";window.qaFrame=frame;}
     else {const preview=el(prefix+"-preview");if(!preview.textContent.includes("No minutes have been added yet."))throw Error("Expected empty Committee Minutes page");window.qaFrame=preview;}
     document.documentElement.dataset.basecampAppearance="dark";
    },{section,prefix,views});
    const button=page.locator("#"+prefix+"-fullscreen"),panel=page.locator("#"+section),frame=page.locator("#"+prefix+(prefix==="committee-minutes"?"-preview":"-frame"));
    await button.click();
    await panel.evaluate(n=>{if(!n.classList.contains("document-fullscreen"))throw Error("Not expanded");});
    assert.equal(await button.getAttribute("aria-pressed"),"true");
    const box=await panel.boundingBox(),f=await frame.boundingBox();
    assert.ok(Math.abs(box.x)<2&&Math.abs(box.y)<2&&Math.abs(box.width-viewport.width)<3&&Math.abs(box.height-viewport.height)<3,JSON.stringify({viewport,box}));
    assert.ok(f.height>viewport.height*.4&&f.width>viewport.width*.85,JSON.stringify({viewport,f}));
    assert.equal(await page.evaluate(prefix=>window.qaFrame===document.getElementById(prefix+(prefix==="committee-minutes"?"-preview":"-frame")),prefix),true);
    if(prefix==="committee-minutes"){
     assert.equal(await panel.getAttribute("aria-labelledby"),"leadership-committee-minutes-title");
     assert.match(await frame.textContent(),/No minutes have been added yet/);
     await frame.evaluate(n=>{const p=document.createElement("p");p.id="qa-long-minutes";p.style.height="2400px";p.textContent="Fictional future minutes";n.append(p);n.scrollTop=1200;});
     assert.ok(await frame.evaluate(n=>n.scrollTop)>500,"Long minutes scroll in the expanded viewer");
     await frame.evaluate(n=>n.querySelector("#qa-long-minutes").remove());
    }else assert.equal(await frame.getAttribute("srcdoc"),"<p>Fictional document</p>");
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"),"false");
    assert.equal(await panel.evaluate(n=>n.classList.contains("document-fullscreen")),false);
    await button.click();await page.keyboard.press("Escape");
    assert.equal(await button.getAttribute("aria-pressed"),"false");
    await button.click();
    await page.evaluate(prefix=>{document.getElementById(prefix+"-preview").hidden=true;},prefix);
    await page.waitForFunction(prefix=>document.getElementById(prefix+"-fullscreen").getAttribute("aria-pressed")==="false",prefix);
    await page.evaluate(prefix=>{document.getElementById(prefix+"-preview").hidden=false;},prefix);
    if(prefix==="meeting-plan"){
     await page.evaluate(()=>{const f=document.getElementById("meeting-plan-frame"),w=document.getElementById("meeting-plan-word-preview");f.hidden=true;w.hidden=false;w.innerHTML='<div class="meeting-word-paper">Fictional Word plan</div>';});
     await button.click();
     const word=await page.locator("#meeting-plan-word-preview").boundingBox();
     assert.ok(word.height>viewport.height*.4,JSON.stringify({viewport,word}));
     await button.click();
     await page.evaluate(()=>{document.getElementById("meeting-plan-frame").hidden=false;document.getElementById("meeting-plan-word-preview").hidden=true;});
    }
    await button.click();
    await page.evaluate(section=>document.getElementById(section).hidden=true,section);
    await page.waitForFunction(prefix=>document.getElementById(prefix+"-fullscreen").getAttribute("aria-pressed")==="false",prefix);
    assert.equal(await page.locator("[inert]").count(),0);
   }
   await page.close();
  }
  console.log("Document full screen: Meeting Plans, PLC Agendas, Committee Minutes, desktop, mobile portrait, mobile landscape, Word, exit, Escape and access lifecycle passed.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
