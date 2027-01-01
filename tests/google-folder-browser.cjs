"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {newestFirst}=require("../docs/google-destination-viewer-v1.js");

async function run(){
 const ordered=[{name:"2024",created_time:"2026-12-20"},{name:"2026",created_time:"2025-12-20"},{name:"2025"}].sort(newestFirst);
 assert.deepEqual(ordered.map(x=>x.name),["2026","2025","2024"]);
 assert.deepEqual([{name:"Alpha"},{name:"Zulu"},{name:"December 2026 agenda"},{name:"January 2026 agenda"}].sort(newestFirst).map(x=>x.name),["December 2026 agenda","January 2026 agenda","Alpha","Zulu"]);
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:720}});
   try{
    await page.route("https://folder-fixture.invalid/",route=>route.fulfill({contentType:"text/html",body:'<main id="workspace"><div class="panel"><section id="dashboard-panel"><h2>Dashboard</h2><div style="height:760px">Resource sections</div><button data-administration-destination="fictional-folder-button">Agenda</button><button data-administration-destination="fictional-other-button">Plans</button></section><section id="packing-panel" hidden><h2>Packing Lists</h2></section><dialog><div id="content"></div></dialog></div></main>'}));
    await page.goto("https://folder-fixture.invalid/");
    await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
    for(const script of ["browser-history-v1.js","google-destination-viewer-v1.js"])await page.addScriptTag({content:fs.readFileSync("docs/"+script,"utf8")});
    await page.evaluate(()=>{
     const el=id=>document.getElementById(id),folder=(id,name)=>({id,name,mime_type:"application/vnd.google-apps.folder"}),file=(id,name)=>({id,name,mime_type:"application/vnd.google-apps.document",url:"https://drive.google.com/open?id="+id});
     let unit="fictional",generation=1;
     const buttons=[{id:"fictional-folder-button",kind:"google-folder",target:"https://drive.google.com/drive/folders/fictional-root-folder",label:"Agenda"},{id:"fictional-other-button",kind:"google-folder",target:"https://drive.google.com/drive/folders/fictional-other-folder",label:"Plans"}];
     window.__calls=[];
     const client={functions:{async invoke(name,{body}){
      window.__calls.push(body);
      const path=body.folder_path;
      let files=path.length===0?[folder("fictional-year-2025","2025"),file("fictional-root-document","Root document"),folder("fictional-year-2026","2026")]:path.length===1?[folder("fictional-month-november","November"),file("fictional-year-document","Year document"),folder("fictional-month-december","December")]:[file("fictional-document-january","January 2026 agenda"),file("fictional-document-december","December 2026 agenda")];
      return {data:{files}};
     }}};
     window.mountGoogleDocument=({frame})=>{frame.srcdoc="<p>Fictional preview</p>";return ()=>{};};
     const historyController=window.createBasecampBrowserHistory(window,(id,tool,mode,a,b,c,d,e,detail)=>{
      viewer.resetFolder();
      historyController.record([id,tool,mode,a,b,c,d,e,...(detail?[detail]:[])]);
      if(detail){const button=buttons.find(b=>b.id===detail.id&&b.target===detail.target);if(button)viewer.open(button,()=>unit==="fictional",detail);}
      return true;
     });
     const viewer=window.createBasecampGoogleDestinationViewer({dialog:document.querySelector("dialog"),container:el("content"),client,getUnit:()=>unit,getGeneration:()=>generation,recordFolder:historyController.recordFolder,backFolder:historyController.backFolder});
     historyController.record(["dashboard-panel",null,"troop"]);
     for(const b of buttons)document.querySelector('[data-administration-destination="'+b.id+'"]').addEventListener("click",()=>viewer.open(b,()=>unit==="fictional"));
     window.__packing=()=>{unit="fictional";generation++;viewer.reset();el("dashboard-panel").hidden=true;el("packing-panel").hidden=false;viewer.open(buttons[0],()=>true);};
     window.__revoke=()=>{unit=null;generation++;el("dashboard-panel").append(document.createElement("span"));};
    });
    const browserPage=page.locator(".google-destination-page");
    await page.getByRole("button",{name:"Agenda",exact:true}).click();
    const y26=browserPage.getByRole("button",{name:"2026",exact:true}),y25=browserPage.getByRole("button",{name:"2025",exact:true});
    await y26.waitFor();
    assert.deepEqual(await browserPage.locator(".google-tree-folder-button").allTextContents(),["2026","2025"]);
    assert.equal(await y26.getAttribute("aria-expanded"),"false");
    assert.equal(await page.getByRole("button",{name:"Agenda",exact:true}).isVisible(),true);
    assert.equal(await page.getByRole("button",{name:"Agenda",exact:true}).getAttribute("data-drive-folder-selected"),"");
    await y26.click();
    const dec=browserPage.getByRole("button",{name:"December",exact:true});
    await dec.click();
    const doc=browserPage.getByRole("button",{name:"December 2026 agenda",exact:true});
    await doc.waitFor();
    assert.deepEqual(await browserPage.locator(".google-tree-children .google-tree-children .google-tree-document-button").allTextContents(),["December 2026 agenda","January 2026 agenda"]);
    await y25.click();
    assert.equal(await y26.getAttribute("aria-expanded"),"false");
    assert.equal(await doc.count(),0);
    await y26.click();await dec.click();await doc.click();
    assert.equal(await browserPage.locator("iframe").count(),1);
    assert.equal(await page.locator("#workspace > .panel > .drive-reader-page").count(),1);
    assert.equal(await page.locator("#dashboard-panel").isVisible(),false);
    assert.equal(await browserPage.getByRole("heading",{name:"December 2026 agenda"}).count(),1);
    assert.equal(await page.getByRole("button",{name:"Agenda",exact:true}).isVisible(),false);
    await browserPage.getByRole("button",{name:"Back",exact:true}).click();
    await doc.waitFor();
    assert.equal(await y26.getAttribute("aria-expanded"),"true");
    assert.equal(await dec.getAttribute("aria-expanded"),"true");
    await page.goForward();await browserPage.locator("iframe").waitFor();
    await page.goBack();await doc.waitFor();
    await page.getByRole("button",{name:"Plans",exact:true}).click();
    await browserPage.getByRole("heading",{name:"Plans",exact:true}).waitFor();
    assert.equal(await browserPage.count(),1);
    assert.equal(await page.getByRole("button",{name:"Agenda",exact:true}).getAttribute("data-drive-folder-selected"),null);
    assert.ok(await page.evaluate(()=>window.__calls.some(body=>JSON.stringify(body.folder_path)===JSON.stringify(["fictional-year-2026","fictional-month-december"]))));
    await page.evaluate(()=>window.__revoke());
    await browserPage.waitFor({state:"detached"});
    await page.evaluate(()=>window.__packing());
    await browserPage.getByRole("button",{name:"Open folder 2026",exact:true}).waitFor();
    assert.equal(await browserPage.locator(".google-folder-tree").count(),0);
    assert.equal(await browserPage.getByRole("button",{name:"Back to Packing Lists",exact:false}).isVisible(),true);
    console.log("PASS: expandable Drive folders, history, sorting and Packing Lists exclusion at "+width+"px");
   }finally{await page.close();}
  }
 }finally{await browser.close();}
}
module.exports=run;
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
