"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{chromium}=require("playwright");
module.exports=async function(){
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  await page.setContent(String.raw`<html><head></head><body><main id="main"><div class="panel">
<section id="resource-center-panel"><div class="troop-desk-group"><h3>Troop Information</h3><div class="resource-center-grid"><button class="resource-center-card">One</button></div></div><div class="troop-desk-group"><h3>Planning</h3><div class="resource-center-grid"><button class="resource-center-card">Two</button></div></div></section>
<section id="leadership-center"><div class="troop-desk-group"><h3>PLC</h3></div></section><section id="packing-center"><div class="troop-desk-group"><h3>Camping</h3></div></section>
<section id="custom-navigation-panel"><div class="administration-navigation-page"><h2>Custom</h2><section class="administration-group"><h3>Custom section</h3></section></div></section><section id="administration-workspace"><div id="administration-layout"><section class="administration-custom-section" data-section-background-scope="desk"><h3>Editor Troop Desk section</h3></section><section class="administration-custom-section" data-section-background-scope="dashboard" style="background-color:rgb(216, 226, 236)"><h3>Editor Dashboard section</h3></section></div></section>
<section id="dashboard-panel"><div class="troop-desk-group" style="background-color:rgb(210, 220, 230)"><h3>Dashboard section</h3></div></section>
<section id="upcoming-events-panel"><div class="troop-desk-group" style="background-color:rgb(211, 221, 231)"></div></section><section id="pictures-albums-panel"><div class="troop-desk-group" style="background-color:rgb(212, 222, 232)"></div></section><section id="patrol-center-panel"><div class="troop-desk-group" style="background-color:rgb(213, 223, 233)"></div></section><section id="new-scouts-parents-panel"><div class="troop-desk-group" style="background-color:rgb(214, 224, 234)"></div></section><section id="my-scouts-panel"><div class="troop-desk-group" style="background-color:rgb(215, 225, 235)"></div></section>
<section id="my-settings-panel"><h2>My Settings</h2><section id="my-settings-color-scheme" hidden></section><section id="my-settings-section-background" data-settings-pane="section-background"><div class="section-background-choices" role="radiogroup"><label><input type="radio" data-section-background-choice="linen"><span class="section-background-swatch" data-section-color="linen"></span>Linen</label><label><input type="radio" data-section-background-choice="light-blue"><span class="section-background-swatch" data-section-color="light-blue"></span>Light Blue</label><label><input type="radio" data-section-background-choice="sage-green"><span class="section-background-swatch" data-section-color="sage-green"></span>Sage Green</label><label><input type="radio" data-section-background-choice="light-gray"><span class="section-background-swatch" data-section-color="light-gray"></span>Light Gray</label><label><input type="radio" data-section-background-choice="none"><span class="section-background-swatch" data-section-color="none"></span>None</label></div><div id="section-background-preview" class="section-background-preview" data-section-background="linen"><div class="section-background-preview-card"></div></div><button id="section-background-save" disabled>Save</button><button id="section-background-reload" hidden>Retry</button><p id="section-background-status"></p><button id="theme-save" disabled>Save theme</button><button id="theme-reload" hidden>Retry</button><p id="theme-status"></p></section>${fs.readFileSync("docs/index.html","utf8").match(/<section id="my-settings-document-viewer"[\s\S]*?<\/section>/)[0].replace(" hidden>",">")}</section>
</div></main></body></html>`);
  await page.addStyleTag({path:"docs/google-docs-html-v1.css"});
  await page.addStyleTag({content:fs.readFileSync("docs/section-resource-buttons-v1.css","utf8")});
  await page.addScriptTag({content:fs.readFileSync("docs/personal-themes-v1.js","utf8")});
  await page.evaluate(async()=>{
   window.state={unit:"unit-a",records:{"unit-a":{theme:"cedar",section_background:"light-blue"},"unit-b":null},writes:[]};
   const client={from(table){if(table!=="toolbox_unit_theme")throw Error(table);return {select(){return this},eq(key,value){if(key!=="unit_id")throw Error(key);this.unit=value;return this},async maybeSingle(){return {data:window.state.records[this.unit],error:null}}}},async rpc(name,args){window.state.writes.push([name,args.p_unit_id,args.p_show??args.p_background]);const rec=window.state.records[args.p_unit_id]||{theme:"denim-linen",section_background:"linen"};if(name==="save_toolbox_unit_pdf_navigation")rec.show_pdf_navigation=args.p_show;else rec.section_background=args.p_background;window.state.records[args.p_unit_id]=rec;return {error:null}}};
   window.colors=window.createBasecampPersonalTheme({client,el:id=>document.getElementById(id),message(){},getUnit:()=>window.state.unit,getActor:()=>"admin",getGeneration:()=>1,canManage:()=>true});
   await window.colors.load();
  });
  const pdfToggle=page.locator("#pdf-navigation-controls");
  assert.ok(await page.locator("#my-settings-panel>h2").isHidden());
  assert.equal(await page.locator("#pdf-navigation-save").textContent(),"Save Settings");
  assert.equal(await pdfToggle.evaluate(e=>e.offsetWidth),16);
  assert.equal(await pdfToggle.isChecked(),false);
  await pdfToggle.check();await page.locator("#pdf-navigation-save").click();
  await page.waitForFunction(()=>document.documentElement.getAttribute("data-basecamp-pdf-controls")==="true");
  assert.deepEqual(await page.evaluate(()=>window.state.writes.at(-1)),["save_toolbox_unit_pdf_navigation","unit-a",true]);
  const cssColor=async selector=>page.locator(selector).first().evaluate(n=>getComputedStyle(n).backgroundColor);
  const swatches=await page.locator(".section-background-swatch").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));
  assert.equal(new Set(swatches).size,5,"all five swatches must render distinctly");
  assert.equal(swatches[0],"rgb(241, 238, 231)");assert.equal(swatches[2],"rgb(226, 235, 221)");assert.equal(swatches[3],"rgb(233, 234, 236)");assert.equal(swatches[4],"rgb(255, 255, 255)");
  const colorSelector="#resource-center-panel .troop-desk-group";
  assert.equal(await cssColor(colorSelector),swatches[1],"unit setting applies its saved Light Blue color");assert.equal(await cssColor("#administration-layout [data-section-background-scope=desk]"),swatches[1],"visual editor mirrors the unit color");const editorDashboardBefore=await cssColor("#administration-layout [data-section-background-scope=dashboard]");
  for(const selector of ["#resource-center-panel .troop-desk-group","#leadership-center .troop-desk-group","#packing-center .troop-desk-group","#custom-navigation-panel .administration-group"]){assert.equal(await page.locator(selector).first().evaluate(n=>getComputedStyle(n).marginBottom),"28px",selector+" has exact inter-section gap");assert.equal(await page.locator(selector).first().evaluate(n=>getComputedStyle(n).borderTopWidth),"1px",selector+" has consistent section border");}
  const excluded=["#dashboard-panel","#upcoming-events-panel","#pictures-albums-panel","#patrol-center-panel","#new-scouts-parents-panel","#my-scouts-panel"];
  const excludedBefore=[];for(const selector of excluded)excludedBefore.push(await cssColor(selector+" .troop-desk-group"));
  const buttons=await page.locator("#resource-center-panel .resource-center-card").evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundColor));assert.notEqual(buttons[0],buttons[1],"existing automatic button color differences remain");
  for(const choice of ["linen","light-blue","sage-green","light-gray","none"]){
   const radio=page.locator('[data-section-background-choice="'+choice+'"]');await radio.check();
   const expected=await radio.evaluate(n=>n.dataset.sectionBackgroundChoice);
   const previewColor=await page.locator("#section-background-preview .section-background-preview-card").evaluate(n=>getComputedStyle(n).backgroundColor);
   const actual=await cssColor(colorSelector);assert.equal(actual,previewColor,"live preview and page surfaces match for "+expected);assert.equal(await cssColor("#administration-layout [data-section-background-scope=desk]"),previewColor,"editor preview follows the unit color for "+expected);assert.equal(await cssColor("#administration-layout [data-section-background-scope=dashboard]"),editorDashboardBefore,"Dashboard editor background stays unchanged");
   await page.locator("#section-background-save").click();
   await page.waitForFunction(choice=>window.state.writes.at(-1)?.[2]===choice,choice);assert.deepEqual(await page.evaluate(()=>window.state.writes.at(-1)),["save_toolbox_unit_section_background","unit-a",choice]);
   assert.equal(await cssColor("#resource-center-panel .resource-center-card"),buttons[0],"button colors unchanged for "+choice);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.basecampTheme),"cedar","existing Color Scheme retained");
  await page.evaluate(async()=>{window.state.unit="unit-b";window.colors.reset();await window.colors.load();});
  assert.equal(await pdfToggle.isChecked(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.basecampSectionBackground),"linen","new unit defaults to Linen");
  await page.locator('[data-section-background-choice="none"]').check();await page.locator("#section-background-save").click();
  await page.evaluate(async()=>{window.state.unit="unit-a";window.colors.reset();await window.colors.load();});
  assert.equal(await pdfToggle.isChecked(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.basecampSectionBackground),"none","unit settings remain isolated");
  await page.evaluate(()=>document.documentElement.dataset.basecampAppearance="dark");await page.locator(":root").evaluate(n=>n.dataset.basecampSectionBackground="light-blue");assert.equal(await cssColor(colorSelector),"rgb(41, 58, 73)","dark mode uses a readable light-blue equivalent");await page.setViewportSize({width:390,height:844});assert.equal(await page.locator(colorSelector).first().evaluate(n=>getComputedStyle(n).marginBottom),"28px","mobile keeps the same 28px inter-section gap");
  for(let i=0;i<excluded.length;i++){assert.equal(await cssColor(excluded[i]+" .troop-desk-group"),excludedBefore[i],excluded[i]+" keeps original background");assert.notEqual(await page.locator(excluded[i]+" .troop-desk-group").evaluate(n=>getComputedStyle(n).marginBottom),"28px",excluded[i]+" remains outside spacing changes");}
  const editor=fs.readFileSync("docs/administration-layout-v3.js","utf8");assert.doesNotMatch(editor,/administration-section-color-field|selectedBackground|attributes\.background/);
  const manifest=fs.readFileSync("docs/administration-workspace-v1.js","utf8");assert.match(manifest,/\["Colors", \["my-settings-panel:color-scheme", "my-settings-panel:section-background"\]\]/);
  console.log("PASS: five distinct swatches, live preview, unit persistence/isolation, 28px allowlist, excluded backgrounds, unchanged button palette and Color Scheme, removed per-section controls.");
 }finally{await browser.close();}
};
if(require.main===module)module.exports().catch(error=>{console.error(error);process.exitCode=1;});
