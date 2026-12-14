"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");

const files=["administration-workspace","administration-visibility","administration-layout"];
const body=`<div class="panel">
  <nav id="admin-navigation">
    <button data-panel="admin-panel" aria-current="page">Accounts &amp; Members</button>
    <button data-panel="resource-admin-panel">Manage Resources</button>
    <button data-panel="attendance-admin-panel" hidden>Attendance</button>
  </nav>
  <nav id="navigation"><button data-panel="photos-panel">Pictures &amp; Albums</button></nav>
  <nav id="account-navigation"></nav>
  <section id="administration-workspace" hidden><div id="administration-layout" hidden></div><div id="administration-visibility" hidden></div></section>
  <section id="custom-navigation-panel" hidden></section>
  <section id="admin-panel">Member directory</section>
</div>`;

async function run(){
  const browser=await chromium.launch({headless:true});
  try{
    for(const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:700}]){
      const page=await browser.newPage({viewport});
      page.on("pageerror", error=>{throw error;});
      await page.route("https://fixture.example.invalid/",route=>route.fulfill({contentType:"text/html",body}));
      await page.goto("https://fixture.example.invalid/");
      await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
      for(const file of files)await page.addScriptTag({content:fs.readFileSync("docs/"+file+"-v1.js","utf8")});
      await page.evaluate(async()=>{
        const el=id=>document.getElementById(id);
        let visibility={revision:0,hidden:[]},layout={revision:0,items:[]};
        const client={async rpc(name,args){
          if(name.includes("save_")&&name.endsWith("visibility"))visibility={revision:1,hidden:args.p_hidden};
          if(name.includes("save_")&&name.endsWith("layout"))layout={revision:1,items:args.p_items};
          return {data:name.endsWith("visibility")?visibility:layout};
        }};
        const common={client,getUnit:()=>"fictional",getAdminUnit:()=>"fictional",getGeneration:()=>1,nav:el("navigation")};
        const visibilityEditor=window.createBasecampAdministrationVisibility({...common,editor:el("administration-visibility")});
        const layoutEditor=window.createBasecampAdministrationLayout({...common,tools:{},icon:()=>document.createElement("span"),
          editor:el("administration-layout"),panel:el("custom-navigation-panel"),enter:()=>{
            el("admin-navigation").hidden=true;
            el("admin-panel").hidden=true;
            return true;
          },listResources:async()=>[],openResource(){}});
        await Promise.all([visibilityEditor.load(),layoutEditor.load()]);
      });
      assert.equal(await page.locator(".administration-tabs button").count(),7);
      await page.getByRole("button",{name:"Navigation & Resources",exact:true}).click();
      assert.equal(await page.getByRole("button",{name:"Attendance Settings",exact:true}).count(),0);
      const visibility=page.locator("#administration-visibility");
      await visibility.locator("fieldset").filter({hasText:"Pictures & Albums"}).getByRole("checkbox").check();
      await visibility.getByRole("button",{name:"Save changes",exact:true}).click();
      await page.locator('#navigation [data-panel="photos-panel"]').waitFor({state:"hidden"});
      const editor=page.locator("#administration-layout");
      await editor.getByRole("button",{name:"Add Nav Item",exact:true}).click();
      await editor.getByLabel("Nav Item name").fill("Training");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("button",{name:"Add Section",exact:true}).click();
      await editor.getByLabel("Section name").fill("Sources");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("button",{name:"Add Button",exact:true}).click();
      await editor.getByLabel("Button label").fill("Fictional website");
      await editor.getByLabel("Destination type").selectOption("website");
      await editor.getByLabel("Destination",{exact:true}).fill("https://example.invalid/help");
      await editor.getByRole("button",{name:"Apply",exact:true}).click();
      await editor.getByRole("button",{name:"Preview",exact:true}).click();
      await editor.locator("dialog").getByRole("heading",{name:"Sources"}).waitFor({state:"visible"});
      await editor.getByRole("button",{name:"Back to Admin",exact:true}).click();
      await editor.getByRole("button",{name:"Save changes",exact:true}).click();
      await page.locator("#navigation").getByRole("button",{name:"Training",exact:true}).click();
      assert.equal(await page.locator("#custom-navigation-panel").getByRole("link",{name:"Fictional website"}).getAttribute("href"),"https://example.invalid/help");
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Workspace should fit the viewport");
      await page.close();
    }
  }finally{await browser.close();}
  console.log("PASS: Administration tabs, protected visibility, layout edit, preview, save and member route at desktop and mobile widths.");
}

module.exports=run;
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
