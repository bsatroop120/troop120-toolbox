"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{chromium}=require("playwright");
(async()=>{
const browser=await chromium.launch({headless:true});
try{
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on("pageerror",err=>errors.push(err.message));
await page.setContent('<main id="main"><nav id="navigation"></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout"></div></section><section id="custom-navigation-panel" hidden></section><section id="patrol-center-panel"><div id="patrol-tools-grid"></div><div id="patrol-configured-resources"></div></section><section id="resource-center-panel"><h2>Troop Desk</h2><div class="troop-desk-group" data-resource-builtin-section="troop-information"><h3 class="troop-desk-group-title">Troop Information</h3><div class="resource-center-grid"><button data-resource-target="resources-annual-calendar-nav">Annual Calendar</button><button data-resource-target="resources-eagles-nav">Eagles Nest</button></div></div><div class="troop-desk-group" data-resource-builtin-section="planning-preparation"><h3 class="troop-desk-group-title">Planning &amp; Preparation</h3><div class="resource-center-grid"></div></div><div class="troop-desk-group" data-resource-builtin-section="troop-services"><h3 class="troop-desk-group-title">Troop Services</h3><div class="resource-center-grid"></div></div></section></main>');
await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
await page.addScriptTag({content:fs.readFileSync("docs/administration-layout-v3.js","utf8")});
await page.evaluate(async()=>{
 let counter=0;
 if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=> "10000000-0000-4000-8000-"+String(++counter).padStart(12,"0")});
 let layout={revision:0,items:[]}; window.patrolId="30000000-0000-4000-8000-000000000001";window.patrolB="30000000-0000-4000-8000-000000000002";window.writes=[];window.navWrites=[];window.opened=[];
 const client={async rpc(name,args){
   if(name==="get_toolbox_admin_navigation_layout"){
    if(args.p_edit)return {data:{...structuredClone(layout),legacyHidden:["eagles-nest"],patrols:[{id:window.patrolId,name:"Alpha Patrol",active:true},{id:window.patrolB,name:"Beta Patrol",active:true}]}};
    const items=structuredClone(layout.items),managedNative=items.flatMap(i=>i.sections.flatMap(s=>s.buttons.map(b=>b.native))).filter(Boolean);
    for(const item of items){item.sections=item.sections.filter(s=>!s.hidden);for(const s of item.sections)s.buttons=s.buttons.filter(b=>!b.hidden);}
    return {data:{items,managedNative}};
   }
   if(name==="save_toolbox_admin_navigation_layout"){window.writes.push(structuredClone(args));layout={revision:layout.revision+1,items:structuredClone(args.p_items)};return {data:structuredClone(layout)};}
   throw Error(name);
 }};
 let order=["overview-panel","resources","leadership-reports"];
 const el=id=>document.getElementById(id), tool=label=>({label,allowed:()=>true,open:()=>{window.opened.push(label);return true;}});
 window.editor=window.createBasecampAdministrationLayout({client,getUnit:()=>"fictional",getPatrol:()=>window.patrolId,getAdminUnit:()=>"fictional",getGeneration:()=>1,getActor:()=>"fixture",tools:{"annual-calendar":tool("Annual Calendar"),"eagles-nest":tool("Eagles Nest"),"packing-lists":tool("Packing Lists")},icon:()=>document.createElementNS("http://www.w3.org/2000/svg","svg"),editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false,readNavOrder:async()=>order,writeNavOrder:async next=>{order=next;window.navWrites.push(next);}});
 await window.editor.load();
});
const admin=page.locator("#administration-layout");
await admin.getByRole("button",{name:"Troop Desk",exact:true}).click();
const first=admin.getByRole("region",{name:"Section: Troop Information"});
const second=admin.getByRole("region",{name:"Section: Planning & Preparation"});
assert.equal(await second.getByRole("button",{name:"Packing Lists",exact:true}).count(),1);
assert.equal(await first.getByRole("button",{name:"Eagles Nest (Hidden)",exact:true}).count(),1);
await first.locator(".administration-button-row").first().dragTo(second.locator(".administration-button-row").first());
await page.getByRole("button",{name:"Save layout",exact:true}).click();
await page.waitForFunction(()=>window.writes.length===1);
await page.getByRole("button",{name:"Save layout",exact:true}).waitFor({state:"visible"});
await page.waitForFunction(()=>document.querySelector("[data-resource-target='resources-annual-calendar-nav']").hasAttribute("data-administration-native-managed"));
await page.evaluate(()=>window.editor.renderExtension("resource-center-panel",null));
const live=page.locator("#resource-center-panel");
assert.equal(await live.locator("[data-administration-destination]").count(),2);
await live.getByRole("button",{name:"Annual Calendar",exact:true}).click();
assert.deepEqual(await page.evaluate(()=>window.opened),["Annual Calendar"]);
await live.getByRole("button",{name:"Packing Lists",exact:true}).click();
assert.deepEqual(await page.evaluate(()=>window.opened),["Annual Calendar","Packing Lists"]);
const destination=await page.evaluate(()=>window.writes[0].p_items.find(i=>i.anchor==="desk").sections.find(s=>s.builtin==="planning").buttons.find(b=>b.native==="annual-calendar"));
assert.equal(destination.native,"annual-calendar");assert.equal(destination.target,"annual-calendar");
await second.getByRole("button",{name:"Annual Calendar",exact:true}).click();
assert.equal(await page.getByRole("combobox",{name:"Destination type"}).isDisabled(),true);
await page.getByRole("textbox",{name:"Button label"}).fill("Troop calendar");
await page.getByRole("button",{name:"Save Button",exact:true}).click();
await page.locator("dialog").waitFor({state:"hidden"});
assert.equal(await second.getByRole("button",{name:"Troop calendar",exact:true}).count(),1);
const nav=page.locator(".administration-layout-list");
await nav.locator('[data-nav-order-key="resources"] .administration-nav-order-grip').dragTo(nav.locator('[data-nav-order-key="overview-panel"]'));
await page.getByRole("button",{name:"Save Nav Order"}).click();
await page.waitForFunction(()=>window.navWrites.length===1);
assert.equal((await page.evaluate(()=>window.navWrites[0]))[0],"resources");
await nav.locator('[data-layout-focus="edit-packing"]').click();
for(const name of ["Backpacking","Truck Camping","Day Hikes","Summer Camp","USS Yorktown","Chuck Box"])
  assert.equal(await admin.getByRole("region",{name:"Section: "+name,exact:true}).count(),0);
await admin.getByRole("button",{name:"Add Section",exact:true}).click();
await page.getByRole("textbox",{name:"Section name"}).fill("Backpacking");
await page.getByRole("button",{name:"Save Section",exact:true}).click();
await page.locator("dialog").waitFor({state:"hidden"});
assert.equal(await admin.getByRole("region",{name:"Section: Backpacking",exact:true}).count(),1);
await page.waitForFunction(()=>window.writes.some(w=>w.p_items.find(i=>i.anchor==="packing")?.sections.some(s=>s.label==="Backpacking"&&!s.builtin)));
assert.ok(await page.evaluate(()=>window.writes.at(-1).p_items.find(i=>i.anchor==="packing").sections.some(s=>s.label==="Backpacking"&&!s.builtin)));
// New patrol resources default to all (omitted scope), optionally selected by stable IDs.
await admin.getByRole("button",{name:"Patrols",exact:true}).click();
const sites=admin.getByRole("region",{name:"Section: Sites & Resources",exact:true});
assert.equal(await admin.getByRole("region",{name:"Section: Attendance",exact:true}).count(),1);
await sites.getByRole("button",{name:"Add Button",exact:true}).click();
let dialog=page.locator("dialog");
await dialog.getByRole("textbox",{name:"Button label"}).fill("Patrol Guide");
await dialog.getByRole("combobox",{name:"Destination type"}).selectOption("website");
await dialog.getByRole("textbox",{name:"Website URL"}).fill("https://example.invalid/patrol");
assert.equal(await dialog.getByRole("checkbox",{name:"Select All",exact:true}).isChecked(),true);
assert.equal(await dialog.getByRole("checkbox",{name:"Alpha Patrol",exact:true}).isChecked(),true);
assert.equal(await dialog.getByRole("checkbox",{name:"Beta Patrol",exact:true}).isChecked(),true);
await dialog.getByRole("checkbox",{name:"Beta Patrol",exact:true}).uncheck();
await dialog.getByRole("button",{name:"Save Button",exact:true}).click();
await dialog.waitFor({state:"hidden"});
let button=await page.evaluate(()=>window.writes.at(-1).p_items.find(i=>i.anchor==="patrols").sections.find(s=>s.builtin==="patrol-sites").buttons[0]);
assert.deepEqual(button.patrolIds,["30000000-0000-4000-8000-000000000001"]);
await page.evaluate(()=>window.editor.renderExtension("patrol-center-panel",null));
assert.equal(await page.locator("#patrol-configured-resources").getByText("Patrol Guide",{exact:true}).count(),1);
await page.evaluate(()=>{window.patrolId=window.patrolB;window.editor.closeMember();window.editor.renderExtension("patrol-center-panel",null);});
assert.equal(await page.locator("#patrol-configured-resources").getByText("Patrol Guide",{exact:true}).count(),0);
await sites.getByRole("button",{name:"Patrol Guide",exact:true}).click();
assert.equal(await dialog.getByRole("checkbox",{name:"Beta Patrol",exact:true}).isChecked(),false);
await dialog.getByRole("checkbox",{name:"Select All",exact:true}).check();
await page.setViewportSize({width:390,height:820});
assert.ok(await dialog.locator(".administration-patrol-options").evaluate(e=>e.scrollWidth<=e.clientWidth+2));
assert.equal(await dialog.getByRole("checkbox",{name:"Alpha Patrol",exact:true}).evaluate(e=>e.getBoundingClientRect().width),18);
await dialog.getByRole("button",{name:"Save Button",exact:true}).click();
await dialog.waitFor({state:"hidden"});
button=await page.evaluate(()=>window.writes.at(-1).p_items.find(i=>i.anchor==="patrols").sections.find(s=>s.builtin==="patrol-sites").buttons[0]);
assert.equal(Object.hasOwn(button,"patrolIds"),false,"All remains dynamic for future patrols");
await page.evaluate(()=>{window.editor.closeMember();window.editor.renderExtension("patrol-center-panel",null);});
assert.equal(await page.locator("#patrol-configured-resources").getByText("Patrol Guide",{exact:true}).count(),1);
await page.setViewportSize({width:1440,height:900});
assert.deepEqual(errors,[]);
console.log("PASS: protected native relocation, hidden state, destination protection, actual route, independent nav-order save.");
await require("./unit-colors-and-spacing-browser.cjs")();
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
