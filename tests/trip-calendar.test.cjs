const {activeAsset}=require("./active-assets.cjs");
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const ctx={window:{},Date};for(const path of ["docs/"+activeAsset("event-sources","js"),"docs/"+activeAsset("trip-planner","js")])vm.runInNewContext(fs.readFileSync(path,"utf8"),ctx);
const api=ctx.window.BasecampTripCalendar,now=Date.parse("2027-01-01T00:00:00Z"),base={title:"Campout",starts_at:"2027-01-10T00:00:00Z",ends_at:"2027-01-12T00:00:00Z"};
const event=(source,title,key)=>({...base,title,event_key:source+":"+key.repeat(64)});
function client(rows,visibility={band:true,google:true,scoutbook:true}){return {async rpc(name,args){assert.equal(name,"get_toolbox_calendar_visibility");assert.equal(args.p_unit_id,"fixture-unit");return {data:visibility,error:null}},from(name){return {select(){return this},eq(field,unit){assert.equal(field,"unit_id");assert.equal(unit,"fixture-unit");return this},async maybeSingle(){return rows[name]??{data:null,error:null}}}}}}
test("Trip Planner imports all enabled calendar sources and deduplicates",async()=>{
 const scout=event("scoutbook","Scoutbook overnight","a"),google=event("google","Google hike","b");
 const result=await api.load(client({
  toolbox_band_events:{data:{events:[base]},error:null},
  toolbox_google_calendar_events:{data:{enabled:true,events:[google,event("google","Campout","c")]},error:null},
  toolbox_scoutbook_calendar_events:{data:{enabled:true,events:[scout,event("scoutbook","Google hike","d"),event("scoutbook","Troop Meeting","e"),{...event("scoutbook","Old outing","f"),starts_at:"2026-12-01T00:00:00Z",ends_at:"2026-12-02T00:00:00Z"}]},error:null}
 }),"fixture-unit",now);
 assert.equal(result.length,3);assert.equal(result.find(e=>e.title==="Campout").source,"band");assert.equal(result.find(e=>e.title==="Google hike").source,"google");const chosen=result.find(e=>e.title==="Scoutbook overnight");assert.equal(api.label(chosen),"Scoutbook Calendar");assert.equal(api.reference(chosen),scout.event_key);assert.equal(api.reference(result.find(e=>e.source==="band")),base.starts_at+"|"+base.title);
});
test("Disabled or unavailable sources do not block other calendars",async()=>{
 const rows=await api.load(client({toolbox_band_events:{error:{message:"unavailable"}},toolbox_google_calendar_events:{data:{enabled:false,events:[event("google","Disabled","a")]}},toolbox_scoutbook_calendar_events:{data:{enabled:true,events:[event("scoutbook","Camporee","b")]}}}),"fixture-unit",now);
 assert.equal(rows.length,1);assert.equal(rows[0].title,"Camporee");
});

test("Trip Planner excludes hidden sources, even when they are still syncing",async()=>{
 const rows=await api.load(client({toolbox_band_events:{data:{events:[base]}},toolbox_google_calendar_events:{data:{enabled:true,events:[event("google","Google hike","a")]}},toolbox_scoutbook_calendar_events:{data:{enabled:true,events:[event("scoutbook","Scoutbook hike","b")]}}},{band:false,google:false,scoutbook:true}),"fixture-unit",now);
 assert.equal(rows.length,1);assert.equal(rows[0].source,"scoutbook");
});

test("BAND imports with a stable URL keep the same trip association after rescheduling",()=>{
 const event={...base,source:"band",event_url:"https://band.us/band/123/post/456"};
 assert.equal(api.reference(event),"band:"+event.event_url);
 assert.equal(api.reference({...event,starts_at:"2027-02-20T00:00:00Z"}),api.reference(event));
});

