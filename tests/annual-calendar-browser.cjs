"use strict";
// Browser and print fixture: no account credentials, private feeds or live data.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{execFileSync}=require("node:child_process");
const {chromium}=require("playwright");
const {assertPdfText}=require("./print-pdf-assertions.cjs");
const docs=path.join(__dirname,"..","docs"),out=process.env.ANNUAL_QA_DIR||path.join(process.cwd(),"annual-calendar-qa");
fs.mkdirSync(out,{recursive:true});
const html=fs.readFileSync(path.join(docs,"index.html"),"utf8");
const panel=html.match(/<section id="annual-calendar-panel"[\s\S]*?<\/section>/)?.[0]?.replace('id="annual-calendar-panel" hidden','id="annual-calendar-panel"')?.replace('class="resource-back-button" hidden','class="resource-back-button"');
assert.ok(panel,"real annual panel must be present");
const detailStart=html.indexOf('<section id="event-details-panel"'),detailEnd=html.indexOf('<section id="my-scouts-panel"',detailStart);
assert.ok(detailStart>=0&&detailEnd>detailStart,"real event details panel must be present");
const detailPanel=html.slice(detailStart,detailEnd);
const styles=[...html.matchAll(/<link rel="stylesheet" href="\.\/([^"?]+)(?:\?[^"]*)?">/g)].map(m=>m[1]);
const model=require("../docs/annual-calendar-model-v1.js"),year=model.currentYear();
function makeEvents(dense,filterFixtures=false){
 const events=[];
 const event=(title,month,day,category,index)=>{
  const date=new Date(Date.UTC(year,7+month,day,15)).toISOString();
  return {source:"scoutbook",event_key:"scoutbook:"+index.toString(16).padStart(64,"0"),title,starts_at:date,ends_at:new Date(Date.parse(date)+3600000).toISOString(),all_day:false,categories:[category]};
 };
 for(let i=0;i<12;i++){
  for(const day of [3,10,17])events.push(event("Troop Meeting",i,day,"Troop Meeting",events.length+1));
  events.push({...event("Fictional camping outing",i,21,"Outing",events.length+1),archived:i===0});
  events.push(event("Fictional PLC meeting",i,25,"PLC",events.length+1));
  events.push(event("Fictional school holiday",i,27,"School",events.length+1));
 }
 events.push(event("Fictional long title with final marker WRAPCHECK",2,28,"Outing",events.length+1));
 // Real feeds can omit CATEGORIES altogether; do not test only tagged fixtures.
 function untagged(title,month,day){
  const {categories,...e}=event(title,month,day,null,events.length+1);
  return e;
 }
 events.push(untagged("Troop Court of Honor",3,16));
 events.push(untagged("Troop Holiday Party",4,17));
 const overnight=untagged("Museum Overnight Adventure",4,18);
 events.push({...overnight,ends_at:new Date(Date.parse(overnight.starts_at)+48*3600000).toISOString()});
 events.push(untagged("First Aid with Example EMS",5,2));
 events.push(untagged("University of Scouting (Adult Training)",5,9));
 events.push(untagged("Fictional unclassified activity",0,7));
 if(filterFixtures)for(const [title,day,category] of [["Fixture School Day",5,"School"],["Fixture Council Activity",6,"Council"],["Fixture District Activity",8,"District"],["Fixture Fundraiser",12,"Fundraising"],["No Troop Meeting",13,"No Meeting"]])events.push(event(title,0,day,category,events.length+1));
 if(dense)for(let i=0;i<70;i++)events.push(event("Dense "+String(i).padStart(3,"0")+" fictional activity with a longer descriptive title",0,5,"Outing",events.length+1));
 return events;
}
async function fixture(page,dense=false,filterFixtures=false){
 // Reproduce the signed-in workspace, not the anonymous 520px login form.
 // Include both desktop sidebars; mobile CSS can hide or reflow them.
 const mobile=page.viewportSize().width<=720;
 await page.setContent('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body'+(mobile?' class="mobile-basecamp"':'')+'><main id="main" class="workspace"><section id="workspace" class="workspace-grid"><aside id="troop-sidebar" class="sidebar"'+(mobile?' hidden':'')+'></aside><aside id="resources-navigation" class="leadership-navigation"'+(mobile?' hidden':'')+'></aside><div class="panel">'+panel+detailPanel+'</div></section></main><div id="annual-calendar-print-root" aria-hidden="true"></div></body></html>');
 for(const file of styles)await page.addStyleTag({path:path.join(docs,file)});
 for(const file of ["annual-calendar-model-v1.js","annual-calendar-preferences-v1.js","annual-calendar-pdf-v1.js","annual-calendar-v1.js","event-rsvp-v7.js","event-information-v8.js"])await page.addScriptTag({path:path.join(docs,file)});
 await page.evaluate(({events,year,filterFixtures})=>{
  const id="11111111-1111-4111-8111-111111111111",source="supplemental:"+id;
  const privateEvent={source,event_key:source+":"+"a".repeat(64),title:"PRIVATE FIXTURE ENTRY",starts_at:new Date(Date.UTC(year,7,8,15)).toISOString(),ends_at:new Date(Date.UTC(year,7,8,16)).toISOString(),all_day:false,default_type:"school"};
  const window_start=(year-1)+"-08-01",window_end=(year+2)+"-08-01",refreshed_at=new Date().toISOString();
  window.__admin=true;window.__detailCalls=[];window.__rsvpCalls=0;window.__typeCalls=[];
  const hiddenTypes=new Set(filterFixtures?["meeting","noMeeting","outing","fundraising","district"]:[]),hiddenSources=new Set();
  window.__filterCalls=[];
  window.__catalog=window.BasecampAnnualModel.defaultCatalog();window.__fixtureEvents=events;
  const client={rpc:async(name,p)=>{
   if(name==="get_toolbox_event_information"){window.__detailCalls.push(p);return {data:{body_html:"<p>Fictional event information</p>",version:1,can_edit:false,packing_list:null}};}
   if(name==="get_toolbox_annual_calendar_retention")return {data:5};
   if(name==="get_toolbox_annual_event_type_catalog")return {data:window.__catalog};
   if(["get_toolbox_annual_filter_preferences","get_toolbox_annual_filter_preferences_with_holidays"].includes(name))return {data:{hidden_sources:[...hiddenSources],hidden_types:[...hiddenTypes]}};
   if(name==="save_toolbox_annual_filter_preference"){
    window.__filterCalls.push(p);
    if(p.p_group==="reset"){hiddenTypes.clear();hiddenSources.clear();}
    else{const set=p.p_group==="source"?hiddenSources:hiddenTypes;if(p.p_visible)set.delete(p.p_key);else set.add(p.p_key);}
    return {data:true};
   }
   if(name==="save_toolbox_annual_calendar_event_type"){
    window.__typeCalls.push(p);
    const e=events.find(e=>e.event_key===p.p_event_key);
    if(!e)return {error:{message:"unknown fixture"}};
    e.override_type=p.p_event_type;
    return {data:{event_key:e.event_key,override_type:e.override_type}};
   }
   if(name==="remove_toolbox_annual_archived_event"){window.__archivedCalls.push(p);const i=events.findIndex(e=>e.event_key===p.p_event_key&&e.archived===true);if(i<0)return {error:{message:"not archived"}};events.splice(i,1);return {data:true};}
   if(name==="get_toolbox_annual_calendar_classified_year")return {data:{window_start,window_end,refreshed_at,events,archive_count:0,can_manage_types:true}};
   if(name==="get_toolbox_supplemental_calendar_classified_year")return {data:p.p_public_only?[]:[{id,name:"Private fixture calendar",visibility:"only_me",enabled:true,default_type:"school",can_manage_types:true,window_start,window_end,refreshed_at,sync_status:"updated",events:[privateEvent],archive_count:0}]};
   return {error:{message:"Unexpected fixture RPC "+name}};
  }};
  window.BasecampEventSources={readVisibility:async()=>({scoutbook:true,band:false,google:false}),label:e=>e.source==="scoutbook"?"Scoutbook Calendar":e.source==="google"?"Google Calendar":""};
  window.BasecampSupplementalEvents={refreshDue:async()=>"cached"};
  window.print=()=>{window.__printCapture=document.getElementById("annual-calendar-print-root").innerHTML;};
  window.__archivedCalls=[];window.__confirmCalls=[];window.__confirmAnswer=true;window.confirm=message=>{window.__confirmCalls.push(message);return window.__confirmAnswer;};
  const el=id=>document.getElementById(id),getUnit=()=>"fixture-unit",getGeneration=()=>1;
  const rsvp={button:()=>document.createElement("span"),refresh:async()=>{window.__rsvpCalls++;}};
  window.__details=window.createBasecampEventDetails({client,el,getUnit,getGeneration,eventWhen:e=>e.starts_at,eventLink:()=>null,rsvp,goBack:(back,y)=>{
   if(back!=="annual-calendar-panel")throw Error("wrong back route");
   window.__details.reset();el("event-details-panel").hidden=true;el("annual-calendar-panel").hidden=false;void window.__calendar.open(false,y);
  }});
  window.__calendar=window.createBasecampAnnualCalendar({client,el,getUnit,getActor:()=>"fixture-owner",getGeneration,canAdmin:()=>window.__admin,openEvent:(e,y,sourceName)=>{
   el("annual-calendar-panel").hidden=true;window.__calendar.reset();el("event-details-panel").hidden=false;
   window.__details.open(e,"annual-calendar-panel",{annualYear:y,sourceName,summaryOnly:e.archived===true||window.BasecampAnnualModel.isSupplementalSource(e.source)});
  }});
  return window.__calendar.open(false);
 },{events:makeEvents(dense,filterFixtures),year,filterFixtures});
 await page.locator("#annual-calendar-sheet .annual-month").first().waitFor({state:"visible"});
 assert.equal(await page.locator("#annual-calendar-sheet .annual-month").count(),12);
 assert.ok((await page.locator("#annual-calendar-sheet").innerText()).includes("PRIVATE FIXTURE ENTRY"));
}
// Verify rendered geometry rather than CSSOM serialization: Chromium can
// return a track expression (repeat/minmax) instead of resolved pixel tracks.
function assertMobileFilterColumns(groups){
 assert.equal(groups.length,2,"calendar sources and event types must both be present");
 assert.deepEqual(groups[0].items.map(i=>i.label),["Scoutbook","Private fixture calendar (Only Me)","US Holidays"],"fixture must include authorized feeds and the generated holiday source");
 assert.equal(groups[1].items.length,4,"exactly four event type checkboxes must be present");
 const tolerance=2;
 for(const group of groups){
  const {items,bounds,name}=group;
  assert.ok(items.length>=2,name+": requires two populated columns");
  const left=items[0],right=items[1];
  assert.ok(right.box.left-left.box.right>=8,name+": checkbox columns must be distinct and separated");
  for(let i=0;i<items.length;i++){
   const item=items[i],column=i%2===0?left:right;
   const tag=name+" / "+item.label;
   assert.ok(item.visible&&item.box.width>0&&item.box.height>0,tag+": checkbox must be visible");
   assert.ok(item.row.height>=32-tolerance,tag+": label touch area must be at least 32px");
   assert.ok(item.row.left>=bounds.left-tolerance&&item.row.right<=bounds.right+tolerance,tag+": label must stay inside filter group");
   assert.ok(item.box.left>=item.row.left-tolerance&&item.box.right<=item.row.right+tolerance&&item.box.top>=item.row.top-tolerance&&item.box.bottom<=item.row.bottom+tolerance,tag+": checkbox must stay within its label");
   assert.ok(Math.abs(item.box.left-column.box.left)<=tolerance,tag+": checkbox must align with its column");
   if(i%2===1){
    const previous=items[i-1];
    assert.ok(previous.row.right<=item.row.left+tolerance,tag+": labels must not overlap across columns");
    assert.ok(Math.abs(previous.row.top-item.row.top)<=tolerance,tag+": paired labels must share a row");
    assert.ok(Math.abs((previous.box.top+previous.box.bottom)/2-(item.box.top+item.box.bottom)/2)<=tolerance,tag+": paired checkboxes must share a horizontal centerline");
   }
   if(i>=2)assert.ok(item.row.top>=items[i-2].row.bottom-tolerance,tag+": successive rows must not overlap");
  }
 }
}
async function verifyCompactControls(page,mode="desktop"){
 const controls=await page.locator("#annual-calendar-panel").evaluate(panel=>{
  const title=panel.querySelector(".annual-toolbar"),sheet=panel.querySelector(".annual-sheet"),buttons=[...title.querySelectorAll(".annual-actions button")];
  const bounds=panel.getBoundingClientRect(),header=title.getBoundingClientRect();
  const rect=e=>{const {left,right,top,bottom,width,height}=e.getBoundingClientRect();return {left,right,top,bottom,width,height};};
  const interactive=[...title.querySelectorAll("button"),...panel.querySelectorAll("#annual-calendar-year,.annual-filter input,#annual-calendar-reset-filters")];
  const back=panel.querySelector(".resource-back-button"),reset=panel.querySelector("#annual-calendar-reset-filters"),resetStyle=getComputedStyle(reset),filterBar=panel.querySelector(".annual-filter-bar");
  const notices=[...panel.querySelectorAll(".annual-preference-tools p")].map(p=>({quiet:p.dataset.quiet,position:getComputedStyle(p).position,height:p.getBoundingClientRect().height}));
  return {back:rect(back),heading:rect(panel.querySelector("#annual-calendar-title")),year:rect(panel.querySelector(".annual-year-label")),reset:rect(reset),resetStyle:{background:resetStyle.backgroundColor,border:resetStyle.borderTopWidth,decoration:resetStyle.textDecorationLine},filterBar:rect(filterBar),notices,edit:rect(panel.querySelector("#annual-calendar-edit-mode")),header:rect(title),height:sheet.getBoundingClientRect().top-header.top,buttonWidths:buttons.map(e=>e.getBoundingClientRect().width),buttonHeights:buttons.map(e=>e.getBoundingClientRect().height),buttonTops:buttons.map(e=>e.getBoundingClientRect().top),width:bounds.width,sections:[...panel.children].filter(e=>!e.hidden).map(e=>({name:e.id||e.className,height:e.getBoundingClientRect().height})),filterRows:[...panel.querySelectorAll(".annual-filters fieldset")].map(e=>({
   name:e.querySelector("legend").textContent,bounds:rect(e),
   items:[...e.querySelectorAll(".annual-filter")].map(label=>{
    const box=label.querySelector('input[type="checkbox"]'),style=getComputedStyle(box);
    return {label:label.textContent.trim(),row:rect(label),box:rect(box),visible:style.display!=="none"&&style.visibility==="visible"};
   })
  })),contained:interactive.every(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=bounds.left-1&&r.right<=bounds.right+1;})};
 });
 const mobile=mode==="mobile",narrow=mode==="narrow";
 console.log("Compact controls "+mode+": "+JSON.stringify(controls));
 assert.ok(controls.height<=(mobile?560:narrow?320:235),"controls occupy too much vertical space: "+controls.height);
 if(!mobile&&!narrow)assert.ok(controls.width>=800,"desktop test must use the signed-in workspace width");
 assert.ok(controls.contained,"toolbar and filters must fit available width");
 assert.ok(controls.year.top>=controls.heading.bottom-1&&Math.abs(controls.year.left-controls.heading.left)<=2,"scouting year is directly below the left-aligned calendar title");
 assert.equal(controls.resetStyle.background,"rgba(0, 0, 0, 0)","reset looks like a link");
 assert.equal(controls.resetStyle.border,"0px","reset has no button border");
 assert.ok(controls.resetStyle.decoration.includes("underline"),"reset link is recognizable");
 assert.ok(controls.notices.every(n=>n.quiet==="true"&&n.position==="absolute"&&n.height<=1),"routine status text takes no visible space");
 if(!mobile&&!narrow){
  assert.ok(Math.abs((controls.back.top+controls.back.bottom)/2-(controls.header.top+controls.header.bottom)/2)<=2,"back and actions share top row");
  assert.ok(controls.heading.top>=controls.header.bottom-2&&controls.filterBar.top>=controls.header.bottom-2,"title and filters are on the next row");
  assert.ok(Math.abs(controls.reset.right-controls.filterBar.right)<=2,"reset is last and right aligned");
  const last=controls.filterRows[1].items.at(-1).row;
  assert.ok(Math.abs((controls.reset.top+controls.reset.bottom)/2-(last.top+last.bottom)/2)<=4,"reset shares the last filter row");
 }
 if(mobile)assert.ok(controls.reset.height>=44,"reset remains touch friendly");
 assert.ok(Math.abs(controls.edit.right-controls.header.right)<=2&&Math.abs(controls.edit.top-controls.header.top)<=2,"admin edit button stays at the top right");
 assert.ok(controls.edit.width>=44&&controls.edit.height>=(mobile?44:32),"edit button remains usable");
 assert.ok(controls.buttonWidths.every(w=>w<controls.width),"buttons should not fill entire desktop or mobile panel");
 if(mobile){
  assert.ok(controls.buttonHeights.every(h=>h>=44),"mobile action targets too small");
  assert.ok(Math.max(...controls.buttonTops)-Math.min(...controls.buttonTops)<3,"mobile actions should share one row");
  assertMobileFilterColumns(controls.filterRows);
 }
 else if(!narrow)assert.ok(Math.max(...controls.buttonTops)-Math.min(...controls.buttonTops)<3,"desktop action buttons should share one row");
}
async function verifyEventColors(page,root){
 const color=(hex)=>"rgb("+[1,3,5].map(n=>parseInt(hex.slice(n,n+2),16)).join(", ")+")";
 const specs=[
  [3,16,"Troop Court of Honor","outing"],[4,17,"Troop Holiday Party","outing"],
  [4,18,"Museum Overnight Adventure","outing"],[4,19,"Museum Overnight Adventure","outing"],[4,20,"Museum Overnight Adventure","outing"],
  [5,2,"First Aid with Example EMS","outing"],[5,9,"University of Scouting","leadership"],
  [0,7,"Fictional unclassified activity","other"]
 ];
 for(const [month,day,title,type] of specs){
  const key=new Date(Date.UTC(year,7+month,1)).toISOString().slice(0,7);
  // A crowded printed month may continue across several cards. The grid
  // repeats, but the corresponding event can appear in a later block.
  const card=page.locator(root+' .annual-month[data-month="'+key+'"]');
  const event=card.locator(".annual-event").filter({hasText:title}).first();
  const cell=card.locator(".annual-days td").filter({hasText:new RegExp("^"+day+"$")}).first();
  const want=color(model.types[type].color);
  assert.equal(await event.evaluate(e=>getComputedStyle(e).backgroundColor),want,"event row color: "+title);
  const actual=await cell.evaluate(e=>({color:getComputedStyle(e).backgroundColor,image:getComputedStyle(e).backgroundImage}));
  assert.ok(actual.color===want||actual.image.includes(want),"date cell color: "+title+" "+day);
  if(month===4&&day===17)assert.ok(actual.image.includes(color(model.types.meeting.color))&&actual.image.includes(want),"overlapping meeting and party colors");
 }
}
async function printCopy(page,file,dense=false){
 const restricted=page.getByRole("checkbox",{name:"Private fixture calendar (Only Me)",exact:true});
 await restricted.uncheck();
 await page.evaluate(()=>{window.__printCapture=null;});
 await page.locator("#annual-calendar-print").click();
 await page.waitForFunction(()=>typeof window.__printCapture==="string"&&window.__printCapture.length>0);
 const copy=await page.evaluate(()=>window.__printCapture);
 assert.ok(!copy.includes("PRIVATE FIXTURE ENTRY")&&!copy.includes("Private fixture calendar"),"deselected restricted source excluded from print");
 assert.ok(!copy.includes("annual-type-link")&&!copy.includes("annual-calendar-edit-mode"),"printed calendar contains no editing or navigation controls");
 await page.evaluate(copy=>{document.getElementById("annual-calendar-print-root").innerHTML=copy;document.body.classList.add("annual-print-mode");},copy);
 await page.emulateMedia({media:"print"});
 await verifyEventColors(page,"#annual-calendar-print-root");
 const pdf=await page.pdf({path:file,preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
 const eventWords=assertPdfText(pdf,"Fictional",dense?2:7.4);
 assertPdfText(pdf,"Su",dense?2:7);
 assert.ok(Math.max(...eventWords.map(w=>w.x))-Math.min(...eventWords.map(w=>w.x))>230,"Calendar must use both halves of the printable width");
 const bottom=assertPdfText(pdf,"July",dense?2:7);
 assert.ok(bottom.some(w=>w.y>400),"Calendar must use the lower part of the paper, not a shrunken preview");
 await page.emulateMedia({media:"screen"});
 await page.evaluate(()=>{document.body.classList.remove("annual-print-mode");document.getElementById("annual-calendar-print-root").replaceChildren();});
 const info=execFileSync("pdfinfo",[file],{encoding:"utf8"});
 assert.match(info,/Page size:\s+612 x 792 pts/,"portrait US Letter");
 const text=execFileSync("pdftotext",["-layout",file,"-"],{encoding:"utf8"});
 assert.ok(!text.includes("PRIVATE FIXTURE ENTRY"),"restricted title in PDF");
 assert.match(text,/August/);assert.match(text,/July/);
 await restricted.check();
 return {pages:Number(info.match(/Pages:\s+(\d+)/)?.[1]),text};
}

async function verifyTypeManager(browser){
 const start=html.indexOf('<section id="calendar-sources-admin-panel"'),end=html.indexOf('<section id="google-calendar-admin-panel"',start);
 assert.ok(start>=0&&end>start,"admin annual calendar panel");
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 try{
  await page.route("https://fixture.invalid/**",r=>r.fulfill({contentType:"text/html",body:"<!doctype html><title>Annual settings fixture</title>"}));
  await page.goto("https://fixture.invalid/");
  await page.setContent('<main class="panel">'+html.slice(start,end).replace('id="calendar-sources-admin-panel" hidden','id="calendar-sources-admin-panel"')+'</main>');
  for(const file of styles)await page.addStyleTag({path:path.join(docs,file)});
  for(const file of ["annual-calendar-model-v1.js","calendar-sources-admin-v2.js"])await page.addScriptTag({path:path.join(docs,file)});
  await page.evaluate(async()=>{
   window.__saved=window.BasecampAnnualModel.defaultCatalog();window.__saved.types.push({key:"holiday",label:"Holiday",color:"#fabf8f",filter:true});window.__writes=[];
   const client={rpc:async(name,p)=>{
    if(name==="get_toolbox_annual_event_type_catalog")return {data:structuredClone(window.__saved)};
    if(name==="save_toolbox_annual_event_type_catalog"){
     if(p.p_expected_version!==window.__saved.version||p.p_expected_actor!=="admin")return {error:true};
     window.__writes.push(p);window.__saved={version:window.__saved.version+1,types:structuredClone(p.p_types)};
     return {data:structuredClone(window.__saved)};
    }
    if(name==="get_toolbox_annual_calendar_retention")return {data:5};
    if(name==="list_toolbox_calendar_sources_admin"||name==="get_toolbox_calendar_sources_sync_status")return {data:[]};
    return {error:true};
   }};
   window.confirm=()=>true;
   const el=id=>document.getElementById(id);
   window.__manager=window.createBasecampCalendarSourcesAdmin({client,el,getUnit:()=>"unit",getActor:()=>"admin",getGeneration:()=>1,navigate:()=>{}});
   await window.__manager.open();
  });
  assert.equal(await page.locator("#calendar-source-management").isVisible(),false);
  const rows=page.locator(".annual-type-setting-row");
  await rows.first().waitFor();assert.equal(await rows.count(),9);
  assert.equal(await rows.getByRole("button",{name:"Required"}).count(),3);
  assert.equal(await page.getByRole("textbox",{name:"Name of Holiday",exact:true}).count(),0);
  assert.equal(await page.locator('#calendar-source-type option[value="holiday"]').count(),0);
  const school=rows.filter({has:page.getByRole("textbox",{name:"Name of School Event",exact:true})});
  await school.locator('input[type="text"]').fill("School / Break");
  await school.locator('input[type="color"]').fill("#123456");
  await school.getByRole("checkbox").uncheck();
  await page.getByRole("button",{name:"Add Event Type",exact:true}).click();
  await rows.last().locator('input[type="text"]').fill("Community Service");
  await rows.last().locator('input[type="color"]').fill("#245b45");
  await page.locator("#annual-type-save").click();
  await page.waitForFunction(()=>document.getElementById("annual-type-catalog-status").textContent.includes("Event types saved"));
  const saved=await page.evaluate(()=>window.__saved);
  assert.equal(saved.version,1);
  assert.ok(!saved.types.some(t=>t.key==="holiday"));
  assert.deepEqual(saved.types.find(t=>t.key==="school"),{key:"school",label:"School / Break",color:"#123456",filter:false});
  const service=saved.types.find(t=>t.label==="Community Service");
  assert.match(service.key,/^custom_[0-9a-f]{32}$/);
  assert.ok(service.filter);
  assert.equal(await page.locator('#calendar-source-type option[value="'+service.key+'"]').textContent(),"Community Service");
  await rows.last().getByRole("button",{name:"Remove"}).click();
  await page.locator("#annual-type-save").click();
  await page.waitForFunction(()=>window.__saved.version===2);
  assert.equal(await rows.count(),9);
  assert.equal(await page.locator('#calendar-source-type option[value="'+service.key+'"]').count(),0);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.locator("#annual-type-management").evaluate(e=>e.scrollWidth<=e.clientWidth+2),"mobile event type manager fits");
  await page.evaluate(()=>window.__manager.open("sources"));
  assert.equal(await page.locator("#annual-type-management").isVisible(),false);
  assert.equal(await page.locator("#calendar-source-management").isVisible(),true);
  assert.equal(await page.locator("#calendar-sources-title").textContent(),"Calendar Sources");
  // The hidden add/edit form contains two more buttons; only displayed
  // actions have layout dimensions until that form is opened.
  const dimensions=()=>page.locator("#calendar-source-management .calendar-source-actions > button:visible").evaluateAll(buttons=>buttons.map(b=>({label:b.textContent,width:b.offsetWidth,parent:b.parentElement.clientWidth,height:b.offsetHeight})));
  const mobileActions=await dimensions();
  assert.equal(mobileActions.length,4,"Three connected calendars and retention action are visible");
  for(const b of mobileActions)assert.ok(b.height>=44&&b.width<b.parent,"Mobile source actions remain touch-friendly without filling the row: "+JSON.stringify(b));
  await page.setViewportSize({width:1280,height:900});
  const desktopActions=await dimensions();
  assert.equal(desktopActions.length,4);
  for(const b of desktopActions)assert.ok(b.height>=34&&b.height<=40&&b.width<b.parent,"Desktop source actions are compact: "+JSON.stringify(b));
  await page.locator("#calendar-source-add").click();
  const editActions=await dimensions();
  assert.equal(editActions.length,6,"Add Calendar reveals save and cancel actions");
  for(const b of editActions)assert.ok(b.height>=34&&b.height<=40&&b.width<b.parent,"Visible editor actions are compact: "+JSON.stringify(b));
  await page.locator("#calendar-source-cancel").click();
  await page.evaluate(()=>{document.getElementById("calendar-sources-retention").value="3";window.confirm=()=>false;});
  assert.equal(await page.evaluate(()=>window.__manager.canLeave("calendar-sources-admin-panel")),false,"Switching sections preserves unsaved settings confirmation");
  await page.evaluate(()=>{document.getElementById("calendar-sources-retention").value="5";window.confirm=()=>true;});
  await page.evaluate(()=>window.__manager.open());
  assert.equal(await page.locator("#annual-type-management").isVisible(),true);
  assert.equal(await page.locator("#calendar-source-management").isVisible(),false);
 }finally{await page.close();}
}

(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.route(/^https?:\/\//,r=>r.abort());
  await fixture(page);
  const pairs=await page.locator("#annual-calendar-sheet .annual-month-pair").count();assert.equal(pairs,6);
  const positions=await page.locator("#annual-calendar-sheet .annual-month-pair").first().locator(".annual-month").evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,y:e.getBoundingClientRect().y})));
  assert.ok(positions[0].x<positions[1].x&&Math.abs(positions[0].y-positions[1].y)<2,"paired month alignment");
  await verifyCompactControls(page);
  assert.equal(await page.getByRole("button",{name:"Print view / PDF",exact:true}).count(),1);
  assert.equal(await page.getByRole("button",{name:"Print for Everyone / PDF",exact:true}).count(),0);
  await page.evaluate(()=>{window.__printCapture=null;window.__confirmAnswer=false;});
  await page.locator("#annual-calendar-print").click();
  assert.match(await page.evaluate(()=>window.__confirmCalls.at(-1)),/restricted calendars/);
  assert.equal(await page.evaluate(()=>window.__printCapture),null,"canceling restricted print produces no copy");
  await page.evaluate(()=>{window.__confirmAnswer=true;});
  await page.locator("#annual-calendar-print").click();
  await page.waitForFunction(()=>typeof window.__printCapture==="string"&&window.__printCapture.includes("PRIVATE FIXTURE ENTRY"));
  assert.match(await page.evaluate(()=>window.__printCapture),/do not distribute to unauthorized recipients/);
  await verifyEventColors(page,"#annual-calendar-sheet");
  const federalHolidays=page.getByRole("checkbox",{name:"US Holidays",exact:true});
  const laborDay=page.locator("#annual-calendar-sheet .annual-event-name").getByText("Labor Day",{exact:true});
  assert.equal(await laborDay.count(),1);
  await federalHolidays.uncheck();
  assert.equal(await laborDay.count(),0);
  await federalHolidays.check();
  assert.equal(await laborDay.count(),1);
  assert.equal(await page.getByRole("checkbox",{name:"Holiday",exact:true}).count(),0);
  const holiday=page.getByRole("checkbox",{name:"School Event",exact:true});
  await holiday.uncheck();
  assert.equal(await laborDay.count(),1,"US Holidays independent of event-type filters");
  assert.equal(await page.locator("#annual-calendar-sheet .annual-event-name").filter({hasText:"Fictional school holiday"}).count(),0,"compact filters still update calendar");
  assert.equal(await page.locator("#annual-calendar-sheet .annual-event-name").filter({hasText:"Fictional camping outing"}).count(),12,"outings remain visible");
  await page.locator("#annual-calendar-reset-filters").click();
  await page.waitForFunction(()=>document.getElementById("annual-calendar-preference-status").textContent==="Filters saved to your account.");
  assert.ok(await holiday.isChecked(),"reset restores event filters");
  await verifyEventColors(page,"#annual-calendar-sheet");
  await page.screenshot({path:path.join(out,"desktop-fixture.png"),fullPage:true});
  const normal=await printCopy(page,path.join(out,"annual-calendar-fixture.pdf"));
  assert.equal(normal.pages,1,"Typical full year must fit on exactly one portrait Letter page");
  for(const month of ["August","September","October","November","December","January","February","March","April","May","June","July"])assert.ok(normal.text.includes(month),"missing month "+month);
  for(const title of ["Fictional camping","Fictional PLC","Fictional school"]){const count=normal.text.split(title).length-1;assert.equal(count,12,"missing event title: "+title);}
  assert.ok(normal.text.includes("WRAPCHECK"),"long event title clipped");
  const toggle=page.locator("#annual-calendar-edit-mode");
  assert.equal(await toggle.getAttribute("aria-pressed"),"false","admins default to view mode");
  const back=page.getByRole("button",{name:"← Back to Annual Calendar",exact:true});
  const plainEventLink=page.getByRole("button",{name:"Open event: Museum Overnight Adventure",exact:true});
  assert.equal(await plainEventLink.evaluate(b=>getComputedStyle(b).textDecorationLine),"none","event links have no underline");
  assert.equal(await plainEventLink.evaluate(b=>getComputedStyle(b).cursor),"pointer","event links remain clickable");
  await page.getByRole("button",{name:"Open event: Museum Overnight Adventure",exact:true}).click();
  await page.locator("#event-detail-document").waitFor({state:"visible"});
  assert.equal(await page.locator("#event-detail-title").textContent(),"Museum Overnight Adventure");
  assert.equal(await page.evaluate(()=>window.__detailCalls.length),1,"normal click loads real event information");
  assert.equal(await page.evaluate(()=>window.__typeCalls.length),0,"normal click does not edit");
  await back.click();await toggle.waitFor({state:"visible"});
  await page.locator("#annual-calendar-sheet .annual-month").first().waitFor({state:"visible"});
  assert.equal(await page.locator("#annual-calendar-year").inputValue(),String(year));
  assert.equal(await toggle.getAttribute("aria-pressed"),"false","return in view mode");
  await page.getByRole("button",{name:"Open event: PRIVATE FIXTURE ENTRY",exact:true}).click();
  assert.equal(await page.locator("#event-detail-title").textContent(),"PRIVATE FIXTURE ENTRY");
  assert.match(await page.locator("#event-detail-status").textContent(),/Calendar summary only/);
  assert.equal(await page.evaluate(()=>window.__detailCalls.length),1,"supplemental event must not read legacy event information");
  assert.equal(await page.evaluate(()=>window.__rsvpCalls),1,"supplemental event must not request RSVP");
  await back.click();await page.locator("#annual-calendar-sheet .annual-month").first().waitFor({state:"visible"});
  await page.getByRole("button",{name:"Open event: Fictional camping outing",exact:true}).first().click();
  assert.match(await page.locator("#event-detail-status").textContent(),/Archived calendar event/);
  assert.equal(await page.evaluate(()=>window.__detailCalls.length),1,"archived event must not request live record");
  await back.click();await page.locator("#annual-calendar-sheet .annual-month").first().waitFor({state:"visible"});
  await toggle.click();
  assert.equal(await toggle.textContent(),"Done");assert.equal(await toggle.getAttribute("aria-pressed"),"true");
  // Verify a later month opens locally instead of jumping back to August.
  const later=page.getByRole("button",{name:"Change event type: Museum Overnight Adventure",exact:true});
  await later.evaluate(b=>b.closest(".annual-month").scrollIntoView({block:"center"}));
  const monthBefore=await later.evaluate(b=>b.closest(".annual-month").getBoundingClientRect().top);
  await later.click();
  const localEditor=page.locator("#annual-calendar-type-editor");
  const placement=await later.evaluate(b=>{
   const m=b.closest(".annual-month").getBoundingClientRect(),p=document.getElementById("annual-calendar-type-editor").getBoundingClientRect();
   return {monthTop:m.top,monthLeft:m.left,monthRight:m.right,popupTop:p.top,popupBottom:p.bottom,popupLeft:p.left,popupRight:p.right,width:document.documentElement.clientWidth,height:window.innerHeight};
  });
  assert.ok(Math.abs(placement.monthTop-monthBefore)<=2,"opening editor must not move the selected month");
  assert.ok(Math.abs(placement.popupBottom-(placement.monthTop-8))<=2,"editor opens just above the selected month when room is available");
  assert.ok(placement.popupLeft<placement.monthRight&&placement.popupRight>placement.monthLeft,"popup aligned with selected month");
  assert.ok(placement.popupTop>=0&&placement.popupRight<=placement.width&&placement.popupBottom<=placement.height,"popup is visible within the viewport");
  assert.equal(await localEditor.getAttribute("role"),"dialog");
  await page.keyboard.press("Escape");
  assert.equal(await localEditor.isVisible(),false,"Escape closes the popup");
  assert.ok(await later.evaluate(b=>document.activeElement===b),"Escape restores focus without scrolling");
  await later.click();await localEditor.getByRole("button",{name:"Cancel",exact:true}).click();
  assert.ok(await later.evaluate(b=>document.activeElement===b),"Cancel restores focus");
  await later.click();await page.evaluate(()=>document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true})));
  assert.equal(await localEditor.isVisible(),false,"outside click dismisses popup");
  assert.equal(await page.getByRole("button",{name:"Change event type: Fictional unclassified activity",exact:true}).evaluate(b=>getComputedStyle(b).textDecorationLine),"none","edit links have no underline");
  await page.getByRole("button",{name:"Change event type: Fictional unclassified activity",exact:true}).click();
  const editor=page.locator("#annual-calendar-type-editor");
  for(const name of ["Save type","Cancel"]){
   const geometry=await editor.getByRole("button",{name,exact:true}).evaluate(e=>({width:e.getBoundingClientRect().width,editor:e.parentElement.getBoundingClientRect().width}));
   assert.ok(geometry.width<=180&&geometry.width<geometry.editor/2,"compact event editor action: "+name);
  }
  await page.locator("#annual-calendar-type-editor select").last().selectOption("fundraising");
  await page.getByRole("button",{name:"Save type",exact:true}).click();
  await page.waitForFunction(()=>document.getElementById("annual-calendar-status").textContent.includes("Event type saved"));
  const changed=page.locator("#annual-calendar-sheet .annual-month[data-month=\""+year+"-08\"]");
  assert.equal(await changed.locator(".annual-event").filter({hasText:"Fictional unclassified activity"}).evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(245, 230, 173)");
  assert.equal(await changed.locator(".annual-days td").filter({hasText:/^7$/}).evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(245, 230, 173)");
  await page.getByRole("button",{name:"Change event type: Fictional camping outing",exact:true}).first().click();
  await page.getByRole("button",{name:"Remove archived event",exact:true}).click();
  await page.waitForFunction(()=>window.__archivedCalls.length===1&&document.getElementById("annual-calendar-status").textContent.includes("Archived copy removed"));
  assert.equal(await page.locator("#annual-calendar-sheet .annual-event-name").filter({hasText:"Fictional camping outing"}).count(),11);
  await page.getByRole("button",{name:"Change event type: Fictional camping outing",exact:true}).first().click();
  assert.equal(await page.getByRole("button",{name:"Remove archived event",exact:true}).count(),0,"live occurrence must not expose remove");
  await toggle.click();assert.equal(await toggle.getAttribute("aria-pressed"),"false");
  assert.equal(await page.locator("#annual-calendar-type-editor").isVisible(),false,"Done closes type editor");
  assert.ok(await page.getByRole("button",{name:"Open event: Fictional unclassified activity",exact:true}).isVisible());
  await page.evaluate(()=>{window.__admin=false;return window.__calendar.open(false);});
  assert.equal(await toggle.isVisible(),false,"non-admin never sees edit toggle");
  assert.equal(await page.getByRole("button",{name:/^Change event type:/}).count(),0,"non-admin cannot edit categories even if fixture advertises source management");
  await page.getByRole("button",{name:"Open event: Fictional unclassified activity",exact:true}).click();
  await page.locator("#event-detail-document").waitFor({state:"visible"});
  assert.equal(await page.locator("#event-detail-title").textContent(),"Fictional unclassified activity");
  assert.equal(await page.evaluate(()=>window.__typeCalls.length),1,"only explicit admin edit saved a type");
  await back.click();await page.locator("#annual-calendar-sheet .annual-month").first().waitFor({state:"visible"});
  const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,deviceScaleFactor:1,hasTouch:true,userAgent:"Mozilla/5.0 (Linux; Android 17; Pixel 10 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36",acceptDownloads:true});
  await mobile.route(/^https?:\/\//,r=>r.abort());await fixture(mobile);
  await verifyCompactControls(mobile,"mobile");
  // Negative control: force one column and prove the geometric assertion
  // rejects it independently of the height test; restore the real CSS.
  await mobile.evaluate(()=>{document.querySelectorAll(".annual-filters fieldset").forEach(e=>e.style.setProperty("grid-template-columns","minmax(0,1fr)","important"));});
  try{
   const groups=await mobile.locator(".annual-filters fieldset").evaluateAll(es=>es.map(e=>{
    const rect=n=>{const {left,right,top,bottom,width,height}=n.getBoundingClientRect();return {left,right,top,bottom,width,height};};
    return {name:e.querySelector("legend").textContent,bounds:rect(e),items:[...e.querySelectorAll(".annual-filter")].map(label=>{const box=label.querySelector('input[type="checkbox"]');return {label:label.textContent.trim(),row:rect(label),box:rect(box),visible:true};})};
   }));
   assert.throws(()=>assertMobileFilterColumns(groups),/checkbox columns must be distinct/,"one-column regression must be rejected");
  }finally{
   await mobile.evaluate(()=>{document.querySelectorAll(".annual-filters fieldset").forEach(e=>e.style.removeProperty("grid-template-columns"));});
  }
  await verifyCompactControls(mobile,"mobile");
  await verifyEventColors(mobile,"#annual-calendar-sheet");
  assert.equal(await mobile.locator(".annual-type-link").first().evaluate(b=>getComputedStyle(b).textDecorationLine),"none","mobile event links have no underline");
  assert.equal(await mobile.getByRole("checkbox",{name:"Holiday",exact:true}).count(),0);
  const mobileSource=mobile.getByRole("checkbox",{name:"US Holidays",exact:true});
  const mobileLaborDay=mobile.locator("#annual-calendar-sheet .annual-event-name").getByText("Labor Day",{exact:true});
  await mobileSource.uncheck();assert.equal(await mobileLaborDay.count(),0);
  await mobileSource.check();assert.equal(await mobileLaborDay.count(),1);
  const mobileHoliday=mobile.getByRole("checkbox",{name:"School Event",exact:true});
  await mobileHoliday.uncheck();
  assert.equal(await mobile.locator("#annual-calendar-sheet .annual-event-name").filter({hasText:"Fictional school holiday"}).count(),0,"mobile filters remain functional");
  assert.equal(await mobile.locator("#annual-calendar-sheet .annual-event-name").filter({hasText:"Fictional camping outing"}).count(),12,"outings remain visible on mobile");
  await mobile.locator("#annual-calendar-reset-filters").click();
  await mobile.waitForFunction(()=>document.getElementById("annual-calendar-preference-status").textContent==="Filters saved to your account.");
  assert.ok(await mobileHoliday.isChecked(),"mobile reset restores filters");
  await verifyEventColors(mobile,"#annual-calendar-sheet");
  // A mobile click also uses a viewport-contained editor without moving
  // the selected month, even near a screen edge.
  await mobile.locator("#annual-calendar-edit-mode").click();
  const mobileEvent=mobile.getByRole("button",{name:"Change event type: Museum Overnight Adventure",exact:true});
  await mobileEvent.evaluate(b=>b.closest(".annual-month").scrollIntoView({block:"center"}));
  const mobileMonthTop=await mobileEvent.evaluate(b=>b.closest(".annual-month").getBoundingClientRect().top);
  await mobileEvent.click();
  const mobilePopup=mobile.locator("#annual-calendar-type-editor");
  const mobileBounds=await mobilePopup.evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:document.documentElement.clientWidth,height:window.innerHeight};});
  assert.ok(mobileBounds.top>=0&&mobileBounds.left>=0&&mobileBounds.right<=mobileBounds.width&&mobileBounds.bottom<=mobileBounds.height,"mobile popup fits viewport");
  assert.ok(Math.abs(await mobileEvent.evaluate(b=>b.closest(".annual-month").getBoundingClientRect().top)-mobileMonthTop)<=2,"mobile editor does not shift month");
  await mobilePopup.getByRole("button",{name:"Cancel",exact:true}).click();
  assert.equal(await mobilePopup.isVisible(),false);
  await mobile.locator("#annual-calendar-edit-mode").click();
  const order=await mobile.locator("#annual-calendar-sheet .annual-month").evaluateAll(es=>es.map(e=>({month:e.dataset.month,y:e.getBoundingClientRect().y})).sort((a,b)=>a.y-b.y).map(e=>e.month));
  assert.deepEqual(order,[...order].sort(),"mobile months chronological");
  assert.ok(await mobile.locator("#annual-calendar-sheet").evaluate(e=>e.scrollWidth<=e.clientWidth+2),"mobile calendar should not overflow");
  await mobile.screenshot({path:path.join(out,"mobile-fixture.png"),fullPage:true});
  // Exercise the real PDF download, not Chromium's desktop page.pdf().
  // Capture painted text to verify the raster document retains authorized
  // content, including Unicode and all month headings.
  await mobile.evaluate(()=>{
    window.__printCapture=null;window.__pdfPainted=[];
    const original=CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText=function(text,...args){window.__pdfPainted.push(String(text));return original.call(this,text,...args);};
    window.__confirmAnswer=false;
  });
  await mobile.locator("#annual-calendar-print").click();
  assert.match(await mobile.evaluate(()=>window.__confirmCalls.at(-1)),/restricted calendars/);
  assert.deepEqual(await mobile.evaluate(()=>window.__pdfPainted),[],"No private PDF when confirmation is declined");
  await mobile.getByRole("checkbox",{name:"Private fixture calendar (Only Me)",exact:true}).uncheck();
  await mobile.evaluate(()=>{window.__confirmAnswer=true;});
  const downloadPromise=mobile.waitForEvent("download");
  await mobile.locator("#annual-calendar-print").click();
  const downloaded=await downloadPromise;
  assert.match(downloaded.suggestedFilename(),/^BASE-CAMP-Annual-Calendar-\d{4}-\d{4}\.pdf$/);
  const mobileFile=path.join(out,"mobile-calendar-fixture.pdf");await downloaded.saveAs(mobileFile);
  const mobileInfo=execFileSync("pdfinfo",[mobileFile],{encoding:"utf8"});
  assert.match(mobileInfo,/Pages:\s+1\b/,"The downloaded file has exactly one page");
  assert.match(mobileInfo,/Page size:\s+612 x 792 pts/,"The downloaded file is US Letter portrait");
  const images=execFileSync("pdfimages",["-list",mobileFile],{encoding:"utf8"});
  assert.match(images,/\b2448\s+3168\b/,"288 dpi full-page image");
  execFileSync("pdftoppm",["-f","1","-l","1","-r","144","-png",mobileFile,path.join(out,"mobile-native-render")]);
  const painted=(await mobile.evaluate(()=>window.__pdfPainted)).join(" ");
  for(const month of ["August","September","October","November","December","January","February","March","April","May","June","July"])assert.ok(painted.includes(month),"Missing painted month "+month);
  for(const title of ["Fictional camping outing","Fictional PLC meeting","Fictional school holiday","WRAPCHECK","Museum Overnight Adventure"])assert.ok(painted.includes(title),"Missing painted event "+title);
  assert.ok(!painted.includes("PRIVATE FIXTURE ENTRY"),"Restricted deselected event not painted");
  assert.equal(await mobile.evaluate(()=>window.__printCapture),null,"Mobile PDF never invokes browser HTML printing");
  await mobile.close();
  const narrow=await browser.newPage({viewport:{width:1024,height:900}});
  await narrow.route(/^https?:\/\//,r=>r.abort());await fixture(narrow);
  await verifyCompactControls(narrow,"narrow");
  await verifyEventColors(narrow,"#annual-calendar-sheet");
  await narrow.close();
  const filterPage=await browser.newPage({viewport:{width:1440,height:1000}});
  await filterPage.route(/^https?:\/\//,r=>r.abort());await fixture(filterPage,false,true);
  const eventFilters=filterPage.locator("#annual-calendar-filters fieldset").last();
  assert.deepEqual(await eventFilters.locator("label").allTextContents(),["School Event","PLC & Committee","Council & District","Uncategorized"]);
  const names=["School Event","PLC & Committee","Council & District","Uncategorized"];
  const filtered=["Fictional school holiday","Fixture School Day","Fictional PLC meeting","Fixture Council Activity","Fixture District Activity","Fictional unclassified activity"];
  const sheet=filterPage.locator("#annual-calendar-sheet");
  for(const title of filtered)assert.ok((await sheet.textContent()).includes(title),"initially visible: "+title);
  for(const name of names)await eventFilters.getByRole("checkbox",{name,exact:true}).uncheck();
  await filterPage.waitForFunction(()=>document.getElementById("annual-calendar-preference-status").textContent==="Filters saved to your account.");
  for(const title of filtered)assert.ok(!(await sheet.textContent()).includes(title),"filtered: "+title);
  for(const title of ["Troop Meeting","No Troop Meeting","Fictional camping outing","Fixture Fundraiser"])assert.ok((await sheet.textContent()).includes(title),"core event always shown: "+title);
  assert.deepEqual(await filterPage.evaluate(()=>window.__filterCalls.filter(p=>p.p_key==="council"||p.p_key==="district").map(p=>[p.p_key,p.p_visible])),[["council",false],["district",false]]);
  await filterPage.evaluate(()=>window.__calendar.open(false));
  for(const name of names)assert.equal(await eventFilters.getByRole("checkbox",{name,exact:true}).isChecked(),false,"saved group restored: "+name);
  await filterPage.locator("#annual-calendar-print").click();
  await filterPage.waitForFunction(()=>typeof window.__printCapture==="string"&&window.__printCapture.length>0);
  const filteredPrint=await filterPage.evaluate(()=>window.__printCapture);
  for(const title of filtered)assert.ok(!filteredPrint.includes(title),"print respects filter: "+title);
  for(const title of ["Troop Meeting","No Troop Meeting","Fictional camping outing","Fixture Fundraiser"])assert.ok(filteredPrint.includes(title),"core event printed: "+title);
  await filterPage.locator("#annual-calendar-reset-filters").click();
  await filterPage.waitForFunction(()=>document.getElementById("annual-calendar-preference-status").textContent==="Filters saved to your account.");
  for(const name of names)assert.ok(await eventFilters.getByRole("checkbox",{name,exact:true}).isChecked(),"reset restores "+name);
  for(const title of filtered)assert.ok((await sheet.textContent()).includes(title),"reset restored: "+title);
  await filterPage.evaluate(()=>{
   const key="custom_"+"a".repeat(32);window.__catalog.version=1;
   window.__catalog.types.push({key:"holiday",label:"Holiday",color:"#fabf8f",filter:true});
   window.__catalog.types.push({key,label:"Community Service",color:"#123456",filter:true});
   window.__fixtureEvents.find(e=>e.title==="Fictional unclassified activity").override_type=key;
   return window.__calendar.open(false);
  });
  assert.equal(await eventFilters.getByRole("checkbox",{name:"Holiday",exact:true}).count(),0,"legacy Holiday filter remains retired");
  assert.equal(await sheet.locator(".annual-event").filter({hasText:"Fictional unclassified activity"}).evaluate(e=>getComputedStyle(e).backgroundColor),"rgb(18, 52, 86)");
  const custom=eventFilters.getByRole("checkbox",{name:"Community Service",exact:true});await custom.uncheck();
  assert.ok(!(await sheet.textContent()).includes("Fictional unclassified activity"),"custom filter hides classified event");
  await filterPage.close();
  await verifyTypeManager(browser);
  const dense=await browser.newPage({viewport:{width:1440,height:1000}});
  await dense.route(/^https?:\/\//,r=>r.abort());await fixture(dense,true);
  await dense.getByRole("checkbox",{name:"Private fixture calendar (Only Me)",exact:true}).uncheck();
  await dense.evaluate(()=>{window.__printCapture=null;window.__confirmAnswer=false;});
  await dense.locator("#annual-calendar-print").click();
  await dense.waitForFunction(()=>window.__confirmCalls.at(-1)?.includes("text will be small"));
  assert.equal(await dense.evaluate(()=>window.__printCapture),null,"Declining small text must not open print");
  await dense.evaluate(()=>{window.__confirmAnswer=true;});
  const crowded=await printCopy(dense,path.join(out,"crowded-calendar-fixture.pdf"),true);
  assert.equal(crowded.pages,1,"Crowded calendar still fits one sheet if the member accepts smaller text");
  for(let i=0;i<70;i++)assert.ok(crowded.text.includes("Dense "+String(i).padStart(3,"0")),"missing dense entry "+i);
  console.log("PASS: reference layout, one-page portrait Letter, actual mobile PDF download, all 12 months and normal event titles, crowded calendar fit and small-text confirmation, mobile order, untagged event/date colors, manual override and restricted print confirmation and source filtering");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
