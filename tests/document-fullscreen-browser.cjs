"use strict";
// Production markup and all active styles; synthetic docs only, no account or Google requests.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets,activeAsset}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(f=>f.endsWith(".css")).map(f=>fs.readFileSync(path.join("docs",f),"utf8"));
const views=[["leadership-meetings-content","meeting-plan"],["leadership-plc-content","plc-agenda"]];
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
   async function assertActionsContained(panel, selector){
    if(!mobile)return;
    const outside=await panel.evaluate((root,selector)=>{
     const bounds=root.getBoundingClientRect();
     return [...root.querySelectorAll(selector)].filter(el=>{
      const r=el.getBoundingClientRect(),style=getComputedStyle(el);
      return r.width>0&&r.height>0&&style.visibility!=="hidden"&&
       (r.left<Math.max(0,bounds.left)-1||r.right>Math.min(innerWidth,bounds.right)+1);
     }).map(el=>el.id||el.textContent.trim());
    },selector);
    assert.deepEqual(outside,[],"Mobile document actions must fit the viewer: "+JSON.stringify({viewport,outside}));
   }
   for(const [section,prefix] of views){
    await page.evaluate(({section,prefix,views})=>{
     const el=id=>document.getElementById(id);
     for(const [id] of views)el(id).hidden=true;
     for(let n=el(section);n&&n!==document.body;n=n.parentElement)n.hidden=false;
     el(prefix+"-actions").hidden=false;el(prefix+"-preview").hidden=false;
     // Reproduce the integrated Google Docs action row using the production classes.
     for(const label of ["Document View","PDF View","Print","Download"]){
      const control=document.createElement("button");control.type="button";control.textContent=label;
      control.className="secondary google-doc-control"+(label==="Print"?" output-print-icon":label==="Download"?" output-download-icon":"");
      el(prefix+"-actions").append(control);
     }
     const frame=el(prefix+"-frame");frame.hidden=false;frame.srcdoc="<p>Fictional document</p>";
     window.qaFrame=frame;
     document.documentElement.dataset.basecampAppearance="dark";
    },{section,prefix,views});
    const button=page.locator("#"+prefix+"-fullscreen"),panel=page.locator("#"+section),frame=page.locator("#"+prefix+"-frame");
    const controls=".meeting-plan-tools button,.plc-agenda-tools button,.meeting-plan-tools a,.plc-agenda-tools a";
    await assertActionsContained(panel,controls);
    await button.click();
    await assertActionsContained(panel,controls);
    await panel.evaluate(n=>{if(!n.classList.contains("document-fullscreen"))throw Error("Not expanded");});
    assert.equal(await button.getAttribute("aria-pressed"),"true");
    assert.equal(await panel.evaluate(n=>n.classList.contains("document-fullscreen-mobile")),mobile);
    if(mobile)assert.equal(await page.evaluate(()=>getComputedStyle(document.body).overflowY),"hidden");
    const box=await panel.boundingBox(),f=await frame.boundingBox();
    assert.ok(Math.abs(box.x)<2&&Math.abs(box.y)<2&&Math.abs(box.width-viewport.width)<3&&Math.abs(box.height-viewport.height)<3,JSON.stringify({viewport,box}));
    assert.ok(f.height>viewport.height*.4&&f.width>viewport.width*.85,JSON.stringify({viewport,f}));
    assert.equal(await page.evaluate(prefix=>window.qaFrame===document.getElementById(prefix+"-frame"),prefix),true);
    assert.equal(await frame.getAttribute("srcdoc"),"<p>Fictional document</p>");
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
   await page.addScriptTag({path:'docs/structured-document-viewer-v1.js'});
   await page.addScriptTag({path:'docs/google-destination-viewer-v1.js'});
   await page.evaluate(()=>{
    const source=document.createElement('section');source.id='qa-source';source.innerHTML='<h2>Test resources</h2><button>Open</button>';const workspace=document.querySelector('#workspace > .panel');workspace.prepend(source);for(let n=workspace;n;n=n.parentElement)n.hidden=false;
    window.BasecampStructuredDocumentViewer.open({source,title:'Test document',text:'1. Main topic\nFictional document content'});
   });
   async function verify(selector){
    const panel=page.locator(selector),button=panel.locator('.document-fullscreen-button');const controls='.google-destination-actions button,.google-destination-actions a,.structured-document-actions button,.structured-document-actions a';await assertActionsContained(panel,controls);await button.click();await assertActionsContained(panel,controls);assert.equal(await button.getAttribute('aria-pressed'),'true');const box=await panel.boundingBox();assert.ok(Math.abs(box.x)<2&&Math.abs(box.y)<2&&Math.abs(box.width-viewport.width)<3&&Math.abs(box.height-viewport.height)<3,JSON.stringify({viewport,box,selector}));await button.click();assert.equal(await button.getAttribute('aria-pressed'),'false');await button.click();await page.keyboard.press('Escape');assert.equal(await button.getAttribute('aria-pressed'),'false');
   }
   await verify('.structured-document-page');
   await page.locator('.structured-document-page .document-fullscreen-button').click();await page.evaluate(()=>window.BasecampStructuredDocumentViewer.close());assert.equal(await page.locator('[inert]').count(),0);
   await page.evaluate(()=>{const source=document.querySelector('#qa-source');source.querySelector('button').focus();const dialog=document.createElement('dialog');source.append(dialog);window.qaGoogle=window.createBasecampGoogleDestinationViewer({dialog,container:source,client:{functions:{invoke:async()=>({data:{text:'1. Main topic\nFictional document content'}})}},getUnit:()=> 'test',getGeneration:()=>1});window.qaGoogle.open({kind:'google-document',label:'Google document',target:'https://docs.google.com/document/d/abcdefghijklmnopqrstuv/edit'},()=>true);});
   await verify('.google-destination-page');
   await page.locator('.google-destination-page .document-fullscreen-button').click();await page.evaluate(()=>window.qaGoogle.reset(true));assert.equal(await page.locator('[inert]').count(),0);
   await page.evaluate(()=>{document.querySelector('#qa-source button').focus();window.qaGoogle.open({kind:'google-document',id:'test',structured:true,label:'Structured Google document',target:'https://docs.google.com/document/d/abcdefghijklmnopqrstuv/edit'},()=>true);});
   await verify('.google-destination-page');await page.evaluate(()=>window.qaGoogle.reset(true));
   if(mobile){
    // The mobile PDF renderer produces a scrollable canvas stack, not an
    // iframe. Verify in-app fullscreen even when Android offers native fullscreen.
    await page.evaluate(()=>{
     document.querySelector('#qa-source button').focus();
     window.qaGoogle.open({kind:'google-document',label:'PDF test',target:'https://docs.google.com/document/d/abcdefghijklmnopqrstuv/edit'},()=>true);
     const panel=document.querySelector('.google-destination-page'),frame=panel.querySelector('iframe');
     frame.hidden=true;
     const pdf=document.createElement('div');pdf.className='integrated-pdf-pages';
     pdf.innerHTML='<div class="integrated-pdf-navigation"><span><button type="button" class="secondary" aria-label="Zoom in">+</button></span></div><div class="pdf-pan"><div class="pdf-sheet-stack"><canvas width="612" height="792"></canvas><canvas width="612" height="792"></canvas></div></div>';
     frame.after(pdf);
     document.documentElement.dataset.basecampPdfControls="true";
     pdf.querySelector('button').addEventListener('click',()=>{pdf.querySelector('.pdf-sheet-stack').style.width='150%';});
     Object.defineProperty(document,"fullscreenEnabled",{configurable:true,value:true});
     window.nativeAttempts=0;
     panel.requestFullscreen=()=>{window.nativeAttempts++;return Promise.resolve();};
    });
    const pdfPanel=page.locator('.google-destination-page'),full=pdfPanel.locator('.document-fullscreen-button');
    await full.click();
    assert.equal(await page.evaluate(()=>window.nativeAttempts),0);
    assert.equal(await page.evaluate(()=>document.fullscreenElement),null);
    assert.equal(await pdfPanel.locator('.resource-back-button').isVisible(),false);
    assert.equal(await pdfPanel.locator('h2').isVisible(),false);
    assert.equal(await pdfPanel.evaluate(n=>!n.showPopover||n.matches(':popover-open')),true);
    const native=await pdfPanel.evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight,overflow:getComputedStyle(n).overflowY,backdrop:getComputedStyle(n,'::backdrop').backgroundColor,pdf:n.querySelector('.integrated-pdf-pages').getBoundingClientRect().width};});
    assert.ok(Math.abs(native.x)<2&&Math.abs(native.y)<2&&Math.abs(native.w-native.vw)<3&&Math.abs(native.h-native.vh)<3,JSON.stringify(native));
    assert.ok(native.pdf>native.w*.97&&native.overflow==="auto",JSON.stringify(native));
    assert.equal(await full.isVisible(),true);
    await pdfPanel.getByRole("button",{name:"Zoom in"}).click();
    assert.ok(await pdfPanel.locator(".pdf-pan").evaluate(n=>n.scrollWidth>n.clientWidth),"PDF zoom keeps horizontal panning");
    assert.ok(await pdfPanel.evaluate(n=>{n.scrollTop=100;return n.scrollTop>0;}),"PDF keeps vertical scrolling");
    await full.click();
    assert.equal(await pdfPanel.evaluate(n=>n.hasAttribute("popover")),false);
    assert.equal(await pdfPanel.locator('.resource-back-button').isVisible(),true);
    await page.evaluate(()=>{window.qaGoogle.reset(true);Object.defineProperty(document,"fullscreenEnabled",{configurable:true,value:false});document.querySelector('#qa-source button').focus();window.qaGoogle.open({kind:'google-document',legacyFolder:true,label:'Packing document',target:'https://docs.google.com/document/d/abcdefghijklmnopqrstuv/edit'},()=>true);});
    await page.locator('.google-destination-page .document-fullscreen-button').click();
    assert.equal(await page.locator('.google-destination-page').evaluate(n=>n.classList.contains('document-fullscreen-mobile')),false,"Packing Lists remains on the legacy fullscreen layout");
    await page.evaluate(()=>window.qaGoogle.reset(true));
   }
   await page.close();
  }
  console.log("Document full screen: desktop, mobile portrait, mobile landscape, Word, exit, Escape and access lifecycle passed.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
