"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const {chromium}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.setContent('<main id="main"><aside class="sidebar"><nav id="navigation"><button type="button" data-nav-key="dashboard"><svg class="nav-icon"></svg><span>Dashboard</span></button></nav></aside><nav id="account-navigation"><button type="button" data-panel="profile-panel">My Profile</button><button type="button" data-panel="my-settings-panel">My Settings</button><button type="button" data-administration-nav-item="stale">Stale custom link</button></nav><section id="administration-workspace"><div class="administration-heading-actions"></div><div id="administration-layout"></div></section><section id="custom-navigation-panel" hidden></section></main>');
  const sidebarStyles=[];
  for(const file of ["styles-v149.css","personal-themes-v2.css"])sidebarStyles.push(await page.addStyleTag({content:fs.readFileSync("docs/"+file,"utf8")}));
  await page.addStyleTag({content:fs.readFileSync("docs/administration-workspace-v1.css","utf8")});
  await page.addStyleTag({content:fs.readFileSync("docs/section-resource-buttons-v1.css","utf8")});
  await page.evaluate(()=>document.documentElement.dataset.basecampTheme="denim-linen");
  await page.addScriptTag({content:fs.readFileSync("docs/"+activeAsset("administration-layout"),"utf8")});
  await page.evaluate(async()=>{
   const id=n=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
   let serial=100;
   if(!crypto.randomUUID)Object.defineProperty(crypto,"randomUUID",{value:()=>id(serial++)});
   const button=(n,label)=>({id:id(n),label,icon:"file",kind:"website",target:"https://example.invalid/"+n,hidden:false,roles:["everyone"],display:"page"});
   const section=(n,label,buttons)=>({id:id(n),label,hidden:false,roles:["everyone"],display:"page",buttons});
   const nav=(n,label,sections)=>({id:id(n),label,icon:"book",hidden:false,roles:["everyone"],sections});
   let layout={revision:1,items:[nav(1,"Training",[section(2,"First section",[button(3,"First button"),button(4,"Second button")]),section(5,"Second section",[])])]};
   window.writes=[];
   const client={async rpc(name,args){
     if(name==="get_toolbox_admin_navigation_layout")return {data:structuredClone(layout)};
     if(name==="save_toolbox_admin_navigation_layout"){window.writes.push(structuredClone(args));layout={revision:layout.revision+1,items:structuredClone(args.p_items)};return {data:structuredClone(layout)};}
     throw Error("Unexpected RPC "+name);
   }};
   const el=id=>document.getElementById(id);
   const editor=window.createBasecampAdministrationLayout({client,getUnit:()=>"fictional",getAdminUnit:()=>"fictional",getGeneration:()=>1,getActor:()=>"fixture-admin",tools:{},icon:()=>{const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.classList.add("nav-icon");return svg;},editor:el("administration-layout"),nav:el("navigation"),panel:el("custom-navigation-panel"),enter:()=>true,listResources:async()=>[],openResource:()=>false});
   window.fixtureEditor=editor;
   await editor.load();
  });
  const custom=page.locator('#navigation > button[data-administration-nav-item]');
  const builtin=page.locator('#navigation > button[data-nav-key="dashboard"]');
  assert.equal(await custom.count(),1);
  assert.equal(await custom.getAttribute("data-nav-key"),"administration-10000000-0000-4000-8000-000000000001");
  assert.equal(await custom.locator("span").textContent(),"Training");
  assert.equal(await custom.locator("svg.nav-icon").count(),1);
  assert.equal(await custom.evaluate(b=>b.classList.contains("secondary")),false);
  assert.deepEqual(await page.locator("#account-navigation button").allTextContents(),["My Profile","My Settings"]);
  const style=button=>button.evaluate(b=>{const s=getComputedStyle(b);return [s.color,s.backgroundColor,s.borderColor,s.fontSize,s.fontWeight,s.padding,s.minHeight,s.gap];});
  assert.deepEqual(await style(custom),await style(builtin));
  await custom.click();
  assert.equal(await custom.getAttribute("aria-current"),"page");
  assert.equal(await page.locator("#custom-navigation-panel h2").textContent(),"Training");
  await builtin.evaluate(b=>b.setAttribute("aria-current","page"));
  await page.mouse.move(1200,800);
  assert.deepEqual(await style(custom),await style(builtin));
  await page.evaluate(()=>window.fixtureEditor.closeMember());
  assert.equal(await custom.getAttribute("aria-current"),null);
  // Restore the original isolated editor layout before exercising drag and drop.
  for(const sheet of sidebarStyles)await sheet.evaluate(node=>node.remove());
  await page.evaluate(()=>{const nav=document.getElementById("navigation"),aside=nav.parentElement;nav.querySelector("[data-nav-key=dashboard]").remove();aside.replaceWith(nav);document.getElementById("account-navigation").remove();});
  await page.locator(".administration-layout-list").getByRole("button",{name:/^Training/}).click();
  const first=page.getByRole("region",{name:"Section: First section"});
  const second=page.getByRole("region",{name:"Section: Second section"});
  const save=page.getByRole("button",{name:"Save layout",exact:true});
  assert.equal(await save.isDisabled(),true);
  const rows=region=>region.locator(".administration-button-row .administration-entry-title").allTextContents();
  assert.deepEqual(await rows(first),["First button","Second button"]);
  assert.equal(await first.locator(".administration-section-buttons").evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),1);
  // Verify the actual active editor (not the legacy v2 fixture) mirrors resource cards.
  const checkSectionStyle=async()=>{
   for(const mode of ["light","dark"]){
    await page.evaluate(mode=>document.documentElement.dataset.basecampAppearance=mode,mode);
    const card=await first.evaluate(node=>{
     const header=node.querySelector(".administration-section-row"),row=node.querySelector(".administration-button-row"),button=row.querySelector(".administration-entry-edit");
     return {tone:node.dataset.resourceTone,section:getComputedStyle(node).backgroundColor,header:getComputedStyle(header).backgroundColor,button:getComputedStyle(row).backgroundColor,divider:getComputedStyle(header).borderBottomWidth,height:button.getBoundingClientRect().height,fits:node.scrollWidth<=node.clientWidth+1};
    });
    assert.ok(card.tone!==undefined,"Active editor uses a section tone");
    assert.notEqual(card.header,card.section,"Header has a stronger tint in "+mode);
    assert.notEqual(card.button,card.section,"Neutral button stands apart in "+mode);
    assert.equal(card.divider,"1px");
    assert.ok(card.height>=52&&card.fits,"Resource editor fits and retains 52px edit targets: "+JSON.stringify(card));
   }
   await page.evaluate(()=>document.documentElement.dataset.basecampAppearance="light");
  };
  await checkSectionStyle();
  const tones=await page.evaluate(()=>{const a={id:"a"},b={id:"b"},item={sections:[a,b]};const before=[BasecampResourceSectionTone(item,a),BasecampResourceSectionTone(item,b)];item.sections.reverse();return {before,after:[BasecampResourceSectionTone(item,a),BasecampResourceSectionTone(item,b)]};});
  assert.deepEqual(tones.before,tones.after);assert.notEqual(...tones.before);
  await first.locator(".administration-button-row").first().dragTo(second.getByRole("button",{name:"Add Button"}));
  assert.deepEqual(await rows(first),["Second button"]);
  assert.deepEqual(await rows(second),["First button"]);
  assert.equal(await save.isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await second.locator(".administration-button-row").first().dragTo(first.locator(".administration-button-row").first());
  assert.deepEqual(await rows(first),["First button","Second button"]);
  assert.equal(await save.isDisabled(),true);
  await first.getByRole("button",{name:"First button",exact:true}).click();
  assert.equal(await page.locator("dialog.administration-editor-flyout").isVisible(),true);
  await page.getByRole("button",{name:"Cancel",exact:true}).click();
  // A config save must not persist an unrelated unsaved drag.
  await first.locator(".administration-button-row").first().dragTo(second.getByRole("button",{name:"Add Button"}));
  await second.getByRole("button",{name:"First button",exact:true}).click();
  await page.getByRole("textbox",{name:"Button label"}).fill("Renamed first");
  await page.getByRole("button",{name:"Save Button",exact:true}).click();
  await page.locator("dialog").waitFor({state:"hidden"});
  assert.deepEqual(await rows(second),["Renamed first"]);
  assert.equal(await save.isEnabled(),true);
  const writes=await page.evaluate(()=>window.writes);
  assert.equal(writes.length,1);
  assert.equal(writes[0].p_items.find(p=>p.label==="Training").sections[0].buttons[0].label,"Renamed first");
  assert.equal(writes[0].p_items.find(p=>p.label==="Training").sections[1].buttons.length,0);
  await page.getByRole("button",{name:"Discard layout changes",exact:true}).click();
  assert.deepEqual(await rows(first),["Renamed first","Second button"]);
  assert.equal(await save.isDisabled(),true);
  await page.setViewportSize({width:390,height:844});
  await checkSectionStyle();
  assert.equal(await first.locator(".administration-section-buttons").evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(" ").length),1);
  assert.deepEqual(errors,[]);
  console.log("PASS: compact configured grid, desktop drag between sections, original-order dirty reset, flyout, mobile column count.");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
