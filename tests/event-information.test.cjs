const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{},URL};vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8"),ctx);
const rules=ctx.window.BasecampEventInformationRules;
test("Only safe HTTP(S) hyperlinks are accepted",()=>{
 assert.equal(rules.safeLink("https://example.invalid/a?q=1"),"https://example.invalid/a?q=1");
 assert.equal(rules.safeLink("http://example.invalid"),"http://example.invalid/");
 for(const input of ["javascript:alert(1)","data:text/html,hello","//example.invalid","https://user:pass@example.invalid","https://example.invalid/\nlink","mailto:user@example.invalid","",null])assert.equal(rules.safeLink(input),null);
});
test("The sanitizer reconstructs only permitted nodes and validated attributes",()=>{
 function node(tag,attrs={},children=[]){return {nodeType:1,tagName:tag,childNodes:children,attrs,getAttribute(k){return this.attrs[k]||null},setAttribute(k,v){this.attrs[k]=v},append(n){this.childNodes.push(n)}}}
 const txt=v=>({nodeType:3,nodeValue:v});
 const input=[node("H2",{onclick:"bad"},[txt("Event")]),node("SCRIPT",{},[txt("bad")]),node("IMG",{src:"https://bad.invalid/x"}),node("A",{href:"javascript:bad()"},[txt("unsafe link")]),node("A",{href:"https://example.invalid",onclick:"bad",style:"bad"},[node("STRONG",{},[txt("good link")])])];
 const doc={createElement(tag){return tag==="template"?{content:{childNodes:input},set innerHTML(v){}}:node(tag.toUpperCase())},createTextNode:txt};
 const out=rules.clean("mock",doc);
 assert.equal(out.childNodes.length,3);
 assert.equal(out.childNodes[0].tagName,"H2");assert.deepEqual(out.childNodes[0].attrs,{});
 assert.equal(out.childNodes[1].nodeValue,"unsafe link");
 assert.equal(out.childNodes[2].tagName,"A");assert.deepEqual(out.childNodes[2].attrs,{href:"https://example.invalid/",target:"_blank",rel:"noopener noreferrer"});
 assert.equal(out.childNodes[2].childNodes[0].tagName,"STRONG");
});
test("Event editor uses server read/write permissions, versions and guarded navigation",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),html=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(app.includes("!eventDetails.canLeave()"));assert.ok(!app.includes("eventDocAdmin"));assert.ok(html.includes('id="event-info-toolbar"'));assert.ok(html.includes('id="event-info-save"'));const topbar=html.slice(html.indexOf('<div class="event-detail-topbar">'),html.indexOf('<header class="event-detail-header">'));assert.ok(topbar.includes('class="event-detail-edit-actions"'));for(const id of ["event-info-edit","event-info-save","event-info-cancel"])assert.ok(topbar.includes('id="'+id+'"'));assert.ok(!html.slice(html.indexOf('<div class="event-doc-toolbar">'),html.indexOf('id="event-info-toolbar"')).includes('id="event-info-save"'));assert.ok(!html.includes('id="event-doc-admin-panel"'));assert.ok(html.includes("./"+activeAsset("event-information","js")));assert.ok(!html.includes('./event-documents-v1.js'));
 assert.ok(js.includes('record?.can_edit'));assert.ok(js.includes('p_expected_version:record.version'));assert.ok(js.includes('save_toolbox_event_information'));
 assert.ok(js.includes('body.replaceChildren(...sanitized.childNodes)'));assert.ok(!js.includes('body.innerHTML='));
});

test("Scoutbook descriptions have a separate, read-only header region",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(h.includes('id="event-detail-description"'));assert.ok(h.includes('id="event-detail-description-text"'));assert.ok(h.includes('id="event-detail-document"'));
 assert.ok(js.includes("showDescription(e.source"));assert.ok(js.includes("rules.descriptionContent(value)"));assert.ok(js.includes("showDescription(null)"));assert.ok(js.includes("doc.createTextNode(value)"));
});

test("Event location adds a bold label only when real location text exists",()=>{
 const doc={createElement:tag=>({tagName:tag.toUpperCase(),textContent:""}),createTextNode:text=>({nodeType:3,textContent:text})};
 const target={ownerDocument:doc,children:[],replaceChildren(...nodes){this.children=nodes;},set textContent(value){this.children=[doc.createTextNode(value)];},get textContent(){return this.children.map(n=>n.textContent).join("");}};
 for(const value of ["Scout Hut","  Example Church  ","<img src=x onerror=alert(1)>"]){
  rules.renderLocation(target,value);
  assert.equal(target.children.length,2);
  assert.equal(target.children[0].tagName,"STRONG");
  assert.equal(target.children[0].textContent,"Location:");
  assert.equal(target.children[1].nodeType,3);
  assert.equal(target.textContent,"Location: "+value.trim());
 }
 for(const value of [undefined,null,"","   "]){
  rules.renderLocation(target,"Scout Hut");
  rules.renderLocation(target,value);
  assert.equal(target.children.length,1);
  assert.equal(target.children[0].nodeType,3);
  assert.equal(target.textContent,"Location not specified");
 }
 const js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(js.includes('rules.renderLocation(el("event-detail-location"),e.location)'));
});

