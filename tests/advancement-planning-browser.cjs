"use strict";
const assert=require("node:assert/strict"),{chromium}=require("playwright");
async function run(browser,mobile){
 const page=await browser.newPage({viewport:{width:mobile?390:1200,height:800},isMobile:mobile,hasTouch:mobile});
 try{
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><section id="leadership-advancement-planning-content"></section>');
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
  await page.getByRole("button",{name:"By Scout"}).click();
  await page.getByRole("button",{name:"Expand All"}).click();
  assert.equal(await page.locator(".ap-scout").count(),2);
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
