"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium,webkit}=require("playwright"),{activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/"+activeAsset("advancement"),"utf8");
const start=source.indexOf("function renderMerit("),end=source.indexOf("// Reported partials",start);
assert.ok(start>0&&end>start);
const referenceStart=source.indexOf("function appendSuppliedReference("),referenceEnd=source.indexOf("function status(",referenceStart);assert.ok(referenceStart>=0&&referenceEnd>referenceStart);const rendering=source.slice(referenceStart,referenceEnd)+"\n"+source.slice(start,end);
async function run(engine,width){
 const browser=await engine.launch();try{
 const page=await browser.newPage({viewport:{width,height:900}});
 await page.setContent('<main id="holder"></main>');
 await page.addStyleTag({path:"docs/"+activeAsset("styles","css")});
 await page.addStyleTag({path:"docs/"+activeAsset("mobile-shell","css")});
 await page.addScriptTag({path:"docs/"+activeAsset("scoutbook-overlay")});
 await page.addScriptTag({path:"docs/"+activeAsset("merit-badge-editions")});
 await page.evaluate(({rendering,width})=>{
  document.body.classList.toggle("mobile-basecamp",width<600);
  const holder=document.getElementById("holder"),SB=window.BasecampScoutbookOverlay,editions=window.BasecampMeritBadgeEditions,fields=[];
  const key=(a,b)=>a+"|"+b,clearFields=()=>{holder.replaceChildren();fields.length=0;};
  function textNode(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  const createWorkbookGroup=s=>s,officialBadge=()=>({remainingReports:[{year:2022,remaining:"2, 2b",stale:false}]}),appendEditionMeta=(n,w)=>n.append(w.effective_from),reportedPartial=()=>true,counts=()=>{};
  const registerField=(group,f)=>{f.input.readOnly=group.can_edit!==true;fields.push(f);};
  const fn=new Function("clearFields","key","textNode","createWorkbookGroup","officialBadge","SB","appendEditionMeta","reportedPartial","registerField","holder","counts","editions",rendering+"\nreturn renderMerit;")(clearFields,key,textNode,createWorkbookGroup,officialBadge,SB,appendEditionMeta,reportedPartial,registerField,holder,counts,editions);
  window.__fields=fields;
  window.__render=(canEdit,state)=>fn([{id:"wb",scout_id:"s",badge_key:"fictional",title:"Fictional badge",provided_reference:state==="review"?{body:"Fictional supplied reference wording."}:null,effective_from:"2022-01-01",state,reason:"Needs review",preview_edition:"2022-01-01",preview:[{id:"5",number:"5",hint:"Fictional preview",depth:0}],requirements:[{id:"1",number:"1",hint:"Fictional completed",note_id:"9001",depth:0},{id:"2",number:"2",hint:"Fictional parent",note_id:"9002",depth:0},{id:"2.1",number:"2a",hint:"Fictional completed child",note_id:"9003",depth:1},{id:"2.2",number:"2b",hint:"Fictional outstanding",description:"Fictional complete instruction: prepare a demonstration and explain its result.",note_id:"1",depth:1}]}],[{workbook_id:"wb",requirement_id:"1",answer:"Old saved note",version:7},{workbook_id:"wb",requirement_id:"9001",answer:"Completed saved note",version:4}],[{scout_id:"s",display_name:"Fictional Scout",can_edit:canEdit}]);
  window.__render(true,"ready");
 },{rendering,width});
 assert.equal(await page.locator(".mb-requirement").count(),4);
 assert.equal(await page.locator(".mb-requirement[data-completed=true]:visible").count(),0);
 await page.getByLabel("Show Completed Requirements").check();
 assert.equal(await page.locator(".mb-requirement[data-completed=true]:visible").count(),2);
 assert.equal(await page.locator("#mb-answer-wb-1").inputValue(),"Old saved note");
 assert.equal(await page.getByText("Requirement 2b — Fictional complete instruction: prepare a demonstration and explain its result.",{exact:true}).count(),1);
 assert.equal(await page.locator("#mb-answer-wb-1").evaluate(e=>e.readOnly),false);
 assert.equal(await page.getByLabel("Saved notes for 1 (read-only)").inputValue(),"Completed saved note");
 assert.equal(await page.getByLabel("Saved notes for 1 (read-only)").evaluate(e=>e.readOnly),true);
 assert.equal(await page.evaluate(()=>window.__fields.find(f=>f.id==="1").version),7);
 await page.evaluate(()=>window.__render(false,"ready"));
 assert.equal(await page.locator("#mb-answer-wb-1").evaluate(e=>e.readOnly),true);
 await page.evaluate(()=>window.__render(true,"review"));
 assert.equal(await page.getByText("Fictional supplied reference wording.",{exact:true}).count(),1);
 assert.equal(await page.locator(".mb-requirement").count(),5);
 assert.equal(await page.getByText("Full library requirement list — 2022-01-01").count(),1);
 assert.equal(await page.locator("#mb-answer-wb-1").inputValue(),"Old saved note");
 }finally{await browser.close();}
}
(async()=>{await run(chromium,1100);await run(chromium,390);await run(webkit,390);console.log("PASS: library-backed requirements, stable note IDs, completion locks, staff read-only and review preview on desktop and mobile.");})().catch(e=>{console.error(e);process.exitCode=1;});
