"use strict";
const assert=require("node:assert/strict"),path=require("node:path");
const {chromium}=require("playwright");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.BASECAMP_CHROME||process.env.CHROME_PATH||undefined,headless:true,args:["--no-sandbox"]});
 try{
  for(const width of [390,1200]){
   const page=await browser.newPage({viewport:{width,height:800}});
   await page.setContent('<section id="patrol-form"><input id="patrol-patch-file" type="file"><img id="patrol-patch-preview" hidden><button id="patrol-patch-remove" type="button" hidden>Remove</button><p id="patrol-patch-status"></p></section><section id="all-patrols-grid"><button class="all-patrol-card" data-patrol-patch-id="a"><span>Flag</span><strong>Patrol A</strong><span>6 active scouts</span><span>Patrol leader</span><span>Assistant patrol leader</span><span>Adult leaders</span></button><button class="all-patrol-card" data-patrol-patch-id="b">Patrol B</button></section><section id="patrol-center-panel"><h2>Patrol A</h2><div class="resource-center-grid"><button>Menu Planning</button></div></section>');
   await page.addStyleTag({path:path.resolve("docs/patrol-patches-v1.css")});
   await page.addScriptTag({path:path.resolve("docs/patrol-patches-v1.js")});
   await page.evaluate(async()=>{
    const p=window.BasecampPatrolPatches;
    const canvas=document.createElement("canvas");canvas.width=400;canvas.height=200;const ctx=canvas.getContext("2d");ctx.fillStyle="#bb4422";ctx.fillRect(0,0,200,200);
    window.sampleFile=await new Promise(resolve=>canvas.toBlob(b=>resolve(new File([b],"patch.png",{type:"image/png"}))));
    window.rows=[{patrol_id:"a",patch_data:canvas.toDataURL("image/webp")}];
    window.client={from(){let id=null;const q={select(){return q;},eq(k,v){if(k==="patrol_id")id=v;return q;},in(){return Promise.resolve({data:window.rows,error:null});},maybeSingle(){return Promise.resolve({data:window.rows.find(r=>r.patrol_id===id)||null,error:null});}};return q;}};
    const el=id=>document.getElementById(id);
    window.editor=p.createEditor({client,el,getUnit:()=>"unit",getGeneration:()=>1});
    editor.setEnabled(true);await editor.open({id:"a"});
    await p.paintOverview(client,"unit",el("all-patrols-grid"),()=>true);
    await p.paintCenter(client,"unit","a",el("patrol-center-panel"),()=>true);
   });
   assert.equal(await page.locator(".all-patrol-card.has-patrol-patch").count(),1);
   assert.equal(await page.locator("#patrol-center-panel .patrol-patch-image").count(),1);
   assert.ok(await page.locator("#patrol-patch-preview").isVisible());
   await page.evaluate(()=>editor.setEnabled(false));
   assert.equal(await page.locator("#patrol-patch-file").isEnabled(),false);
   assert.equal(await page.locator("#patrol-patch-remove").isEnabled(),false);
   await page.evaluate(()=>editor.setEnabled(true));
   await page.locator("#patrol-patch-remove").click();
   assert.deepEqual(await page.evaluate(()=>editor.change()),{data:null});
   assert.equal(await page.locator("#patrol-patch-preview").isVisible(),false);
   assert.equal(await page.locator("#patrol-patch-remove").isVisible(),false);
   await page.evaluate(()=>{const dt=new DataTransfer();dt.items.add(sampleFile);const input=document.getElementById("patrol-patch-file");input.files=dt.files;input.dispatchEvent(new Event("change"));});
   await page.waitForFunction(()=>!editor.isPending()&&editor.change()?.data);
   const dimensions=await page.evaluate(async()=>{const img=new Image();img.src=editor.change().data;await img.decode();const canvas=document.createElement("canvas");canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0);return {w:canvas.width,h:canvas.height,alpha:ctx.getImageData(canvas.width-1,0,1,1).data[3]};});
   assert.deepEqual(dimensions,{w:320,h:160,alpha:0});
   // Invalid content must not replace the selected image.
   const original=await page.evaluate(()=>editor.change().data);
   await page.locator("#patrol-patch-file").setInputFiles({name:"wrong.png",mimeType:"image/png",buffer:Buffer.from("<svg>not a png</svg>")});
   await page.waitForFunction(()=>!editor.isPending()&&document.getElementById("patrol-patch-status").textContent.includes("valid PNG"));
   assert.equal(await page.evaluate(()=>editor.change().data),original);
   await page.evaluate(()=>editor.reset());
   assert.equal(await page.evaluate(()=>editor.change()),null);
   assert.equal(await page.locator("#patrol-patch-preview").isVisible(),false);
   assert.equal(await page.locator("#patrol-patch-remove").isVisible(),false);
   assert.equal(await page.locator("#patrol-patch-preview").getAttribute("src"),null);
   // Revoked/no patch means no reserved area or broken image.
   await page.evaluate(async()=>{rows=[];const p=window.BasecampPatrolPatches;await p.paintCenter(client,"unit","b",document.getElementById("patrol-center-panel"),()=>true);await p.paintOverview(client,"unit",document.getElementById("all-patrols-grid"),()=>true);});
   assert.equal(await page.locator(".patrol-patch-image").count(),0);
   assert.equal(await page.locator(".has-patrol-patch").count(),0);
   // A delayed response for an old patrol must never paint the current one.
   await page.evaluate(async()=>{
    const p=window.BasecampPatrolPatches,panel=document.getElementById("patrol-center-panel");let resolveOld;
    const slow={from(){const q={select(){return q;},eq(){return q;},maybeSingle(){return new Promise(r=>{resolveOld=r;});}};return q;}};
    const old=p.paintCenter(slow,"unit","old",panel,()=>false);
    await p.paintCenter(client,"unit","b",panel,()=>true);
    const value=await p.normalize(sampleFile);resolveOld({data:{patch_data:value},error:null});await old;
   });
   assert.equal(await page.locator("#patrol-center-panel .patrol-patch-image").count(),0);
   await page.close();
  }
  console.log("PASS: desktop/mobile patch upload, preview, transparent resize, validation, removal and stale response isolation");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