const plannerScript=fs.readFileSync("docs/"+activeAsset("trip-planner","js"),"utf8");
const eventScript=fs.readFileSync("docs/"+activeAsset("event-sources","js"),"utf8");
const copy=value=>JSON.parse(JSON.stringify(value));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const savedTrip={
 id:"11111111-2222-4333-8444-555555555555",version:7,title:"Our customized trip",start_date:"2027-05-01",end_date:"2027-05-03",status:"planning",
 general:{band_event:"band:https://band.us/band/120/post/original",event_type:"Backpacking",destination:"Chosen campsite",address:"Chosen destination address",departure_location:"Scout Hut",pickup_location:"Meet at church",departure_time:"07:15",pickup_time:"16:45",scout_count:"12",adult_count:"4",food:"35",fuel:"200",notes:"Keep the original notes",itinerary:"Keep the original itinerary",packing_list:"Backpacking gear",water:"Water plan retained"},
 adult_details:{trip_leader:"Fictional leader",trip_leader_phone:"555-0100",medical_facility:"Fictional medical facility",vehicles:Array.from({length:5},(_,i)=>({driver:i?"":"Fictional driver",type:i?"":"Van",belts:i?"":"8",passengers:i?"":"7",trailer:i?"":"No"})),checklist:Object.fromEntries(["consent","deposit","health","local","reservation","permits","insurance","other"].map(key=>[key,{done:key==="consent",by:key==="consent"?"Fictional coordinator":""}]))},
 document_id:null,synced_version:0,sync_error:false
};
const pickerEvents=[
 {...base,source:"band",title:"Imported calendar outing",event_url:"https://band.us/band/120/post/new",starts_at:"2027-01-10T15:00:00Z",ends_at:"2027-01-12T21:00:00Z",location:"Imported venue",all_day:false},
 {...event("scoutbook","Scoutbook replacement","e"),source:"scoutbook",location:"Other venue",all_day:false}
];