test("Location Map links reject private feed addresses and unsafe URLs",()=>{
 assert.equal(rules.locationMapURL("https://maps.app.goo.gl/example"),"https://maps.app.goo.gl/example");
 for(const value of ["javascript:alert(1)","https://api.scouting.org/advancements/events/calendar/123","https://calendar.google.com/calendar/ical/example/private-token/basic.ics","https://example.invalid/?url=api.scouting.org%2Fadvancements%2Fevents%2Fcalendar%2F123",null])assert.equal(rules.locationMapURL(value),null);
 const h=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(h.indexOf('id="event-detail-description-text"')<h.indexOf('id="event-detail-location-map"'));
 assert.ok(h.includes('>Location Map</a>'));assert.ok(js.includes('e.scoutbook_location_url'));assert.ok(js.includes('map.removeAttribute("href")'));
});

test("Location Map prefers the imported link and falls back to the imported physical address",()=>{
 const address="Example Church - 123 Main St, Easley, SC 29640";
 assert.equal(rules.resolveLocationMap("https://maps.app.goo.gl/example",address),"https://maps.app.goo.gl/example");
 const fallback=new URL(rules.resolveLocationMap(undefined,address));
 assert.equal(fallback.origin,"https://www.google.com");assert.equal(fallback.pathname,"/maps/search/");assert.equal(fallback.searchParams.get("api"),"1");assert.equal(fallback.searchParams.get("query"),address);
 assert.equal(rules.resolveLocationMap("javascript:alert(1)",address),fallback.href);
 for(const value of ["","TBD","Online","Location not specified","https://api.scouting.org/advancements/events/calendar/123","https%3A%2F%2Fapi.scouting.org%2Fadvancements%2Fevents%2Fcalendar%2F123","https://example.invalid/meeting",null])assert.equal(rules.resolveLocationMap(null,value),null);
 const js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(js.includes('rules.resolveLocationMap(mapURL,location)'));
 assert.ok(js.includes('e.source==="scoutbook"?e.location:e.scoutbook_location'));
});

