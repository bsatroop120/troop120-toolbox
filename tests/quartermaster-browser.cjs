"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright"),{linkedAssets}=require("./active-assets.cjs");
const html=fs.readFileSync("docs/index.html","utf8");
const fixture=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi,"");
const styles=linkedAssets(html).filter(file=>file.endsWith(".css")).map(file=>fs.readFileSync(path.join("docs",file),"utf8"));
async function run(browser,mobile,dark){
 const page=await browser.newPage({viewport:{width:mobile?390:1280,height:900},isMobile:mobile,hasTouch:mobile,colorScheme:dark?"dark":"light"});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",route=>route.abort());
 await page.route("https://qm-fixture.invalid/",route=>route.fulfill({status:200,contentType:"text/html",body:fixture}));
 await page.goto("https://qm-fixture.invalid/");
 for(const content of styles)await page.addStyleTag({content});
 await page.addScriptTag({path:"docs/quartermaster-model-v1.js"});await page.addScriptTag({path:"docs/quartermaster-v6.js"});
 await page.evaluate(({mobile,dark})=>{
  const el=id=>document.getElementById(id),show=n=>{for(;n&&n!==document.body;n=n.parentElement)n.hidden=false;};
  for(const n of document.querySelectorAll("#main > section"))n.hidden=true;
  document.body.classList.toggle("mobile-basecamp",mobile);document.documentElement.dataset.mobilePreview=String(mobile);
  document.documentElement.dataset.basecampAppearance=dark?"dark":"light";
  if(el("access-loading"))el("access-loading").hidden=true;
  show(el("leadership-quartermaster-content"));
  const sample={access:"manager",unit:"Fictional Troop",categories:[{id:"t",name:"Tents",sort_order:10}],groups:[{id:"g",name:"Fictional Coleman Tent",brand:"Coleman",model:"Four Person",category_id:"t",version:1}],patrols:[{id:"p",name:"Fictional Patrol"}],members:[],events:[],suggestions:[],assets:[
   {id:"a",group_id:"g",asset_id:"TENT-001",status:"available",condition:"good",version:1,patrol_name:"Troop"},
   {id:"b",group_id:"g",asset_id:"TENT-002",status:"checked-out",condition:"fair",version:2,patrol_name:"Troop",checkout:{recipient_type:"patrol",recipient_id:"p",recipient_name:"Fictional Patrol",expected_return:"2020-01-01"}},
   {id:"c",group_id:"g",asset_id:"TENT-003",status:"needs-repair",condition:"broken",version:1,patrol_name:"Troop"},
   {id:"d",group_id:"g",asset_id:"TENT-004",status:"retired",condition:"good",version:1,patrol_name:"Troop"}]};
  window.qmFixture=sample;window.qmCalls=[];window.confirm=()=>true;
  window.print=()=>{window.printText=document.querySelector(".qm2-print-report")?.textContent||"";};
  const client={rpc:async(name,args)=>{window.qmCalls.push({name,args});if(name==="get_toolbox_quartermaster_v2")return {data:structuredClone(sample)};if(name==="get_toolbox_qm_history")return {data:[]};if(name==="transact_toolbox_qm_assets"){for(const i of args.p_items){const a=sample.assets.find(x=>x.id===i.id);a.status="checked-out";a.version++;a.checkout={recipient_type:"patrol",recipient_id:"p",recipient_name:"Fictional Patrol",expected_return:args.p_fields.expected_return};}return {data:[]};}return {error:{message:"Unexpected fixture RPC"}};}};
  window.qm=window.createBasecampQuartermaster({client,el,getUnit:()=>"fictional",getGeneration:()=>1,admin:false});void window.qm.open();
 },{mobile,dark});
 const root=page.locator("#qm-shell");
 await root.getByRole("button",{name:"3 Total Equipment"}).waitFor();
 assert.equal(await root.locator(".qm2-stat").count(),5);
 const cards=root.locator(".qm2-dashboard>.qm2-section-card");
 assert.equal(await cards.count(),5);
 const visual=await cards.evaluateAll(nodes=>{
  const rgb=s=>(s.match(/[\d.]+/g)||[]).slice(0,3).map(Number);
  const lum=s=>rgb(s).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((a,n,i)=>a+n*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  return nodes.map(n=>{const h=n.querySelector(".qm2-section-header"),heading=h.querySelector("h3"),hs=getComputedStyle(h),body=getComputedStyle(n.querySelector(".qm2-section-body")),r=n.getBoundingClientRect();return {header:hs.backgroundColor,body:getComputedStyle(n).backgroundColor,contrast:contrast(getComputedStyle(heading).color,hs.backgroundColor),bodyContrast:contrast(body.color,getComputedStyle(n).backgroundColor),border:parseFloat(getComputedStyle(n).borderLeftWidth),top:r.top,bottom:r.bottom,overflow:n.scrollWidth-n.clientWidth};});
 });
 assert.equal(new Set(visual.map(x=>x.header)).size,5,"distinct section headers");
 for(const c of visual){assert(c.header!==c.body&&c.contrast>=4.5&&c.bodyContrast>=4.5&&c.border>=4&&c.overflow<=2,JSON.stringify(c));}
 if(mobile)for(let i=1;i<visual.length;i++)assert(visual[i].top-visual[i-1].bottom>=12,"mobile card spacing");
 const compact=cards.first().locator(".qm2-compact-link").first();
 assert.equal(await compact.evaluate(n=>getComputedStyle(n).borderTopWidth),"0px");
 if(mobile)assert((await compact.boundingBox()).height>=44,"mobile touch target");
 await compact.click();
 await root.locator(".qm2-editor").getByRole("heading",{name:"TENT-002 · Fictional Coleman Tent"}).waitFor();
 await root.locator(".qm2-editor").getByRole("button",{name:"Close",exact:true}).click();
 await cards.first().getByRole("button",{name:"View all equipment checked out",exact:true}).click();
 await root.getByText("TENT-002",{exact:true}).waitFor();
 await root.getByRole("button",{name:"Overview",exact:true}).click();
 await root.getByRole("button",{name:"1 Available",exact:true}).click();
 await root.getByText("TENT-001",{exact:true}).waitFor();
 assert.equal(await root.locator(".qm2-asset").count(),1);
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Search").fill("TENT-002");
 await root.getByText("TENT-002",{exact:true}).waitFor();
 assert.equal(await root.locator(".qm2-asset").count(),1);
 await root.getByRole("button",{name:"Print",exact:true}).click();
 const printed=await page.evaluate(()=>window.printText);
 assert(printed.includes("TENT-002")&&!printed.includes("TENT-001")&&printed.includes("Fictional Troop"));
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Status",{exact:true}).selectOption("retired");
 assert.equal(await root.locator(".qm2-asset").count(),1);
 assert.equal(await root.locator(".qm2-retired").innerText(),"Retired");
 await root.getByRole("button",{name:"Clear Filters"}).click();
 await root.getByLabel("Status",{exact:true}).selectOption("available");
 await root.getByRole("button",{name:"Check Out",exact:true}).click();
 await root.getByLabel("Recipient",{exact:true}).selectOption("p");
 await root.getByLabel("Expected return date").fill("2030-12-31");
 await root.locator("form").getByRole("button",{name:"Check Out",exact:true}).click();
 await root.getByText("Check Out completed.",{exact:true}).waitFor();
 const tx=await page.evaluate(()=>window.qmCalls.find(c=>c.name==="transact_toolbox_qm_assets"));
 assert.equal(tx.args.p_items[0].id,"a");assert.equal(tx.args.p_fields.recipient_id,"p");
 await root.getByRole("button",{name:"Overview",exact:true}).click();
 const size=await root.evaluate(n=>({client:n.clientWidth,scroll:n.scrollWidth}));
 assert(size.client>0&&size.scroll<=size.client+2,JSON.stringify(size));
 const badge=await root.locator(".qm2-checked-out").first().evaluate(n=>({color:getComputedStyle(n).color,bg:getComputedStyle(n).backgroundColor}));
 assert.notEqual(badge.color,badge.bg);assert.deepEqual(errors,[]);
 console.log("PASS",mobile?"mobile":"desktop",dark?"dark":"light","group filtering, checkout, print, layout");
 await page.close();
}
(async()=>{const b=await chromium.launch({headless:true});try{for(const mobile of [false,true])for(const dark of [false,true])await run(b,mobile,dark);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
