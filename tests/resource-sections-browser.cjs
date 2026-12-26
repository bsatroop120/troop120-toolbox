"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {chromium,webkit}=require("playwright");
const {activeAsset}=require("./active-assets.cjs");
const source=fs.readFileSync("docs/index.html","utf8").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<meta\b[^>]*http-equiv=["\']Content-Security-Policy["\'][^>]*>/gi,"");
async function run(engine,mobile){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:mobile?390:1200,height:900},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.abort());
  await page.setContent(source);
  await page.evaluate(mobile=>{
   const $=id=>document.getElementById(id);
   document.documentElement.dataset.mobilePreview=String(mobile);
   document.body.classList.toggle("mobile-basecamp",mobile);
   $("workspace").hidden=false;
   if(!$("mobile-bottom-nav")){const b=document.createElement("nav");b.id="mobile-bottom-nav";document.body.append(b);}
   const sections=[{id:"11111111-1111-1111-1111-111111111111",area:"advancement",title:"Skills Practice",sort_order:0,version:1},{id:"22222222-2222-2222-2222-222222222222",area:"troop-desk",title:"Forms",sort_order:0,version:1}];
   const rows=[{id:"p",category:"advancement-resources",title:"Saved Playbook",url:"https://example.invalid/playbook",body:"",version:1},{id:"s",category:"troop-services",title:"Saved Service",url:"https://example.invalid/service",body:"",version:1},{id:"written",category:"troop-services",title:"Written Field Guide",url:null,body:"# Field Guide\nBring water\n## Arrival\n- Check in",card_type:"written",version:1},{id:"c",category:"custom-"+sections[0].id,title:"Saved Skill",url:"https://example.invalid/skill",body:"",version:1},{id:"d",category:"custom-"+sections[1].id,title:"Saved Form",url:"https://example.invalid/form",body:"",version:1}];
   for(const [n,area,title,link] of [["4","new-scouts-parents","Family Tips","family"],["5","packing-lists","Packing Tips","packing"],["6","plc-leadership","Leadership Tips","leadership"]]){
    const id=n.repeat(8)+"-"+n.repeat(4)+"-"+n.repeat(4)+"-"+n.repeat(4)+"-"+n.repeat(12);
    sections.push({id,area,title,sort_order:0,version:1});
    rows.push({id:"extra-"+n,category:"custom-"+id,title:"Saved "+title,url:"https://example.invalid/"+link,body:"Fictional resource",version:1});
   }
   rows.forEach(r=>{r.visible_roles=r.id==="p"?["parent"]:["everyone"];r.hidden=false;});
   sections.forEach(s=>{s.visible_roles=["everyone"];s.hidden=false;});
   const builtins=[
    ["rank","advancement","Rank","fixed"],["merit-badges","advancement","Merit Badges","fixed"],["playbook","advancement","Playbook","rename"],
    ["troop-information","troop-desk","Troop Information"],["planning-preparation","troop-desk","Planning & Preparation"],["troop-services","troop-desk","Troop Services"],
    ["welcome","new-scouts-parents","Welcome"],["handbook","new-scouts-parents","Parent & Scout Handbook"],["orientation","new-scouts-parents","Orientation Slideshow"],["first-campout","new-scouts-parents","First Campout Gear"],
    ["backpacking","packing-lists","Backpacking"],["truck-camping","packing-lists","Truck Camping"],["day-hikes","packing-lists","Day Hikes"],["summer-camp","packing-lists","Summer Camp"],["uss-yorktown","packing-lists","USS Yorktown"],["chuck-box","packing-lists","Chuck Box"],
    ["plc","plc-leadership","Patrol Leaders’ Council"],["troop-operations","plc-leadership","Troop Operations"],["program-planning","plc-leadership","Program Planning"]
   ].map(([key,area,title,mode])=>({key,area,title,mode:mode||"configurable",version:0,visible_roles:["everyone"],hidden:false,allowed:true}));
   let legacy=true,initialized=false;
   window.useNewResourceUnit=()=>{legacy=false;};
   window.useLegacyResourceUnit=()=>{legacy=true;};
   rows.push({id:"starter-preview",category:"builtin-welcome",title:"Generic welcome card",url:null,body:"Fictional generic content",version:1,visible_roles:["everyone"],hidden:false});
   rows.forEach((r,i)=>Object.assign(r,{card_type:r.card_type||null,description:"",card_icon:null,checklist_items:[],sort_order:i}));
   const checks=new Map();
   let documentSourcesEnabled=false;
   const uploadedFiles=[];
   window.enableDocumentSources=()=>{documentSourcesEnabled=true;};
   window.lastDocumentRequest=null;
   const fakeDocumentInvoke=async(name,{body,headers})=>{
     let p=body,uploadData=null;
     if(body instanceof Blob){
       if(body.type!=="application/octet-stream"||headers?.["Content-Type"]!=="application/octet-stream")throw Error("Expected raw document frame");
       const n=new DataView(await body.slice(0,4).arrayBuffer()).getUint32(0);
       if(n<2||n>4096||body.size<=4+n)throw Error("Invalid metadata frame");
       p=JSON.parse(await body.slice(4,4+n).text());uploadData=body.slice(4+n);
     }
     if(name!=="resource-document-sources"||p.unit_id!=="fixture-unit")throw Error("Wrong document source endpoint or unit");
     window.lastDocumentRequest=p;
     if(p.action==="capabilities")return {data:{native_upload:documentSourcesEnabled,connected_folder:documentSourcesEnabled},error:null};
     if(!documentSourcesEnabled)return {data:null,error:{message:"Unavailable"}};
     if(p.action==="list"){
       const card=rows.find(r=>r.id===p.resource_id&&r.card_type==="connected-folder");
       if(!card)throw Error("Wrong folder card");
       return {data:{files:[{id:"fixture_file_12345",name:"Fictional meeting plan",url:"https://drive.google.com/open?id=fixture_file_12345",mime_type:"application/pdf"}]},error:null};
     }
     if(p.action==="upload"){
       const card=rows.find(r=>r.id===p.resource_id&&r.card_type==="native-upload");
       if(!card||p.file_name!=="minutes.txt"||p.mime_type!=="text/plain"||!uploadData||await uploadData.text()!=="Fictional minutes")throw Error("Invalid upload");
       const id="77777777-7777-7777-7777-777777777777";
       uploadedFiles.push({id,resource_id:card.id,file_name:p.file_name,mime_type:p.mime_type,state:"ready",size_bytes:uploadData.size,object_name:"fixture-unit/"+card.id+"/"+id,created_at:"2026-12-13T00:00:00Z"});
       return {data:{uploaded:true},error:null};
     }
     const f=uploadedFiles.find(f=>f.id===p.file_id);
     if(!f)return {data:null,error:{message:"Missing file"}};
     if(p.action==="download")return {data:new Blob(["Fictional minutes"],{type:"application/octet-stream"}),error:null};
     if(p.action==="delete"){uploadedFiles.splice(uploadedFiles.indexOf(f),1);return {data:{removed:true},error:null};}
     throw Error("Unexpected document action");
   };
   function assertTransferPayload(p){
    if(Object.keys(p).sort().join(",")!=="p_copy,p_destination,p_expected_version,p_resource_id,p_unit_id")throw Error("Transfer must not accept client-supplied content or permissions");
   }
   const publishedPacking=[{id:"fictional-patrol-pack",category:"backpacking",title:"Backpacking Patrol Pack List"},{id:"fictional-scout-pack",category:"backpacking",title:"Backpacking Scout Pack List"},{id:"fictional-truck-pack",category:"truck-camping",title:"Truck Camp Pack List"}];
   window.openedPublishedPacking=null;
   window.hideFixturePacking=hidden=>{builtins.find(s=>s.key==="truck-camping").allowed=!hidden;};
   window.sectionTest={listPublishedPacking:async()=>publishedPacking,openPublishedPacking:(category,id)=>{window.openedPublishedPacking=[category,id];},client:{functions:{invoke:fakeDocumentInvoke},from(table){let result=table==="toolbox_resource_sections"?sections.slice():table==="toolbox_resource_files"?uploadedFiles.slice():rows.slice();return {select(){return this;},eq(k,v){if(k!=="unit_id")result=result.filter(x=>x[k]===v);return this;},in(k,v){result=result.filter(x=>v.includes(x[k]));return this;},order(){return this;},limit(){return Promise.resolve({data:result,error:null});}};},rpc(name,p){
    if(name==="get_toolbox_resource_builtin_sections")return Promise.resolve({data:{sections:builtins.map(x=>({...x})),legacy_unit:legacy,can_initialize:!legacy&&!initialized},error:null});
    if(name==="save_toolbox_resource_builtin_section"){
      const row=builtins.find(s=>s.key===p.p_section_key);
      if(!row||row.mode==="fixed"||row.version!==p.p_expected_version)return Promise.resolve({data:null,error:{message:"Protected or stale"}});
      const record={...row,title:p.p_title,visible_roles:p.p_visible_roles,hidden:p.p_hidden,allowed:!p.p_hidden,version:row.version+1};
      builtins.splice(builtins.indexOf(row),1,record);window.lastBuiltinSave=record;
      return Promise.resolve({data:{...record},error:null});
    }
    if(name==="initialize_toolbox_resource_starters"){
      if(legacy)return Promise.resolve({data:null,error:{message:"Not new unit"}});
      const inserted=initialized?0:1;initialized=true;window.startersInitialized=true;
      if(inserted)rows.push({id:"seeded",category:"builtin-welcome",title:"Seeded generic welcome",body:"Fictional",url:null,version:1,visible_roles:["everyone"],hidden:false,card_type:"written",description:"",card_icon:null,checklist_items:[],sort_order:rows.length});
      return Promise.resolve({data:inserted,error:null});
    }
    if(name==="get_toolbox_resource_master_checks")return Promise.resolve({data:[...(checks.get(p.p_card_id)||[])],error:null});
    if(name==="set_toolbox_resource_master_check"){
      const checked=new Set(checks.get(p.p_card_id)||[]);
      if(p.p_item_id===null)checked.clear();else if(p.p_checked)checked.add(p.p_item_id);else checked.delete(p.p_item_id);
      checks.set(p.p_card_id,checked);return Promise.resolve({data:[...checked],error:null});
    }
    if(name==="reorder_toolbox_resource_cards"){
      const ordered=p.p_order.map((id,i)=>rows.find(r=>r.id===id&&r.version===p.p_versions[i]&&r.category===p.p_category));
      if(ordered.some(r=>!r))return Promise.resolve({data:null,error:{message:"Stale"}});
      const result=ordered.map((r,i)=>({...r,sort_order:i,version:r.version+1}));
      result.forEach((r,i)=>rows.splice(rows.indexOf(ordered[i]),1,r));return Promise.resolve({data:result,error:null});
    }
    if(name==="transfer_toolbox_resource"){
    const original=rows.find(r=>r.id===p.p_resource_id&&r.version===p.p_expected_version);
    if(!original||p.p_unit_id!=="fixture-unit")return Promise.resolve({data:null,error:{message:"Resource changed"}});
    assertTransferPayload(p);
    const record={...original,id:p.p_copy?"copy-"+(rows.length+1):original.id,category:p.p_destination,version:p.p_copy?1:original.version+1,sort_order:rows.length};
    if(p.p_copy)rows.push(record);else rows.splice(rows.indexOf(original),1,record);
    window.lastResourceTransfer=record;
    return Promise.resolve({data:{...record},error:null});
   }if(name==="save_toolbox_resource"||name==="save_toolbox_resource_with_visibility"||name==="save_toolbox_resource_card"){
    if(p.p_unit_id!=="fixture-unit")return Promise.resolve({data:null,error:{message:"Wrong unit"}});
    const original=rows.find(r=>r.id===p.p_resource_id);
    if(p.p_resource_id&&(!original||original.version!==p.p_expected_version))return Promise.resolve({data:null,error:{message:"Resource changed"}});
    const record={id:original?.id||"copy-"+(rows.length+1),category:p.p_category,title:p.p_title,url:p.p_url,body:p.p_body,version:original?original.version+1:1,visible_roles:p.p_visible_roles||original?.visible_roles||["everyone"],hidden:p.p_hidden??original?.hidden??false,card_type:p.p_card_type??null,description:p.p_description||"",card_icon:p.p_card_icon||null,checklist_items:p.p_checklist_items||[],sort_order:original?.sort_order??rows.length};
    window.lastResourceSave=record;
    if(original)rows.splice(rows.indexOf(original),1,record);else rows.push(record);
    return Promise.resolve({data:record,error:null});
   }if(name==="add_toolbox_resource_section"||name==="save_toolbox_resource_section_with_visibility"){
    const old=sections.find(s=>s.id===p.p_section_id&&s.version===p.p_expected_version);
    if(p.p_section_id&&!old)return Promise.resolve({data:null,error:{message:"Stale section"}});
    const row={id:old?.id||"33333333-3333-3333-3333-333333333333",area:p.p_area,title:p.p_title,sort_order:old?.sort_order??Math.max(-1,...sections.filter(s=>s.area===p.p_area).map(s=>s.sort_order))+1,version:old?old.version+1:1,visible_roles:p.p_visible_roles||["everyone"],hidden:p.p_hidden??false};
    if(old)sections.splice(sections.indexOf(old),1,row);else sections.push(row);
    window.lastSectionSave=row;return Promise.resolve({data:{...row},error:null});
   }
   if(name==="rename_toolbox_resource_section"){
    const row=sections.find(s=>s.id===p.p_section_id&&s.version===p.p_expected_version);
    if(p.p_unit_id!=="fixture-unit"||!row)return Promise.resolve({data:null,error:{message:"Stale section"}});
    const updated={...row,title:p.p_title,version:row.version+1};sections.splice(sections.indexOf(row),1,updated);
    return Promise.resolve({data:{...updated},error:null});
   }
   if(name==="reorder_toolbox_resource_sections"){
    const ordered=p.p_order.map((id,i)=>sections.find(s=>s.id===id&&s.area===p.p_area&&s.version===p.p_versions[i]));
    if(p.p_unit_id!=="fixture-unit"||ordered.some(s=>!s)||new Set(p.p_order).size!==ordered.length||ordered.length!==sections.filter(s=>s.area===p.p_area).length)return Promise.resolve({data:null,error:{message:"Stale order"}});
    const updates=ordered.map((s,i)=>({...s,sort_order:i,version:s.version+1}));
    updates.forEach((s,i)=>{sections.splice(sections.indexOf(ordered[i]),1,s);});
    return Promise.resolve({data:updates.map(s=>({...s})),error:null});
   }
   if(name==="remove_toolbox_resource_section"){sections.splice(sections.findIndex(x=>x.id===p.p_section_id),1);return Promise.resolve({data:true,error:null});}throw Error(name);}},el:$,message:(id,value)=>{$(id).textContent=value;},icon:()=>document.createElement("span"),getUnit:()=>"fixture-unit",getAdminUnit:()=>"fixture-unit",getGeneration:()=>1};
   window.confirm=()=>true;
   window.prompt=()=>"Renamed Section";
  },mobile);
  await page.addStyleTag({path:"docs/"+activeAsset("mobile-section-cards","css")});
  await page.addStyleTag({path:"docs/resource-management-v1.css"});
  await page.addStyleTag({path:"docs/resource-center-v9.css"});
  await page.addStyleTag({path:"docs/structured-document-viewer-v1.css"});
  await page.addStyleTag({path:"docs/personal-button-colors-v3.css"});
  await page.addStyleTag({path:"docs/"+activeAsset("section-resource-buttons","css")});
  await page.addScriptTag({path:"docs/structured-document-viewer-v1.js"});
  await page.addScriptTag({path:"docs/"+activeAsset("resources")});
  await page.evaluate(()=>{window.resources=window.createToolboxResources(window.sectionTest);});
  if(mobile)await page.addScriptTag({path:"docs/"+activeAsset("mobile-section-cards")});
  await page.evaluate(async()=>{document.getElementById("advancement-navigation").hidden=false;await resources.openPlaybook();});
  assert.equal(await page.locator('#advancement-playbook-links a[href="https://example.invalid/playbook"]').count(),1);
  assert.equal(await page.locator('nav[data-custom-advancement-section] a[href="https://example.invalid/skill"]').count(),1);
  if(mobile){
   const group=page.locator('[data-custom-mobile-group]').filter({hasText:"Skills Practice"});
   await group.waitFor({state:"attached"});
   await group.evaluate(b=>b.click());
   assert.equal(await page.locator('nav[data-custom-advancement-section]').getAttribute("data-mobile-current"),"");
   assert.equal(await page.locator('nav[data-custom-advancement-section]').evaluate(n=>getComputedStyle(n).display),"grid");
  }
  await page.evaluate(async()=>{resources.closePlaybook();document.getElementById("advancement-navigation").hidden=true;document.getElementById("resource-center-panel").hidden=false;await resources.openDesk();});
  assert.equal(await page.locator('#troop-desk-services-grid a[href="https://example.invalid/service"]').count(),1);
  assert.equal(await page.locator('#resource-center-panel a[href="https://example.invalid/form"]').count(),1);
  await page.getByRole("button",{name:"Open Written Field Guide in document reader",exact:true}).click();
  await page.getByRole("heading",{name:"Written Field Guide",exact:true}).waitFor();
  assert.equal(await page.locator(".structured-document-toc").isVisible(),true);
  assert.equal(await page.locator("#resource-center-panel").isVisible(),false);
  await page.getByRole("button",{name:"← Back to resources",exact:true}).click();
  assert.equal(await page.locator("#resource-center-panel").isVisible(),true);
  await page.evaluate(async()=>{resources.closeDesk();document.getElementById("resource-center-panel").hidden=true;document.getElementById("welcome-panel").hidden=false;await resources.openAdditionalArea("new-scouts-parents");});
  assert.equal(await page.locator('#welcome-panel [data-saved-area-resource] a[href="https://example.invalid/family"]').count(),1);
  assert.match(await page.locator('#welcome-panel [data-saved-area-resource="welcome"]').textContent(),/Generic welcome card/);
  await page.evaluate(async()=>{window.useNewResourceUnit();await resources.openAdditionalArea("new-scouts-parents");});
  assert.equal(await page.locator("#welcome-panel .welcome-hero").isVisible(),false);
  assert.equal(await page.locator('#welcome-panel [data-saved-area-resource="welcome"]').isVisible(),true);
  await page.evaluate(async()=>{window.useLegacyResourceUnit();await resources.openAdditionalArea("new-scouts-parents");});
  assert.equal(await page.locator("#welcome-panel .welcome-hero").isVisible(),true);
  await page.evaluate(async()=>{document.getElementById("welcome-panel").hidden=true;document.getElementById("packing-panel").hidden=false;await resources.openAdditionalArea("packing-lists");});
  assert.equal(await page.locator('#welcome-panel [data-saved-area-resource]').count(),0);
  assert.equal(await page.locator('#packing-panel [data-saved-area-resource] a[href="https://example.invalid/packing"]').count(),1);
  const packingHome=page.locator("#packing-center");
  assert.equal(await packingHome.getByRole("group",{name:"Backpacking",exact:true}).getByRole("button",{name:"Backpacking Scout Pack List",exact:true}).count(),1);
  await packingHome.getByRole("button",{name:"Backpacking Patrol Pack List",exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.openedPublishedPacking),["backpacking","fictional-patrol-pack"]);
  await page.evaluate(async()=>{window.hideFixturePacking(true);await resources.openAdditionalArea("packing-lists");});
  assert.equal(await packingHome.getByRole("button",{name:"Truck Camp Pack List",exact:true}).count(),0,"Hidden builtin sections do not expose their imported lists");
  await page.evaluate(async()=>{window.hideFixturePacking(false);await resources.openAdditionalArea("packing-lists");});
  assert.equal(await packingHome.getByRole("button",{name:"Truck Camp Pack List",exact:true}).count(),1);
  assert.equal(await page.locator("#packing-reader").isVisible(),false,"Opening directory never auto-opens a checklist");
  for(const mode of ["light","dark"]){
    await page.evaluate(mode=>{document.documentElement.dataset.basecampAppearance=mode;document.documentElement.dataset.basecampButtonColors="navy-cream";},mode);
    const card=packingHome.getByRole("button",{name:"Backpacking Patrol Pack List",exact:true});
    // A preceding click can leave :hover active on desktop or touch emulation.
    // Verify the appropriate exact palette color, rather than treating hover as a defect.
    const visual=await card.evaluate(b=>({background:getComputedStyle(b).backgroundColor,hover:b.matches(":hover"),height:b.getBoundingClientRect().height,width:b.getBoundingClientRect().width}));
    assert.equal(visual.background,visual.hover?"rgb(52, 78, 104)":"rgb(36, 59, 83)","Packing cards use the same personal palette");
    assert.ok(visual.height>=44&&visual.width>0,"Packing directory tiles retain usable targets");
    const groups=await packingHome.locator("#packing-resource-groups > .troop-desk-group").evaluateAll(groups=>groups.map(group=>[...group.querySelectorAll(".resource-center-grid > :is(button,a).resource-center-card")].map(button=>({
      tone:getComputedStyle(button).getPropertyValue("--button-card-bg").trim(),
      height:button.getBoundingClientRect().height
    }))).filter(group=>group.length));
    assert.ok(groups.length>=3,"Imported and custom packing groups are represented");
    for(const group of groups){
      assert.equal(new Set(group.map(button=>button.tone)).size,1,"All destinations in one section share a color");
      for(const button of group)assert.ok(button.height>=(mobile?58:44),"Maintain usable touch and desktop targets");
    }
    assert.equal(new Set(groups.map(group=>group[0].tone)).size,mobile?1:groups.length,"Desktop section palettes differ; mobile retains personal palette");
    if(!mobile)assert.ok(visual.height<=54,"Desktop packing buttons are compact");
  }
  await page.evaluate(async()=>{document.getElementById("packing-panel").hidden=true;document.getElementById("leadership-reports-panel").hidden=false;document.getElementById("leadership-center").hidden=false;await resources.openAdditionalArea("plc-leadership");});
  assert.equal(await page.locator('#packing-panel [data-saved-area-resource]').count(),0);
  assert.equal(await page.locator('#leadership-center [data-saved-area-resource] a[href="https://example.invalid/leadership"]').count(),1);
  await page.evaluate(async()=>{resources.closeAdditionalArea();document.getElementById("leadership-reports-panel").hidden=true;document.getElementById("resource-admin-panel").hidden=false;await resources.openAdmin();});
  assert.deepEqual(await page.locator("#resource-area-tabs button").allTextContents(),["Advancement","Troop Desk","New Scouts & Parents","Packing Lists","PLC & Leadership"]);
  await page.locator('[data-resource-section="rank"]').click();
  assert.equal(await page.locator("#resource-admin-form").getAttribute("hidden"),"");
  assert.equal(await page.locator("#resource-builtin-settings button").count(),0);
  await page.locator('[data-resource-section="merit-badges"]').click();
  assert.equal(await page.locator("#resource-admin-form").getAttribute("hidden"),"");
  assert.equal(await page.locator("#resource-builtin-settings button").count(),0);
  await page.locator('[data-resource-section="playbook"]').click();
  await page.getByRole("button",{name:"Configure Section",exact:true}).click();
  assert.equal(await page.locator("#resource-builtin-settings [data-audience-role]").count(),0);
  await page.locator("[data-builtin-title]").fill("Trail Practice");
  await page.getByRole("button",{name:"Save Section Settings",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Section settings saved.");
  assert.equal(await page.locator("#resource-section-display-title").textContent(),"Trail Practice");
  await page.evaluate(async()=>{document.getElementById("resource-admin-panel").hidden=true;document.getElementById("advancement-navigation").hidden=false;await resources.openPlaybook();});
  assert.equal(await page.locator("#advancement-playbook-links").getAttribute("aria-label"),"Trail Practice");
  if(mobile)assert.equal(await page.locator('[data-mobile-builtin-group="playbook"] span').textContent(),"Trail Practice");
  await page.evaluate(async()=>{resources.closePlaybook();document.getElementById("advancement-navigation").hidden=true;document.getElementById("resource-admin-panel").hidden=false;await resources.openAdmin(null,true);});
  await page.locator('[data-resource-section="playbook"]').click();
  await page.getByRole("button",{name:"Configure Section",exact:true}).click();
  await page.locator("[data-builtin-title]").fill("Playbook");
  await page.getByRole("button",{name:"Save Section Settings",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Section settings saved.");
  await page.locator('[data-resource-area="packing-lists"]').click();
  assert.notEqual(await page.locator("#resource-packing-open").getAttribute("hidden"),null);
  assert.equal(await page.locator("#resource-section-picker button").count(),7);
  await page.locator('[data-resource-area="plc-leadership"]').click();
  assert.equal(await page.locator("#resource-section-picker button").count(),4);
  await page.locator('[data-resource-area="new-scouts-parents"]').click();
  assert.equal(await page.locator("#resource-section-picker button").count(),5);
  assert.equal(await page.locator("#resource-section-manager").getAttribute("hidden"),null);
  await page.evaluate(()=>{document.getElementById("resource-section-title").value="New Family Section";document.getElementById("resource-section-form").requestSubmit();});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("#resource-category option")).some(o=>o.textContent==="New Scouts & Parents - New Family Section"));
  assert.equal(await page.evaluate(()=>window.lastSectionSave.area),"new-scouts-parents");
  await page.locator('#resource-section-list .resource-admin-row').filter({hasText:"New Family Section"}).getByRole("button",{name:"Remove",exact:true}).evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById("resource-section-status").textContent==="Section removed.");
  await page.locator('[data-resource-area="troop-desk"]').click();
  assert.equal(await page.locator("#resource-section-picker button").count(),4);
  await page.locator('[data-resource-area="advancement"]').click();
  assert.equal(await page.locator("#resource-admin-form").getAttribute("hidden"),null);
  assert.match(await page.locator("#resource-admin-list").textContent(),/Saved Playbook/);
  const labels=await page.locator("#resource-category option").allTextContents();
  assert.ok(labels.includes("Troop Desk - Troop Services"));assert.ok(labels.includes("My Advancement - Skills Practice"));assert.ok(labels.includes("Troop Desk - Forms"));
  await page.evaluate(()=>{document.getElementById("resource-section-title").value="New Section";document.querySelector('#resource-new-section-audience [data-audience-role="leader"]').click();document.getElementById("resource-section-form").requestSubmit();});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("#resource-category option")).some(o=>o.textContent==="My Advancement - New Section"));
  assert.deepEqual(await page.evaluate(()=>window.lastSectionSave.visible_roles),["leader"]);
  // Exercise the browser's drag/drop event path with a real DataTransfer.
  // Touch layouts use the accessible Up/Down controls in all engines.
  async function dragOrder(source,target,handle){
    await page.evaluate(({source,target,handle})=>{
      const grip=document.querySelector(source+" "+handle),row=document.querySelector(target);
      if(!grip?.draggable||!row)throw Error("Missing reorder handle or target");
      const dataTransfer=new DataTransfer();
      grip.dispatchEvent(new DragEvent("dragstart",{bubbles:true,cancelable:true,dataTransfer}));
      const over=new DragEvent("dragover",{bubbles:true,cancelable:true,dataTransfer});
      row.dispatchEvent(over);
      if(!over.defaultPrevented)throw Error("Reorder target did not accept the drag");
      row.dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer}));
      grip.dispatchEvent(new DragEvent("dragend",{bubbles:true,dataTransfer}));
    },{source,target,handle});
  }
  const newRow=page.locator('[data-managed-section="33333333-3333-3333-3333-333333333333"]');
  await newRow.getByRole("button",{name:"Move New Section up",exact:true}).evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById("resource-section-status").textContent==="Section order saved.");
  assert.deepEqual(await page.locator("#resource-section-list [data-managed-section]").evaluateAll(items=>items.map(s=>s.dataset.managedSection)),["33333333-3333-3333-3333-333333333333","11111111-1111-1111-1111-111111111111"]);
  // The accessible controls and the desktop drag/drop event path must persist ordering.
  await newRow.getByRole("button",{name:"Move New Section down",exact:true}).evaluate(b=>b.click());
  await page.waitForFunction(()=>document.querySelector("#resource-section-list [data-managed-section]")?.dataset.managedSection==="11111111-1111-1111-1111-111111111111");
  if(mobile)await newRow.getByRole("button",{name:"Move New Section up",exact:true}).evaluate(b=>b.click());
  else await dragOrder('[data-managed-section="33333333-3333-3333-3333-333333333333"]','[data-managed-section="11111111-1111-1111-1111-111111111111"]',".resource-section-drag-handle");
  await page.waitForFunction(()=>document.querySelector("#resource-section-list [data-managed-section]")?.dataset.managedSection==="33333333-3333-3333-3333-333333333333"&&document.getElementById("resource-section-status").textContent==="Section order saved.");
  await newRow.getByRole("button",{name:"Rename New Section",exact:true}).evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById("resource-section-status").textContent==="Section renamed.");
  assert.match(await newRow.textContent(),/Renamed Section/);
  await page.evaluate(()=>resources.openAdmin(null,true));
  assert.deepEqual(await page.locator("#resource-section-list [data-managed-section]").evaluateAll(items=>items.map(s=>s.dataset.managedSection)),["33333333-3333-3333-3333-333333333333","11111111-1111-1111-1111-111111111111"]);
  assert.match(await newRow.textContent(),/Renamed Section/);
  await newRow.getByRole("button",{name:"Visibility for Renamed Section",exact:true}).evaluate(b=>b.click());
  await newRow.locator('[data-audience-role="parent"]').check();
  await newRow.locator('[data-audience-hidden]').check();
  await newRow.getByRole("button",{name:"Save visibility",exact:true}).evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById("resource-section-status").textContent==="Section visibility saved.");
  assert.deepEqual(await page.evaluate(()=>window.lastSectionSave.visible_roles),["parent","leader"]);
  assert.equal(await page.evaluate(()=>window.lastSectionSave.hidden),true);
  await newRow.getByRole("button",{name:"Remove"}).evaluate(b=>b.click());
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll("#resource-category option")).some(o=>o.textContent==="My Advancement - Renamed Section"));
  // Create a restricted card atomically, then verify its persisted visibility on edit.
  await page.locator('[data-resource-section="playbook"]').click();
  // Source options are explicit; unprovisioned sources must never be saved.
  assert.equal(await page.locator('#resource-card-type option[value="native-upload"]').evaluate(option=>option.disabled && option.hasAttribute("disabled")),true);
  assert.equal(await page.locator('#resource-card-type option[value="connected-folder"]').evaluate(option=>option.disabled && option.hasAttribute("disabled")),true);
  await page.locator("#resource-title").fill("Source preview test");
  await page.locator("#resource-card-type").selectOption("link");
  const folderURL="https://drive.google.com/drive/folders/fictional_folder_id";
  await page.locator("#resource-url").fill(folderURL);
  assert.match(await page.locator("#resource-source-status").textContent(),/does not list files/);
  assert.equal(await page.locator("#resource-source-test-link").getAttribute("href"),folderURL);
  assert.equal(await page.locator("#resource-source-test-link").getAttribute("rel"),"noopener noreferrer");
  assert.equal(await page.locator("#resource-save").isDisabled(),false);
  await page.locator("#resource-url").fill("https://someone:secret@example.invalid/file");
  assert.equal(await page.locator("#resource-source-test-link").getAttribute("href"),null);
  assert.equal(await page.locator("#resource-save").isDisabled(),true);
  await page.locator("#resource-url").fill("");
  await page.locator("#resource-card-type").selectOption("auto");
  await page.locator("#resource-title").fill("Restricted test card");
  await page.locator("#resource-body").fill("Fictional guidance");
  await page.locator('#resource-card-audience [data-audience-role="parent"]').check();
  await page.locator('#resource-card-audience [data-audience-role="leader"]').check();
  await page.locator('#resource-card-audience [data-audience-hidden]').check();
  await page.locator("#resource-save").click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Resource saved.");
  assert.deepEqual(await page.evaluate(()=>window.lastResourceSave.visible_roles),["parent","leader"]);
  assert.equal(await page.evaluate(()=>window.lastResourceSave.hidden),true);
  const restrictedCard=page.locator("#resource-admin-list .resource-admin-row").filter({hasText:"Restricted test card"});
  await restrictedCard.getByRole("button",{name:"Edit",exact:true}).click();
  assert.equal(await page.locator('#resource-card-audience [data-audience-hidden]').isChecked(),true);
  assert.equal(await page.locator('#resource-card-audience [data-audience-role="everyone"]').isChecked(),false);
  await page.locator('#resource-card-audience [data-audience-role="parent"]').uncheck();
  await page.locator('#resource-card-audience [data-audience-role="leader"]').uncheck();
  assert.equal(await page.locator("#resource-save").isDisabled(),true);
  await page.locator("#resource-cancel").click();
  // Verify card ordering by accessible controls, desktop drag/drop and reload.
  const cardOrder=()=>page.locator("#resource-admin-list [data-resource-card-id]").evaluateAll(items=>items.map(n=>n.dataset.resourceCardId));
  const restrictedId=await restrictedCard.getAttribute("data-resource-card-id");
  assert.deepEqual(await cardOrder(),["p",restrictedId]);
  await restrictedCard.getByRole("button",{name:"Move resource Restricted test card up",exact:true}).click();
  await page.waitForFunction(id=>document.querySelector("#resource-admin-list [data-resource-card-id]")?.dataset.resourceCardId===id&&document.getElementById("resource-admin-status").textContent==="Resource order saved.",restrictedId);
  await page.evaluate(()=>resources.openAdmin(null,true));
  await page.locator('[data-resource-section="playbook"]').click();
  assert.deepEqual(await cardOrder(),[restrictedId,"p"]);
  if(mobile)await restrictedCard.getByRole("button",{name:"Move resource Restricted test card down",exact:true}).click();
  else await dragOrder('[data-resource-card-id="'+restrictedId+'"]','[data-resource-card-id="p"]',".resource-card-drag");
  await page.waitForFunction(()=>document.querySelector("#resource-admin-list [data-resource-card-id]")?.dataset.resourceCardId==="p"&&document.getElementById("resource-admin-status").textContent==="Resource order saved.");
  assert.deepEqual(await cardOrder(),["p",restrictedId]);
  await page.evaluate(()=>resources.openAdmin(null,true));
  await page.locator('[data-resource-section="playbook"]').click();
  assert.deepEqual(await cardOrder(),["p",restrictedId]);
  await restrictedCard.getByRole("button",{name:"Edit",exact:true}).click();
  assert.equal(await page.locator('#resource-card-audience [data-audience-hidden]').isChecked(),true);
  assert.equal(await page.locator('#resource-card-audience [data-audience-role="parent"]').isChecked(),true);
  assert.equal(await page.locator('#resource-card-audience [data-audience-role="leader"]').isChecked(),true);
  await page.locator("#resource-cancel").click();
  // Copy a resource across areas without changing the original; then move the copy.
  await page.locator('[data-resource-section="playbook"]').click();
  let original=page.locator("#resource-admin-list .resource-admin-row").filter({hasText:"Saved Playbook"});
  await original.getByRole("button",{name:"Move / Copy",exact:true}).click();
  await original.getByRole("combobox").selectOption("troop-services");
  await original.getByRole("button",{name:"Copy",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent.includes("Resource copied"));
  assert.equal(await original.count(),1);
  assert.deepEqual(await page.evaluate(()=>window.lastResourceTransfer.visible_roles),["parent"]);
  await page.locator('[data-resource-area="troop-desk"]').click();
  await page.locator('[data-resource-section="troop-services"]').click();
  let copied=page.locator("#resource-admin-list .resource-admin-row").filter({hasText:"Saved Playbook"});
  assert.equal(await copied.count(),1);
  await copied.getByRole("button",{name:"Move / Copy",exact:true}).click();
  await copied.getByRole("combobox").selectOption("custom-11111111-1111-1111-1111-111111111111");
  await copied.getByRole("button",{name:"Move",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent.includes("Resource moved"));
  assert.equal(await copied.count(),0);
  assert.deepEqual(await page.evaluate(()=>window.lastResourceTransfer.visible_roles),["parent"]);
  await page.locator('[data-resource-area="advancement"]').click();
  await page.locator('[data-resource-section="custom-11111111-1111-1111-1111-111111111111"]').click();
  assert.equal(await page.locator("#resource-admin-list .resource-admin-row").filter({hasText:"Saved Playbook"}).count(),1);
  await page.locator('[data-resource-section="playbook"]').click();
  assert.equal(await page.locator("#resource-admin-list .resource-admin-row").filter({hasText:"Saved Playbook"}).count(),1);
  const populated=page.locator("#resource-section-list .resource-admin-row").filter({hasText:"Skills Practice"});
  await populated.getByRole("button",{name:"Remove"}).evaluate(b=>b.click());
  assert.match(await page.locator("#resource-section-status").textContent(),/Move or remove/);
  // Native master checklist creation and personal progress on desktop/mobile.
  await page.locator('[data-resource-area="packing-lists"]').click();
  await page.locator('[data-resource-section="backpacking"]').click();
  await page.locator("#resource-card-type").selectOption("checklist");
  await page.locator("#resource-title").fill("Weekend Checklist");
  await page.locator("#resource-card-description").fill("Fictional outing");
  await page.locator("#resource-card-icon").selectOption("pack");
  await page.locator("#resource-add-checklist-item").click();
  await page.getByRole("textbox",{name:"Checklist item 1",exact:true}).fill("Water bottle");
  await page.locator("#resource-add-checklist-item").click();
  await page.getByRole("textbox",{name:"Checklist item 2",exact:true}).fill("Rain jacket");
  await page.locator("#resource-save").click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Resource saved.");
  const master=await page.evaluate(()=>window.lastResourceSave);
  assert.equal(master.card_type,"checklist");assert.equal(master.checklist_items.length,2);assert.equal(master.card_icon,"pack");
  assert.notEqual(master.checklist_items[0].id,master.checklist_items[1].id);
  const masterRow=page.locator('[data-resource-card-id="'+master.id+'"]');
  await masterRow.getByRole("button",{name:"Edit",exact:true}).click();
  await page.getByRole("textbox",{name:"Checklist item 1",exact:true}).fill("Filled water bottle");
  await page.locator("#resource-save").click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Resource saved.");
  assert.equal(await page.evaluate(()=>window.lastResourceSave.checklist_items[0].id),master.checklist_items[0].id);
  await page.evaluate(async()=>{document.getElementById("resource-admin-panel").hidden=true;document.getElementById("packing-panel").hidden=false;await resources.openAdditionalArea("packing-lists");});
  const checklist=page.locator('[data-native-checklist="'+master.id+'"]');
  const item=checklist.locator('[data-checklist-item="'+master.checklist_items[0].id+'"]');
  await item.check();await page.waitForFunction(id=>document.querySelector('[data-native-checklist="'+id+'"] [role="status"]')?.textContent==="1 of 2 packed",master.id);
  await page.evaluate(()=>resources.openAdditionalArea("packing-lists"));
  await page.waitForFunction(id=>document.querySelector('[data-native-checklist="'+id+'"] [role="status"]')?.textContent==="1 of 2 packed",master.id);
  assert.equal(await item.isChecked(),true);
  await checklist.getByRole("button",{name:"Reset Checklist"}).click();
  await page.waitForFunction(id=>document.querySelector('[data-native-checklist="'+id+'"] [role="status"]')?.textContent==="0 of 2 packed",master.id);
  assert.equal(await item.isChecked(),false);
  await page.evaluate(async()=>{resources.closeAdditionalArea();document.getElementById("packing-panel").hidden=true;document.getElementById("resource-admin-panel").hidden=false;await resources.openAdmin(null,true);});
  await page.locator('[data-resource-area="troop-desk"]').click();
  await page.locator('[data-resource-section="troop-services"]').click();
  await page.getByRole("button",{name:"Configure Section",exact:true}).click();
  await page.locator("[data-builtin-title]").fill("Family Services");
  await page.locator("#resource-builtin-settings [data-audience-hidden]").check();
  await page.getByRole("button",{name:"Save Section Settings",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Section settings saved.");
  assert.equal(await page.evaluate(()=>window.lastBuiltinSave.hidden),true);
  await page.evaluate(async()=>{document.getElementById("resource-admin-panel").hidden=true;document.getElementById("resource-center-panel").hidden=false;await resources.openDesk();});
  assert.equal(await page.locator('[data-resource-builtin-section="troop-services"]').isVisible(),false);
  await page.evaluate(async()=>{resources.closeDesk();document.getElementById("resource-center-panel").hidden=true;document.getElementById("resource-admin-panel").hidden=false;window.useNewResourceUnit();await resources.openAdmin(null,true);});
  await page.getByRole("button",{name:"Add Generic Starter Resources",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent.includes("Starter resources added"));
  assert.equal(await page.locator("#resource-starter-button").isVisible(),false);
  assert.equal(await page.evaluate(()=>window.startersInitialized),true);
  // Enabled-source workflows on desktop Chromium, mobile Chromium and WebKit.
  await page.evaluate(async()=>{window.useLegacyResourceUnit();window.enableDocumentSources();await resources.openAdmin(null,true);});
  await page.locator('[data-resource-area="troop-desk"]').click();
  await page.locator('[data-resource-section="custom-22222222-2222-2222-2222-222222222222"]').click();
  const type=page.locator("#resource-card-type");
  assert.equal(await type.locator('option[value="native-upload"]').evaluate(o=>o.disabled),false);
  assert.equal(await type.locator('option[value="connected-folder"]').evaluate(o=>o.disabled),false);
  await type.selectOption("native-upload");
  await page.locator("#resource-title").fill("Fixture uploaded minutes");
  await page.locator('#resource-card-audience [data-audience-role="parent"]').check();
  await page.locator("#resource-save").click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Resource saved.");
  const uploadCard=await page.evaluate(()=>window.lastResourceSave);
  assert.equal(uploadCard.card_type,"native-upload");
  assert.equal(uploadCard.category,"custom-22222222-2222-2222-2222-222222222222");
  assert.deepEqual(uploadCard.visible_roles,["parent"]);
  assert.equal(uploadCard.url,null);
  const panel=page.locator("#resource-upload-panel");
  await panel.getByRole("status").waitFor();
  await page.waitForFunction(()=>document.querySelector("#resource-upload-panel [role=status]").textContent==="No files uploaded yet.");
  await panel.getByLabel("Choose resource files").setInputFiles({name:"minutes.txt",mimeType:"text/plain",buffer:Buffer.from("Fictional minutes")});
  await panel.getByRole("button",{name:"Upload selected files",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("#resource-upload-panel [role=status]").textContent==="1 file(s) uploaded.");
  assert.match(await panel.textContent(),/minutes.txt/);
  // Check the persisted request through the editor's subsequent reads.
  assert.equal(await page.evaluate(()=>window.lastDocumentRequest.resource_id),uploadCard.id);
  await page.locator("#resource-cancel").click();
  await page.locator('[data-resource-area="plc-leadership"]').click();
  await page.locator('[data-resource-section="custom-66666666-6666-6666-6666-666666666666"]').click();
  await type.selectOption("connected-folder");
  await page.locator("#resource-title").fill("Fixture connected meeting plans");
  await page.locator("#resource-url").fill("https://drive.google.com.invalid/drive/folders/fixture_folder_12345");
  assert.equal(await page.locator("#resource-save").isDisabled(),true);
  await page.locator("#resource-url").fill("https://drive.google.com/drive/folders/fixture_folder_12345");
  await page.locator("#resource-save").click();
  await page.waitForFunction(()=>document.getElementById("resource-admin-status").textContent==="Resource saved.");
  const folderCard=await page.evaluate(()=>window.lastResourceSave);
  assert.equal(folderCard.card_type,"connected-folder");
  assert.equal(folderCard.category,"custom-66666666-6666-6666-6666-666666666666");
  await page.locator("#resource-cancel").click();
  await page.evaluate(async()=>{document.getElementById("resource-admin-panel").hidden=true;document.getElementById("leadership-reports-panel").hidden=false;document.getElementById("leadership-center").hidden=false;await resources.openAdditionalArea("plc-leadership");});
  const folder=page.locator('[data-document-source="'+folderCard.id+'"]');
  await folder.getByRole("button",{name:"Load files",exact:true}).click();
  const folderItem=folder.getByRole("link",{name:"Fictional meeting plan",exact:true});
  await folderItem.waitFor();
  assert.equal(await folderItem.getAttribute("href"),"https://drive.google.com/open?id=fixture_file_12345");
  assert.equal(await folderItem.getAttribute("rel"),"noopener noreferrer");
  await page.evaluate(async()=>{resources.closeAdditionalArea();document.getElementById("leadership-reports-panel").hidden=true;document.getElementById("resource-center-panel").hidden=false;await resources.openDesk();});
  const card=page.locator('[data-document-source="'+uploadCard.id+'"]');
  await card.getByRole("button",{name:"Load files",exact:true}).click();
  const download=card.getByRole("button",{name:"minutes.txt",exact:true});
  await download.waitFor();
  const [event]=await Promise.all([page.waitForEvent("download"),download.click()]);
  assert.equal(event.suggestedFilename(),"minutes.txt");
  assert.equal(await page.evaluate(()=>window.lastDocumentRequest.action),"download");
  await page.evaluate(async()=>{resources.closeDesk();document.getElementById("resource-center-panel").hidden=true;document.getElementById("resource-admin-panel").hidden=false;await resources.openAdmin(null,true);});
  await page.locator('[data-resource-area="troop-desk"]').click();
  await page.locator('[data-resource-section="custom-22222222-2222-2222-2222-222222222222"]').click();
  await page.locator('[data-resource-card-id="'+uploadCard.id+'"]').getByRole("button",{name:"Edit",exact:true}).click();
  await panel.getByRole("button",{name:"Remove",exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("#resource-upload-panel [role=status]").textContent==="File removed.");
  assert.equal(await page.evaluate(()=>window.lastDocumentRequest.action),"delete");
  assert.equal(await panel.getByRole("button",{name:"Remove",exact:true}).count(),0);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}

async function advancementWorkspace(engine,mobile){
 const browser=await engine.launch();
 try{
  const page=await browser.newPage({viewport:{width:mobile?390:1200,height:900},isMobile:mobile,hasTouch:mobile});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  // Serve the actual checked-in emblems without allowing external network access.
  // Otherwise their intended load-error fallback replaces the images with SVGs.
  await page.route("**/*",async route=>{
   const url=new URL(route.request().url());
   const match=url.origin==="https://fixture.invalid"&&url.pathname.match(/^\/rank-emblems\/([a-z-]+\.webp)$/);
   if(match&&fs.existsSync("docs/rank-emblems/"+match[1]))return route.fulfill({path:"docs/rank-emblems/"+match[1],contentType:"image/webp"});
   return route.abort();
  });
  await page.setContent(source.replace(/<head>/i,'<head><base href="https://fixture.invalid/">'));
  for(const family of ["styles","advancement-nav","mobile-shell","mobile-section-cards"])await page.addStyleTag({path:"docs/"+activeAsset(family,"css")});
  await page.evaluate(mobile=>{
   const $=id=>document.getElementById(id);
   document.documentElement.dataset.mobilePreview=String(mobile);
   document.body.classList.toggle("mobile-basecamp",mobile);
   $("workspace").hidden=false;$("troop-sidebar").hidden=false;
   $("advancement-panel").hidden=false;$("advancement-navigation").hidden=false;
   if(!$("mobile-bottom-nav")){const bar=document.createElement("nav");bar.id="mobile-bottom-nav";document.body.append(bar);}
   const scout={scout_id:"scout-1",display_name:"Test Scout",can_edit:true};
   const badge={id:"badge-1",scout_id:scout.scout_id,badge_key:"camping",title:"Camping",edition:"camping-2025",effective_from:"2025-01-01",version:1};
   window.fixture={client:{async rpc(name){
    if(name==="get_toolbox_advancement_access")return {data:{staff:false,scouts:[scout]},error:null};
    if(name==="get_toolbox_scoutbook_advancement")return {data:null,error:null};
    if(name==="get_toolbox_merit_badge_library")return {data:[{...badge,id:"camping"}],error:null};
    throw Error("Unexpected RPC: "+name);
   },from(table){let rows=table==="toolbox_merit_badge_workbooks"?[badge]:[];return {select(){return this;},eq(){return this;},limit(){return this;},then(resolve){return Promise.resolve({data:rows,error:null}).then(resolve);}};}},el:$,message:(id,value)=>{$(id).textContent=value;},getUnit:()=>"fixture-unit",getGeneration:()=>1,getOwnScoutId:()=>scout.scout_id,getActor:()=>scout.scout_id};
  },mobile);
  for(const family of ["scoutbook-overlay","merit-badge-editions","advancement"])await page.addScriptTag({path:"docs/"+activeAsset(family)});
  await page.evaluate(async()=>{window.adv=window.createBasecampAdvancement(window.fixture);await adv.open("rank-overview");});
  const header=page.locator("#advancement-desktop-header"),nav=page.locator("#advancement-navigation");
  if(mobile){
   assert.equal(await header.isVisible(),false);
   assert.equal(await nav.evaluate(e=>e.parentElement.id),"workspace");
   await page.addScriptTag({path:"docs/"+activeAsset("mobile-section-cards")});
   assert.equal(await nav.locator(".mobile-card-groups .mobile-card-group").count(),3);
   await page.waitForFunction(()=>{const imgs=[...document.querySelectorAll("#advancement-navigation .mobile-card-group img")];return imgs.length===2&&imgs.every(img=>img.complete&&img.naturalWidth>0);});
   assert.deepEqual(await nav.locator(".mobile-card-group img").evaluateAll(imgs=>imgs.map(img=>img.getAttribute("src"))),["./rank-emblems/rank-advancement.webp","./rank-emblems/merit-badges.webp"]);
  }else{
   assert.equal(await nav.evaluate(e=>e.parentElement.id),"advancement-panel");
   const buttons=header.locator("button[data-advancement-view]");
   assert.equal(await buttons.count(),3);assert.equal(await header.isVisible(),true);
   assert.equal(await nav.isVisible(),false);
   assert.equal(await buttons.nth(0).locator("img").getAttribute("src"),"./rank-emblems/rank-advancement.webp");
   assert.equal(await buttons.nth(1).locator("img").getAttribute("src"),"./rank-emblems/merit-badges.webp");
   assert.equal(await page.locator(".rank-overview-row").count(),7);
   await buttons.nth(1).click();
   await page.waitForFunction(()=>document.querySelector("#advancement-section-buttons button[data-advancement-view='badges']").getAttribute("aria-pressed")==="true"&&!document.querySelector("#advancement-section-buttons button[data-advancement-view='badges']").disabled);
   assert.match(await page.locator("#advancement-rank-title").textContent(),/Merit Badges/);
   assert.match(await page.locator("#advancement-workbooks").textContent(),/Camping/);
   await buttons.nth(2).click();
   assert.equal(await nav.isVisible(),true);
   assert.equal(await page.locator("#advancement-workbook-content").isVisible(),false);
   assert.equal(await nav.locator('nav[aria-label="Rank advancement"]').isVisible(),false);
   assert.equal(await nav.locator("#advancement-badge-navigation").isVisible(),false);
   await page.locator("#scout-study-guide-nav").click();
   assert.equal(await page.locator("#scout-study-guide-content").isVisible(),true);
   assert.equal(await nav.isVisible(),false);
   await buttons.nth(2).click();assert.equal(await nav.isVisible(),true);
   await buttons.nth(0).click();
   await page.waitForFunction(()=>document.querySelectorAll(".rank-overview-row").length===7&&!document.querySelector("#advancement-section-buttons button").disabled);
   assert.equal(await nav.isVisible(),false);
   assert.equal(await page.locator("#scout-study-guide-content").isVisible(),false);
  }
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
}
(async()=>{await run(chromium,false);await run(chromium,true);await run(webkit,true);await advancementWorkspace(chromium,false);await advancementWorkspace(chromium,true);await advancementWorkspace(webkit,true);console.log("Resource section and desktop advancement regression passed.");})().catch(e=>{console.error(e);process.exitCode=1;});