test("Scoutbook event date formatting abbreviates months without changing Eastern dates",()=>{
 const app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8");
 const start=app.indexOf("  const bandDate=new Intl.DateTimeFormat");
 const end=app.indexOf("  function verifiedBandEventLink",start);
 assert.ok(start>=0&&end>start);
 const scope={Date,Intl};
 vm.runInNewContext(app.slice(start,end)+"\nthis.format=bandEventWhen; this.shortDate=d=>scoutbookEventDate(bandDate,d);",scope);
 const event={source:"scoutbook",starts_at:"2027-01-09T13:00:00Z",ends_at:"2027-01-09T21:00:00Z",all_day:false};
 assert.equal(scope.format(event,true),"Saturday, Jan. 9, 2027 • 8:00 AM – 4:00 PM ET");
 assert.equal(scope.format({...event,source:"band"},true),"Saturday, January 9, 2027 • 8:00 AM – 4:00 PM ET");
 assert.equal(scope.format({...event,source:"google"},true),"Saturday, January 9, 2027 • 8:00 AM – 4:00 PM ET");
 assert.equal(scope.shortDate(new Date("2027-08-05T12:00:00Z")),"Aug. 5");
 assert.equal(scope.shortDate(new Date("2027-05-05T12:00:00Z")),"May 5");
 const multi={...event,starts_at:"2027-08-31T12:00:00Z",ends_at:"2027-09-01T16:00:00Z"};
 assert.equal(scope.format(multi),"Aug. 31 8:00 AM – Sep. 1 12:00 PM ET");
 const allDay={...event,all_day:true,starts_at:"2027-08-01T04:00:00Z",ends_at:"2027-08-03T04:00:00Z"};
 assert.equal(scope.format(allDay,true),"Sunday, Aug. 1, 2027 – Monday, Aug. 2, 2027 • All day");
});

 test("Event information editing scrolls the document independently of the formatting and save controls",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("event-information","css"),"utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(html.includes("./"+activeAsset("event-information","css")));
 assert.ok(html.indexOf('id="event-info-save"')<html.indexOf('id="event-info-toolbar"'));
 assert.ok(html.indexOf('id="event-info-toolbar"')<html.indexOf('id="event-detail-document"'));
 const editRule=css.match(/#event-info-toolbar:not\(\[hidden\]\) ~ #event-detail-document\s*\{([^}]+)\}/);
 assert.ok(editRule);assert.match(editRule[1],/height:clamp\(/);assert.match(editRule[1],/overflow-y:auto/);assert.match(editRule[1],/overscroll-behavior-y:contain/);
 assert.ok(js.includes("toolbar.hidden=!editing"));assert.ok(css.includes("height:clamp(160px,42dvh,460px)"));
 });

test("Event Information print uses a sanitized, full-document print sheet and does not require edit access",()=>{
 const html=fs.readFileSync("docs/index.html","utf8"),css=fs.readFileSync("docs/"+activeAsset("event-information","css"),"utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8");
 assert.ok(html.includes('id="event-info-print"')&&html.includes('aria-label="Print Event Information"'));
 assert.ok(js.includes('el("event-info-print").hidden=!ready'));
 const print=js.slice(js.indexOf(" function printInformation(){"),js.indexOf(" function reset(){"));
 assert.ok(print.includes("rules.clean(body.innerHTML)")&&print.includes("window.print()")&&print.includes("sheet.append(...content.childNodes)"));
 assert.ok(!print.includes("record.can_edit")&&!print.includes("save_toolbox")&&!print.includes("event-detail-rsvp"));
 assert.ok(css.includes("body.event-information-print-mode > :not(#event-information-print-sheet){display:none!important}"));
 assert.ok(css.includes("height:auto!important;max-height:none!important;overflow:visible!important"));
 assert.ok(js.includes('window.addEventListener("afterprint",clearPrintSheet)'));
});

test("Meal plan link shares the saved event identity, including legacy BAND keys",()=>{
 const mealCtx={window:{}};
 vm.runInNewContext(fs.readFileSync("docs/"+activeAsset("meal-planning","js"),"utf8"),mealCtx);
 const key=mealCtx.window.BasecampMealPlanEventKey;
 const starts_at="2026-12-18T16:00:00Z",title="Campout";
 for(const source of ["google","scoutbook"]){const event_key=source+":"+"a".repeat(64);assert.equal(key({source,event_key,starts_at,title}),event_key);}
 assert.equal(key({source:"band",event_url:"https://band.us/event/123",starts_at,title}),"https://band.us/event/123");
 assert.equal(key({source:"band",starts_at,title}),starts_at+"|"+title);
 assert.equal(key({}),"");
});
test("Event meal-plan choices respect single, multiple and no accessible patrols",()=>{
 const visible=ctx.window.BasecampEventMealPlanRules.visibleRows;
 const rows=[{id:"plan-a",patrol_id:"a",patrol_name:"Sharkbait"},{id:"plan-b",patrol_id:"b",patrol_name:"Before Bacon"},{id:"bad",patrol_id:"a"}];
 const ids=allowed=>Array.from(visible(rows,p=>allowed.includes(p)),p=>p.id);
 assert.deepEqual(ids(["a"]),["plan-a"]);assert.deepEqual(ids(["b"]),["plan-b"]);
 assert.deepEqual(ids(["a","b"]),["plan-a","plan-b"]);assert.deepEqual(ids([]),[]);
});
test("Upcoming Events links saved authorized meal plans and keeps mobile access",()=>{
 const h=fs.readFileSync("docs/index.html","utf8"),js=fs.readFileSync("docs/"+activeAsset("event-information","js"),"utf8"),css=fs.readFileSync("docs/"+activeAsset("event-information","css"),"utf8"),app=fs.readFileSync("docs/"+activeAsset("app-email-auth","js"),"utf8"),meal=fs.readFileSync("docs/"+activeAsset("meal-planning","js"),"utf8");
 assert.match(h,/id="event-detail-meal-plan"[^>]+hidden>Meal Plan<\/button>/);
 assert.match(js,/\.from\("toolbox_meal_plans"\)\.select\("id,patrol_id,patrol_name"\)\.eq\("unit_id",context\.unit\)\.eq\("event_key",key\)/);
 assert.ok(js.includes("current===context&&getUnit()===context.unit&&getGeneration()===context.generation"));
 assert.ok(js.includes("canOpenMeal(context,p.patrol_id)"));
 assert.ok(js.includes("mealRows.length===1"));assert.ok(js.includes("mealRows.length>1"));
 assert.ok(js.includes('(hover: hover) and (pointer: fine)'));
 assert.ok(js.includes("mealLink.hidden=!mealRows.length"));
 assert.ok(app.includes('openPanel("meal-planning-panel",{mealPlanId:plan.id},"troop",plan.patrol_id)'));
 assert.ok(meal.includes("records.some(p=>p.id===planId&&p.patrol_id===patrolId)"));
 assert.ok(css.includes("#event-detail-meal-plan:not([hidden])"));
});
