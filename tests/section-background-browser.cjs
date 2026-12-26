
"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{chromium}=require("playwright");
module.exports=async function(){
 const browser=await chromium.launch({headless:true});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(8000);
 await page.setContent('<main id="main"><div class="panel"><nav id="navigation"></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout"></div></section><section id="custom-navigation-panel" hidden></section><section id="resource-center-panel"><div class="troop-desk-group" data-resource-builtin-section="troop-information"><h3 class="troop-desk-group-title">Troop Information</h3><div class="resource-center-grid"><button class="resource-center-card">Native link</button></div></div></section><section id="packing-panel"><div id="packing-center"><div id="packing-resource-groups"><div class="troop-desk-group" data-saved-area-resource="backpacking"><h3>Backpacking</h3></div><div class="troop-desk-group" data-saved-area-resource="truck-camping"><h3>Truck Camping</h3></div></div></div></section></div></main>');
 for(const file of ["administration-workspace-v1.css","section-resource-buttons-v1.css"])await page.addStyleTag({content:fs.readFileSync("docs/"+file,"utf8")});
 await page.addScriptTag({content:fs.readFileSync("docs/administration-layout-v3.js","utf8")});
 await page.evaluate(async()=>{
  let counter=1000,unit="one",generation=1;
  const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
  if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>id(counter++)});
  const button=(n,label)=>({id:id(n),label,icon:"book",kind:"website",target:"https://example.invalid/",hidden:false,roles:["everyone"],display:"page"});
  const section=(n,label,buttons)=>({id:id(n),label,hidden:false,roles:["everyone"],display:"page",buttons});
  const custom={id:id(1),label:"Training",icon:"book",hidden:false,roles:["everyone"],sections:[section(2,"First",[button(3,"Link A")]),section(4,"Second",[button(5,"Link B")])]};
  const db={one:{revision:1,items:[custom]},two:{revision:0,items:[]}};
  window.writes=[];
  const legacy=id(99);
  const client={async rpc(name,args){
    const layout=db[args.p_unit_id];if(!layout||args.p_unit_id!==unit)throw Error("wrong unit");
    if(name==="get_toolbox_admin_navigation_layout")return {data:structuredClone(layout)};
    if(name==="save_toolbox_admin_navigation_layout"){assertRevision(args,layout);window.writes.push(structuredClone(args));db[unit]={revision:layout.revision+1,items:structuredClone(args.p_items)};return {data:structuredClone(db[unit])};}
    throw Error(name);
  }};
  function assertRevision(args,layout){if(args.p_expected_revision!==layout.revision)throw Error("revision");}
  const el=id=>document.getElementById(id);
  window.editor=window.createBasecampAdministrationLayout({client,getUnit:()=>unit,getAdminUnit:()=>unit,getGeneration:()=>generation,getActor:()=>"fixture",tools:{},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],listPlacements:async()=>unit==="one"?[{area:"packing-lists",key:"custom-"+legacy,title:"Packing Lists - Legacy Section"}]:[],openResource:()=>false});
  window.switchUnit=async()=>{unit="two";generation++;await window.editor.load();};
  window.appendLegacy=()=>{const group=document.createElement("div");group.className="troop-desk-group";group.dataset.legacySectionId=legacy;group.textContent="Legacy";el("packing-resource-groups").append(group);};
  await window.editor.load();
 });
 const admin=page.locator("#administration-layout"),dialog=page.locator("dialog"),bg=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor);
 const choose=async(name,color,save=true)=>{await admin.getByRole("region",{name:"Section: "+name}).getByRole("button",{name,exact:true}).click();assert.equal(await dialog.getByRole("radio").count(),4);await dialog.getByRole("radio",{name:color,exact:true}).check();if(save){await dialog.getByRole("button",{name:"Save Section",exact:true}).click();await dialog.waitFor({state:"hidden"});}};
 const live=page.locator("#resource-center-panel .troop-desk-group"),native=live.locator("button"),before=await bg(native);
 assert.equal(await bg(live),"rgb(241, 238, 231)");
 await admin.getByRole("button",{name:"Troop Desk",exact:true}).click();
 await choose("Troop Information","Light Blue");
 assert.equal(await live.getAttribute("data-section-background"),"light-blue");
 assert.equal(await bg(native),before);
 assert.equal(await bg(live),await bg(admin.getByRole("region",{name:"Section: Troop Information"})));
 await admin.getByRole("button",{name:"Packing Lists",exact:true}).click();
 await choose("Backpacking","Sage Green");
 assert.equal(await page.locator('[data-saved-area-resource="backpacking"]').getAttribute("data-section-background"),"sage-green");
 assert.equal(await page.locator('[data-saved-area-resource="truck-camping"]').getAttribute("data-section-background"),"linen");
 await choose("Legacy Section","Light Gray");await page.evaluate(()=>window.appendLegacy());
 await page.waitForFunction(()=>document.querySelector("[data-legacy-section-id]")?.dataset.sectionBackground==="light-gray");
 await admin.locator(".administration-layout-list").getByRole("button",{name:/^Training/}).click();
 await choose("First","Sage Green",false);
 assert.equal(await dialog.locator(".administration-section-color-preview").getAttribute("data-section-background"),"sage-green");
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();assert.equal(await admin.getByRole("region",{name:"Section: First"}).getAttribute("data-section-background"),"linen");
 await choose("First","Light Gray");
 await choose("Second","Light Blue");
 await admin.getByRole("button",{name:"Add Section",exact:true}).click();
 assert.equal(await dialog.getByRole("radio",{name:"Linen",exact:true}).isChecked(),true);
 await dialog.getByRole("textbox",{name:"Section name",exact:true}).fill("New section");
 await dialog.getByRole("radio",{name:"Sage Green",exact:true}).check();
 await dialog.getByRole("button",{name:"Save Section",exact:true}).click();await dialog.waitFor({state:"hidden"});
 assert.equal(await admin.getByRole("region",{name:"Section: New section"}).getAttribute("data-section-background"),"sage-green");
 await page.locator("#navigation").getByRole("button",{name:/^Training/}).click();
 const groups=page.locator("#custom-navigation-panel .administration-group");
 assert.deepEqual(await groups.evaluateAll(nodes=>nodes.map(n=>n.dataset.sectionBackground)),["light-gray","light-blue"]);
 const light=await bg(groups.first());
 const buttonColor=await bg(groups.first().locator("a,button").first());
 await groups.first().evaluate(n=>n.dataset.sectionBackground="sage-green");
 assert.equal(await bg(groups.first().locator("a,button").first()),buttonColor);
 await page.evaluate(()=>document.documentElement.dataset.basecampAppearance="dark");
 assert.notEqual(await bg(groups.first()),light);
 await page.evaluate(()=>window.editor.load());
 await admin.locator(".administration-layout-list").getByRole("button",{name:/^Training/}).click();
 assert.equal(await admin.getByRole("region",{name:"Section: First"}).getAttribute("data-section-background"),"light-gray");
 await page.setViewportSize({width:390,height:844});await choose("First","Linen",false);
 const choices=dialog.locator(".administration-section-color-choices");
 assert.ok(await choices.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
 await page.evaluate(()=>window.switchUnit());
 assert.equal(await live.getAttribute("data-section-background"),"linen");
 assert.equal(await page.locator('[data-saved-area-resource="backpacking"]').getAttribute("data-section-background"),"linen");
 assert.equal(await page.locator("[data-legacy-section-id]").getAttribute("data-section-background"),null);
 console.log("PASS: section colors, native and custom persistence, new section, preview/cancel, legacy and packing categories, mobile, dark mode, unchanged buttons, unit reset.");
 }finally{await browser.close();}
};
if(require.main===module)module.exports().catch(e=>{console.error(e);process.exitCode=1;});
