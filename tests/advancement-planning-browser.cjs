"use strict";
const assert=require("node:assert/strict"),{chromium}=require("playwright");
async function run(browser,mobile){
 const page=await browser.newPage({viewport:{width:mobile?390:1200,height:800},isMobile:mobile,hasTouch:mobile});
 try{
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><section id="leadership-advancement-planning-content"></section>');
  await page.addStyleTag({path:"docs/styles-v105.css"});
  await page.addStyleTag({path:"docs/advancement-planning-v1.css"});
  for(const path of ["scoutbook-overlay-v9.js","advancement-planning-categories-v1.js","advancement-planning-model-v1.js","advancement-planning-v1.js"])await page.addScriptTag({path:"docs/"+path});
  await page.evaluate(async()=>{
   const scout=(id,name,patrol,rows)=>({id,name,patrol,current_report:true,snapshot:{rank_rows:rows,badge_rows:[]}});
   const data={uploaded_at:"2026-12-20T20:00:00Z",active_count:3,scouts:[
    scout("a","Fictional A","Eagle",[["Second Class","2f","Sheet bend","__________"],["Tenderfoot","3a","Square knot",""]]),
    scout("b","Fictional B","Wolf",[["Second Class","2f","Sheet bend",""],["Tenderfoot","3a","Square knot","1/1/2025"]])
   ]};
   window.planner=window.createBasecampAdvancementPlanning({client:{rpc:async(name)=>{if(name!=="get_toolbox_advancement_planning")throw Error("Unexpected RPC");return {data};}},el:id=>document.getElementById(id),getUnit:()=>"fictional",getGeneration:()=>1});
   window.print=()=>{window.printed=document.querySelector(".ap-print-report").innerText;};
   await window.planner.open();
  });
  assert.ok((await page.locator("tbody tr").first().innerText()).includes("Sheet bend"));
  const rank=page.locator('[data-filter="rank"] summary'),patrol=page.locator('[data-filter="patrol"] summary');
  const beforeRank=await rank.boundingBox(),beforePatrol=await patrol.boundingBox(),beforeToolbar=await page.locator(".ap-toolbar").boundingBox();
  await rank.click();
  const afterRank=await rank.boundingBox(),afterPatrol=await patrol.boundingBox(),afterToolbar=await page.locator(".ap-toolbar").boundingBox();
  assert.ok(Math.abs(beforeRank.y-afterRank.y)<1&&Math.abs(beforePatrol.y-afterPatrol.y)<1&&Math.abs(beforeToolbar.y-afterToolbar.y)<1,"opening dropdown must not move controls");
  const menu=page.locator('[data-filter="rank"] .ap-choices'),label=menu.locator("label").first(),check=label.locator("input");
  const menuBox=await menu.boundingBox(),labelBox=await label.boundingBox(),checkBox=await check.boundingBox();
  assert.ok(menuBox.x>=0&&menuBox.x+menuBox.width<=await page.evaluate(()=>innerWidth),"dropdown fits viewport");
  assert.ok(Math.abs((checkBox.y+checkBox.height/2)-(labelBox.y+labelBox.height/2))<2,"checkbox aligns with label");
  await rank.click();
  await page.getByRole("button",{name:"Expand All"}).click();
  assert.ok(await page.getByText("Fictional A — Eagle",{exact:true}).first().isVisible());
  await page.getByRole("button",{name:"Collapse All"}).click();
  await page.getByRole("checkbox",{name:"Select Second Class 2f"}).check();
  await page.getByRole("button",{name:"Print Selected (1)"}).click();
  const printed=await page.evaluate(()=>window.printed);
  assert.ok(printed.includes("Fictional A")&&printed.includes("Fictional B")&&!printed.includes("Square knot"));
  await page.locator('[data-filter="category"] summary').click();
  await page.getByLabel("Cooking and Tools",{exact:true}).check();
  assert.equal(await page.locator("tbody tr").count(),1);
  await page.locator('[data-filter="category"] summary').click();
  await page.getByRole("button",{name:"By Scout"}).click();
  await page.getByRole("button",{name:"Expand All"}).click();
  assert.equal(await page.locator(".ap-scout").count(),2);
  const need=page.locator(".ap-scout-need").first(),mark=need.locator("input"),heading=need.locator("strong"),reference=need.locator(".ap-description a");
  const markBox=await mark.boundingBox(),headingBox=await heading.boundingBox(),referenceBox=await reference.boundingBox();
  assert.ok(Math.abs((markBox.y+markBox.height/2)-(headingBox.y+headingBox.height/2))<=3,"checkbox must align with requirement");
  assert.ok(Math.abs(referenceBox.x-headingBox.x)<=2,"reference must align with requirement text");
  assert.equal(await need.locator(".ap-description p").isVisible(),false,"do not repeat description");
  await page.getByRole("button",{name:"Reset Filters"}).click();
  await page.getByRole("button",{name:"By Requirement"}).click();
  assert.equal(await page.locator("tbody tr").count(),2);
  await page.getByRole("button",{name:"Print All Filtered"}).click();
  assert.ok((await page.evaluate(()=>window.printed)).includes("Square knot"));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.evaluate(()=>window.planner.close());assert.equal(await page.locator("#leadership-advancement-planning-content").innerText(),"");
  console.log("Advancement Planning "+(mobile?"mobile":"desktop")+" passed");
 }finally{await page.close();}
}
(async()=>{const browser=await chromium.launch(process.env.BASECAMP_CHROMIUM_PATH?{executablePath:process.env.BASECAMP_CHROMIUM_PATH}:{});try{await run(browser,false);await run(browser,true);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1);});