// Exercise the actual planner handlers and renderer, with only DOM operations,
// layout-designer UI, timers and network responses supplied by the fixture.
function plannerFixture({staff=true,allowed=true,status="planning",linkedEvent=true,calendarLoad,saveResult}={}){
 const elements=new Map(),timers=new Map(),calls=[],saves=[];let nextTimer=0,calendarCalls=0;
 let stored={...copy(savedTrip),status};if(!staff)stored.adult_details=null;if(!linkedEvent)delete stored.general.band_event;else if(typeof linkedEvent==="string")stored.general.band_event=linkedEvent;
 class Element{
  constructor(tag="div",text){this.tagName=tag.toUpperCase();this.nodeType=tag==="#text"?3:1;this.childNodes=[];this.parentElement=null;this.listeners={};this.dataset={};this.attrs={};this.className="";this.hidden=false;this.disabled=false;this.checked=false;this.value="";this.validity={valid:true};this.style={setProperty(){}};this.nodeValue=text??"";this.classList={add:(...names)=>{this.className=[...new Set([...this.className.split(/\s+/).filter(Boolean),...names])].join(" ")},remove:(...names)=>{this.className=this.className.split(/\s+/).filter(name=>!names.includes(name)).join(" ")},contains:name=>this.className.split(/\s+/).includes(name)};}
  get id(){return this.attrs.id||""}set id(value){this.attrs.id=value;elements.set(value,this)}
  get children(){return this.childNodes.filter(child=>child.nodeType===1)}
  get childElementCount(){return this.children.length}get firstChild(){return this.childNodes[0]||null}get firstElementChild(){return this.children[0]||null}
  get textContent(){return this.nodeType===3?this.nodeValue:this.childNodes.map(child=>child.textContent).join("")}
  set textContent(value){if(this.nodeType===3)this.nodeValue=String(value);else this.replaceChildren(new Element("#text",String(value)))}
  append(...values){for(let child of values){if(typeof child!=="object")child=new Element("#text",String(child));child.remove();child.parentElement=this;this.childNodes.push(child)}}
  prepend(...values){for(const child of values.reverse()){child.remove();child.parentElement=this;this.childNodes.unshift(child)}}
  replaceChildren(...values){for(const child of this.childNodes)child.parentElement=null;this.childNodes=[];this.append(...values);if(this.tagName==="SELECT")this.value=this.children[0]?.value??""}
  remove(){if(this.parentElement){const siblings=this.parentElement.childNodes;siblings.splice(siblings.indexOf(this),1);this.parentElement=null}}
  contains(node){return this===node||this.childNodes.some(child=>child.contains(node))}
  setAttribute(name,value){this.attrs[name]=String(value);if(name==="id")this.id=String(value)}
  getAttribute(name){return this.attrs[name]??null}removeAttribute(name){delete this.attrs[name];if(name==="href")delete this.href}
  addEventListener(type,listener){(this.listeners[type]??=[]).push(listener)}
  emit(type){for(const listener of this.listeners[type]||[])listener({target:this,currentTarget:this,preventDefault(){},stopPropagation(){}})}
  matches(selector){if(selector.startsWith("."))return this.classList.contains(selector.slice(1));const data=selector.match(/^\[data-([\w-]+)(?:="([^"]+)")?\]$/);if(data){const key=data[1].replace(/-([a-z])/g,(_,c)=>c.toUpperCase());return key in this.dataset&&(data[2]===undefined||this.dataset[key]===data[2])}return this.tagName===selector.toUpperCase()}
  querySelectorAll(selector){return this.children.flatMap(child=>[...(child.matches(selector)?[child]:[]),...child.querySelectorAll(selector)])}
  querySelector(selector){return this.querySelectorAll(selector)[0]||null}
 }
 const el=id=>{if(!elements.has(id)){const node=new Element(id==="trip-event"?"select":id==="trip-form"?"form":"div");node.id=id}return elements.get(id)};
 const sourceLabel=new Element("label");sourceLabel.append(new Element("#text","Start from a calendar event (optional)"),el("trip-event"));el("trip-source").append(sourceLabel,el("trip-use-event"));el("trip-editor").append(el("trip-source"),el("trip-form"));el("trip-planner-panel").append(el("trip-editor"));
 const document={createElement:tag=>new Element(tag),createTextNode:text=>new Element("#text",text),getElementById:id=>elements.get(id)||null,body:new Element("body")};
 const window={addEventListener(){},confirm:()=>true,print(){},createTripLayoutDesigner:()=>({close(){},open(){},validate:value=>value})};
 const env={window,document,Date,Intl,URL,Option:function(label,value){const option=new Element("option");option.textContent=label;option.value=value;return option},setTimeout:callback=>{const id=++nextTimer;timers.set(id,callback);return id},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(eventScript,env);vm.runInNewContext(plannerScript,env);
 window.BasecampTripCalendar.load=async()=>{calendarCalls++;return calendarLoad?calendarLoad():copy(pickerEvents)};
 const client={async rpc(name,args){
  calls.push({name,args:copy(args)});
  if(name==="get_toolbox_trip_access")return {data:{allowed,staff}};
  if(name==="get_toolbox_trip_layout")return {data:{version:0,layout:null}};
  if(name==="list_toolbox_trip_plans")return {data:[copy(stored)]};
  if(name==="get_toolbox_trip_plan"||name==="get_toolbox_event_trip_plan")return {data:copy(stored)};
  if(name==="save_toolbox_trip_plan"){
   saves.push(copy(args));
   if(saveResult)return saveResult(args);
   stored={...stored,id:args.p_id||"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",version:args.p_expected_version+1,title:args.p_title,start_date:args.p_start,end_date:args.p_end,status:args.p_status,general:copy(args.p_general),adult_details:copy(args.p_adult)};
   return {data:copy(stored)};
  }
  throw Error("Unexpected planner RPC: "+name);
 }};
 const planner=window.createBasecampTripPlanner({client,el,message:(id,text,error=false)=>{el(id).textContent=text;el(id).dataset.error=String(error)},getUnit:()=>"fixture-unit",getAdminUnit:()=>staff?"fixture-unit":null,getGeneration:()=>1,todayKey:()=>"2026-12-06"});
 return {el,planner,calls,saves,timers,get calendarCalls(){return calendarCalls},
  async saved(){await planner.open();const button=el("trip-list").querySelector("button");assert.ok(button,"saved trip is listed");button.emit("click");await tick()},
  async linked(){await planner.open({eventKey:savedTrip.general.band_event,annualYear:2027,back(){}});await tick()},
  async click(id){el(id).emit("click");await tick()},
  choose(index){el("trip-event").value=String(index);el("trip-event").emit("change")},
  input(layoutId,value){const input=el("trip-form").querySelector('[data-layout-id="'+layoutId+'"]').querySelector("input")||el("trip-form").querySelector('[data-layout-id="'+layoutId+'"]').querySelector("textarea");assert.ok(input);input.value=value;input.emit("input")},
  async save(){el("trip-form").emit("submit");await tick()},
  async autosave(){const pending=[...timers.values()];timers.clear();pending.forEach(callback=>callback());await tick()}
 };
}

test("saved trip linking changes only the association and preserves current edits and adult details",async()=>{
 const h=plannerFixture({linkedEvent:false});await h.saved();
 assert.equal(h.el("trip-source").hidden,false,"saved editable plans expose calendar linking");
 assert.equal(h.el("trip-use-event").textContent,"Link Event");
 h.choose(0);await h.save();assert.equal(h.saves.length,0,"choosing an event alone does not modify the plan");
 h.input("general:$title","Unsaved custom title");h.input("general:notes","Unsaved detailed notes");
 await h.click("trip-use-event");assert.ok(h.timers.size,"linking uses the existing autosave queue");await h.autosave();
 assert.equal(h.saves.length,1);const args=h.saves[0];
 assert.equal(args.p_id,savedTrip.id);assert.equal(args.p_expected_version,7);assert.equal(args.p_title,"Unsaved custom title");assert.equal(args.p_start,savedTrip.start_date);assert.equal(args.p_end,savedTrip.end_date);assert.equal(args.p_status,savedTrip.status);
 assert.deepEqual(args.p_general,{...savedTrip.general,notes:"Unsaved detailed notes",band_event:api.reference(pickerEvents[0])});
 assert.deepEqual(args.p_adult,savedTrip.adult_details);
});

test("saved trips can be relinked with successive versions and selecting the existing link is a no-op",async()=>{
 const h=plannerFixture();await h.saved();h.choose(0);await h.click("trip-use-event");await h.save();
 h.choose(1);await h.click("trip-use-event");await h.save();
 assert.deepEqual(h.saves.map(args=>args.p_expected_version),[7,8]);
 assert.equal(h.saves[1].p_general.band_event,api.reference(pickerEvents[1]));
 assert.equal(h.saves[1].p_title,savedTrip.title);assert.deepEqual(h.saves[1].p_adult,savedTrip.adult_details);
 h.choose(1);await h.click("trip-use-event");await h.save();
 assert.equal(h.saves.length,2,"unchanged association causes no extra save");
});

test("new trip Use Event still imports the selected event's title, dates, location and times",async()=>{
 const h=plannerFixture();await h.planner.open();await h.click("trip-new");h.choose(0);await h.click("trip-use-event");await h.save();
 assert.equal(h.saves.length,1);const args=h.saves[0];
 assert.equal(args.p_id,null);assert.equal(args.p_expected_version,0);assert.equal(args.p_title,pickerEvents[0].title);
 assert.equal(args.p_start,"2027-01-10");assert.equal(args.p_end,"2027-01-12");assert.equal(args.p_general.destination,"Imported venue");assert.equal(args.p_general.address,"Imported venue");assert.equal(args.p_general.departure_time,"10:00");assert.equal(args.p_general.pickup_time,"16:00");assert.equal(args.p_general.band_event,api.reference(pickerEvents[0]));
});

test("Edit Trip Plan loads calendar choices after entering from an event and keeps read-only views guarded",async()=>{
 let resolveCalendar;const calendar=new Promise(resolve=>{resolveCalendar=resolve});const h=plannerFixture({calendarLoad:()=>calendar});await h.linked();
 assert.equal(h.el("trip-source").hidden,true);assert.equal(h.el("trip-edit-linked").hidden,false);assert.equal(h.calendarCalls,0);
 h.choose(0);await h.click("trip-use-event");await h.save();assert.equal(h.saves.length,0,"read-only handler cannot link even if invoked directly");
 await h.click("trip-edit-linked");assert.equal(h.calendarCalls,1);assert.equal(h.el("trip-event").disabled,true);assert.equal(h.el("trip-use-event").disabled,true);
 resolveCalendar(copy(pickerEvents));await tick();assert.equal(h.el("trip-source").hidden,false);assert.equal(h.el("trip-event").disabled,false);assert.equal(h.el("trip-event").children.length,3);
 h.choose(0);await h.click("trip-use-event");await h.save();assert.equal(h.saves.length,1);assert.equal(h.saves[0].p_title,savedTrip.title);assert.equal(h.saves[0].p_general.band_event,api.reference(pickerEvents[0]));
 await h.click("trip-reload");const lastRead=h.calls.filter(call=>["get_toolbox_trip_plan","get_toolbox_event_trip_plan"].includes(call.name)).at(-1);
 assert.equal(lastRead.name,"get_toolbox_trip_plan","refresh follows the opened plan after its event association changes");assert.equal(lastRead.args.p_id,savedTrip.id);assert.equal(h.el("trip-editor").hidden,false);assert.equal(h.el("trip-event").value,"0");
});

test("Scout leadership can link planning trips without adult data and cannot alter reviewed trips",async()=>{
 const editable=plannerFixture({staff:false});await editable.saved();assert.equal(editable.el("trip-source").hidden,false);editable.choose(0);await editable.click("trip-use-event");await editable.save();
 assert.equal(editable.saves.length,1);assert.equal(editable.saves[0].p_adult,null);assert.equal(editable.el("trip-form").querySelectorAll("[data-layout-id]").some(field=>field.dataset.layoutId.startsWith("adult:")),false);
 for(const status of ["ready","completed","cancelled"]){
  const h=plannerFixture({staff:false,status});await h.linked();assert.equal(h.el("trip-source").hidden,true);assert.equal(h.el("trip-edit-linked").hidden,true);await h.click("trip-edit-linked");h.choose(0);await h.click("trip-use-event");await h.save();assert.equal(h.saves.length,0,status);
 }
 const staffReviewed=plannerFixture({status:"ready"});await staffReviewed.saved();assert.equal(staffReviewed.el("trip-source").hidden,false);staffReviewed.choose(0);await staffReviewed.click("trip-use-event");await staffReviewed.save();assert.equal(staffReviewed.saves[0].p_status,"ready","adult staff can relink a reviewed plan without reverting its status");
 const denied=plannerFixture({allowed:false,staff:false});await denied.planner.open();assert.equal(denied.calls.some(call=>["list_toolbox_trip_plans","get_toolbox_trip_plan"].includes(call.name)),false);
});

test("late calendar responses cannot restore a closed editor, and link saves retain conflict protection",async()=>{
 let resolveCalendar;const h=plannerFixture({calendarLoad:()=>new Promise(resolve=>{resolveCalendar=resolve})});await h.linked();await h.click("trip-edit-linked");h.planner.close();resolveCalendar(copy(pickerEvents));await tick();assert.equal(h.el("trip-editor").hidden,true);assert.equal(h.el("trip-event").children.length,1,"late response does not refill the reset picker");await h.click("trip-use-event");await h.save();assert.equal(h.saves.length,0);
 const conflict=plannerFixture({saveResult:()=>({error:{message:"Trip plan changed; reload before saving"}})});await conflict.saved();conflict.choose(0);await conflict.click("trip-use-event");await conflict.save();
 assert.equal(conflict.saves[0].p_expected_version,7);assert.match(conflict.el("trip-save-status").textContent,/Another user changed this plan/);assert.equal(conflict.el("trip-save-status").dataset.error,"true");assert.equal(conflict.el("trip-retry").hidden,false);
 await conflict.click("trip-retry");assert.equal(conflict.saves[1].p_expected_version,7,"retry never invents a newer version");assert.equal(conflict.saves[1].p_general.band_event,api.reference(pickerEvents[0]));
});

test("an event selection cannot alter the association while its existing save is in flight",async()=>{
 let resolveSave;const h=plannerFixture({saveResult:args=>new Promise(resolve=>{resolveSave=()=>resolve({data:{...copy(savedTrip),version:args.p_expected_version+1,general:copy(args.p_general)}})})});
 await h.saved();h.choose(0);await h.click("trip-use-event");await h.save();assert.equal(h.saves.length,1);assert.equal(h.el("trip-event").disabled,true);assert.equal(h.el("trip-use-event").disabled,true);
 h.choose(1);await h.click("trip-use-event");resolveSave();await tick();await h.save();
 assert.equal(h.saves.length,1,"directly invoking the disabled handler cannot queue a competing link change");assert.equal(h.saves[0].p_general.band_event,api.reference(pickerEvents[0]));
});

test("mobile saved trip link summary opens a picker and cancel leaves the original association unchanged",async()=>{
 const h=plannerFixture({linkedEvent:api.reference(pickerEvents[0])});await h.saved();
 assert.equal(h.el("trip-source").dataset.mobileLinkState,"summary");
 assert.match(h.el("trip-mobile-event-summary").textContent,/Imported calendar outing/);
 await h.click("trip-mobile-event-change");
 assert.equal(h.el("trip-source").dataset.mobileLinkState,"edit");
 assert.equal(h.el("trip-mobile-event-save").disabled,true);
 h.choose(1);assert.equal(h.el("trip-mobile-event-save").disabled,false);
 await h.click("trip-mobile-event-cancel");await h.autosave();
 assert.equal(h.el("trip-source").dataset.mobileLinkState,"summary");
 assert.equal(h.el("trip-event").value,"0");assert.equal(h.saves.length,0);
 await h.click("trip-mobile-event-change");h.choose(1);await h.click("trip-mobile-event-save");
 assert.equal(h.saves.length,1);assert.equal(h.saves[0].p_general.band_event,api.reference(pickerEvents[1]));
 assert.equal(h.el("trip-source").dataset.mobileLinkState,"summary");
 assert.match(h.el("trip-mobile-event-summary").textContent,/Scoutbook replacement/);
 assert.equal(h.saves[0].p_title,savedTrip.title);
});
test("mobile unlinked saved trip uses Link Event and still requires an explicit save",async()=>{
 const h=plannerFixture({linkedEvent:false});await h.saved();
 assert.equal(h.el("trip-mobile-event-change").textContent,"Link Event");
 await h.click("trip-mobile-event-change");h.choose(0);await h.autosave();assert.equal(h.saves.length,0);
 await h.click("trip-mobile-event-save");assert.equal(h.saves.length,1);
 assert.equal(h.saves[0].p_general.band_event,api.reference(pickerEvents[0]));
 assert.equal(h.el("trip-mobile-event-change").textContent,"Change Link");
});
