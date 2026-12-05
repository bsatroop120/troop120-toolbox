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
